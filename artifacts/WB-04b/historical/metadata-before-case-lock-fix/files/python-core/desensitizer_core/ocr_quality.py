"""Bounded OCR quality metrics (`ocr-quality-v1`).

Pure measurement: no file or process access, no torch import.  The blank and
garbled rules are deliberately the *same* definitions the MarkItDown
text-layer path already uses (`markitdown_adapter._text_quality`), so one
channel can never claim "clean" while the other reports garbling for the same
page.

Confidence is the model's own token log-probabilities (the upstream
`ScoredOutput` "generation PPL" semantics).  When the fixed runtime cannot
produce them the report says so; it never substitutes a synthetic score.

Every number that leaves this module is an integer, so the report cannot drift
between the Python worker and the TypeScript validator.
"""
import math
import re
import unicodedata

POLICY_VERSION = 'ocr-quality-v1'
# Fixed before acceptance; never widened after seeing a result.
LOW_CONFIDENCE_MEAN_LOGPROB_MILLI = -1500
MAX_LOGPROB_MILLI_MAGNITUDE = 1_000_000
MAX_PERPLEXITY_MILLI = 1_000_000_000
MAX_PAGES = 20
MAX_BLOCKS_PER_PAGE = 2000
MAX_TEXT_CHARS = 1_000_000
_CID = re.compile(r'\(cid:\d+\)')
_BAD_CATEGORIES = ('Cc', 'Cf', 'Cs', 'Co', 'Cn')
_CONFIDENCE_REASONS = ('LOGPROBS_UNAVAILABLE', 'MODEL_GENERATE_UNAVAILABLE', 'SCORED_OUTPUT_UNAVAILABLE',
                       'SCORED_PATCH_FAILED')


class QualityError(Exception):
    def __init__(self, code='INTERNAL_ERROR'):
        self.code = 'INTERNAL_ERROR' if code not in {'INTERNAL_ERROR'} else code
        super().__init__(self.code)


def _fail():
    raise QualityError()


def milli(value):
    """Fixed integer form for every confidence number carried in JSON."""
    if type(value) not in (int, float):
        _fail()
    value = float(value)
    if not math.isfinite(value):
        _fail()
    return int(round(value * 1000))


def _perplexity_milli(mean_milli):
    """`perplexity = exp(-mean)` from a token-mean that is already in milli-nats."""
    return min(MAX_PERPLEXITY_MILLI, milli(math.exp(-mean_milli / 1000)))


def compact(text):
    if type(text) is not str or len(text) > MAX_TEXT_CHARS:
        _fail()
    return ''.join(char for char in text if not char.isspace())


def text_metrics(text):
    """Return `(chars, badChars)`; identical rules to the text-layer path."""
    value = compact(text)
    bad = sum(char == '\ufffd' or unicodedata.category(char) in _BAD_CATEGORIES for char in value)
    bad += sum(len(match.group()) for match in _CID.finditer(value))
    return len(value), min(bad, len(value))


def scored_metrics(scored):
    """Read one upstream ScoredOutput into bounded integer metrics."""
    if scored is None:
        return None
    logprobs = getattr(scored, 'logprobs', None)
    if type(logprobs) not in (list, tuple) or not logprobs or len(logprobs) > 1_000_000:
        return None
    values = []
    for value in logprobs:
        if type(value) not in (int, float):
            return None
        value = float(value)
        if not math.isfinite(value) or value > 1e-9 or value < -1000:
            return None
        values.append(value)
    tokens = len(values)
    mean = sum(values) / tokens
    return {'tokens': tokens, 'meanLogprobMilli': milli(mean), 'minLogprobMilli': milli(min(values)),
            'perplexityMilli': _perplexity_milli(milli(mean))}


def _confidence_unavailable(reason, total_blocks=0):
    return {'available': False, 'tokenCount': 0, 'meanLogprobMilli': None, 'minLogprobMilli': None,
            'perplexityMilli': None, 'scoredBlocks': 0, 'totalBlocks': total_blocks, 'reason': reason}


def page_confidence(confidences):
    """Token-weighted page aggregation; `None` entries stay visible as unscored."""
    if type(confidences) is not list or len(confidences) > MAX_BLOCKS_PER_PAGE:
        _fail()
    scored = [item for item in confidences if item is not None]
    total_blocks = len(confidences)
    if not scored:
        return _confidence_unavailable('LOGPROBS_UNAVAILABLE', total_blocks)
    tokens = sum(item['tokens'] for item in scored)
    if tokens < 1:
        return _confidence_unavailable('LOGPROBS_UNAVAILABLE', total_blocks)
    mean = sum(item['meanLogprobMilli'] * item['tokens'] for item in scored) / tokens
    return {'available': True, 'tokenCount': tokens, 'meanLogprobMilli': int(round(mean)),
            'minLogprobMilli': min(item['minLogprobMilli'] for item in scored),
            'perplexityMilli': _perplexity_milli(mean),
            'scoredBlocks': len(scored), 'totalBlocks': total_blocks, 'reason': None}


def build_quality(pages, blocks, confidences, reason=None):
    """Assemble the `ocr-quality-v1` report from per-page blocks and raw scores.

    `pages` is the manifest page list (each `{'page': n}`), `blocks` the flat
    normalized block list and `confidences` the parallel per-block score list.
    """
    if (type(pages) is not list or not 1 <= len(pages) <= MAX_PAGES or type(blocks) is not list
            or type(confidences) is not list or len(confidences) != len(blocks)
            or reason is not None and reason not in _CONFIDENCE_REASONS):
        _fail()
    by_page = {index + 1: [] for index in range(len(pages))}
    for block, confidence in zip(blocks, confidences):
        if type(block) is not dict or type(block.get('page')) is not int or block['page'] not in by_page:
            _fail()
        by_page[block['page']].append((block.get('text') or '', confidence))
    metrics = []
    for number in range(1, len(pages) + 1):
        chars = bad = 0
        for text, _confidence in by_page[number]:
            page_chars, page_bad = text_metrics(text)
            chars += page_chars
            bad += page_bad
        confidence = page_confidence([item for _text, item in by_page[number]])
        if not confidence['available'] and reason is not None:
            confidence['reason'] = reason
        metrics.append({'page': number, 'chars': chars, 'badChars': bad, 'blank': chars == 0,
                        'lowConfidence': chars > 0 and confidence['available']
                        and confidence['meanLogprobMilli'] <= LOW_CONFIDENCE_MEAN_LOGPROB_MILLI,
                        'confidence': confidence})
    total_chars = sum(item['chars'] for item in metrics)
    total_bad = sum(item['badChars'] for item in metrics)
    available = [item['confidence'] for item in metrics if item['confidence']['available']]
    tokens = sum(item['tokenCount'] for item in available)
    if tokens:
        mean = sum(item['meanLogprobMilli'] * item['tokenCount'] for item in available) / tokens
        document_confidence = {'available': True, 'tokenCount': tokens, 'meanLogprobMilli': int(round(mean)),
                               'minLogprobMilli': min(item['minLogprobMilli'] for item in available),
                               'perplexityMilli': _perplexity_milli(mean),
                               'scoredBlocks': sum(item['scoredBlocks'] for item in available),
                               'totalBlocks': sum(item['confidence']['totalBlocks'] for item in metrics),
                               'reason': None}
    else:
        document_confidence = _confidence_unavailable(reason or 'LOGPROBS_UNAVAILABLE')
        document_confidence['totalBlocks'] = sum(item['confidence']['totalBlocks'] for item in metrics)
    return {'policyVersion': POLICY_VERSION, 'pageCount': len(pages), 'totalChars': total_chars,
            'totalBadChars': total_bad,
            'blankRatePermille': sum(1 for item in metrics if item['blank']) * 1000 // len(pages),
            'garbledRatePermille': 0 if total_chars == 0 else total_bad * 1000 // total_chars,
            'blankPages': [item['page'] for item in metrics if item['blank']],
            'lowConfidencePages': [item['page'] for item in metrics if item['lowConfidence']],
            'confidence': document_confidence, 'pages': metrics}


def validate_quality(quality):
    """Strict structural re-validation before this report leaves the worker."""
    if (type(quality) is not dict or set(quality) != {'policyVersion', 'pageCount', 'totalChars', 'totalBadChars',
            'blankRatePermille', 'garbledRatePermille', 'blankPages', 'lowConfidencePages', 'confidence', 'pages'}
            or quality['policyVersion'] != POLICY_VERSION or type(quality['pageCount']) is not int
            or not 1 <= quality['pageCount'] <= MAX_PAGES or type(quality['pages']) is not list
            or len(quality['pages']) != quality['pageCount']
            or any(type(quality[key]) is not int or quality[key] < 0 for key in ('totalChars', 'totalBadChars'))
            or not 0 <= quality['garbledRatePermille'] <= 1000 or not 0 <= quality['blankRatePermille'] <= 1000):
        _fail()
    pages = quality['pages']
    for index, page in enumerate(pages, 1):
        if (type(page) is not dict or set(page) != {'page', 'chars', 'badChars', 'blank', 'lowConfidence', 'confidence'}
                or page['page'] != index or type(page['chars']) is not int or type(page['badChars']) is not int
                or not 0 <= page['badChars'] <= page['chars'] <= MAX_TEXT_CHARS
                or page['blank'] is not (page['chars'] == 0) or type(page['lowConfidence']) is not bool):
            _fail()
        _validate_confidence(page['confidence'])
        if page['lowConfidence'] is not (page['chars'] > 0 and page['confidence']['available']
                and page['confidence']['meanLogprobMilli'] <= LOW_CONFIDENCE_MEAN_LOGPROB_MILLI):
            _fail()
    _validate_confidence(quality['confidence'])
    if quality['totalChars'] != sum(page['chars'] for page in pages):
        _fail()
    if quality['totalBadChars'] != sum(page['badChars'] for page in pages):
        _fail()
    if quality['blankPages'] != [page['page'] for page in pages if page['blank']]:
        _fail()
    if quality['lowConfidencePages'] != [page['page'] for page in pages if page['lowConfidence']]:
        _fail()
    if quality['blankRatePermille'] != len(quality['blankPages']) * 1000 // quality['pageCount']:
        _fail()
    garbled = 0 if not quality['totalChars'] else quality['totalBadChars'] * 1000 // quality['totalChars']
    if quality['garbledRatePermille'] != garbled:
        _fail()
    if quality['confidence']['totalBlocks'] != sum(page['confidence']['totalBlocks'] for page in pages):
        _fail()
    if quality['confidence']['scoredBlocks'] != sum(page['confidence']['scoredBlocks'] for page in pages):
        _fail()
    if quality['confidence']['available']:
        scored = [page['confidence'] for page in pages if page['confidence']['available']]
        if quality['confidence']['tokenCount'] != sum(item['tokenCount'] for item in scored):
            _fail()
        if quality['confidence']['minLogprobMilli'] != min(item['minLogprobMilli'] for item in scored):
            _fail()
    elif quality['confidence']['reason'] is None:
        _fail()
    return quality


def _validate_confidence(confidence):
    if (type(confidence) is not dict or set(confidence) != {'available', 'tokenCount', 'meanLogprobMilli',
            'minLogprobMilli', 'perplexityMilli', 'scoredBlocks', 'totalBlocks', 'reason'}
            or type(confidence['available']) is not bool or type(confidence['tokenCount']) is not int
            or confidence['tokenCount'] < 0
            or type(confidence['scoredBlocks']) is not int or type(confidence['totalBlocks']) is not int
            or not 0 <= confidence['scoredBlocks'] <= confidence['totalBlocks'] <= MAX_PAGES * MAX_BLOCKS_PER_PAGE):
        _fail()
    if not confidence['available']:
        if (confidence['reason'] not in _CONFIDENCE_REASONS or confidence['tokenCount'] != 0
                or confidence['meanLogprobMilli'] is not None or confidence['minLogprobMilli'] is not None
                or confidence['perplexityMilli'] is not None):
            _fail()
        return
    mean, low, perplexity = confidence['meanLogprobMilli'], confidence['minLogprobMilli'], confidence['perplexityMilli']
    if (confidence['reason'] is not None or confidence['tokenCount'] < 1 or type(mean) is not int
            or type(low) is not int or type(perplexity) is not int or low > mean > 0
            or low < -MAX_LOGPROB_MILLI_MAGNITUDE or mean < -MAX_LOGPROB_MILLI_MAGNITUDE
            or not 1000 <= perplexity <= MAX_PERPLEXITY_MILLI):
        _fail()
