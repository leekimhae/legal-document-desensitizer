"""Unit tests for the bounded `ocr-quality-v1` measurement rules."""
import importlib
import math
from pathlib import Path
import sys
import types
import unittest

sys.dont_write_bytecode = True
REPO = Path(__file__).absolute().parents[2]
sys.path.insert(0, str(REPO / 'python-core'))
MODULE = REPO / 'python-core/desensitizer_core/ocr_quality.py'


def scored(logprobs):
    return types.SimpleNamespace(logprobs=logprobs)


class QualityTests(unittest.TestCase):
    def module(self):
        self.assertTrue(MODULE.is_file(), 'bounded OCR quality module is not implemented')
        return importlib.import_module('desensitizer_core.ocr_quality')

    def page(self, number, text, blocks=None):
        return {'id': 'p%04d-b0001' % number, 'page': number, 'text': text}

    def test_thick_pdf_quality_covers_every_page_up_to_one_thousand(self):
        q = self.module()
        for count in (250, 1000):
            pages = [{'page': number} for number in range(1, count + 1)]
            report = q.build_quality(pages, [self.page(count, '乙')], [None])
            self.assertEqual(q.validate_quality(report)['pages'][-1]['page'], count)
            self.assertEqual(report['blankPages'], list(range(1, count)))
        with self.assertRaises(q.QualityError):
            q.build_quality(pages + [{'page': 1001}], [], [])

    def test_text_metrics_match_the_text_layer_definition(self):
        q = self.module()
        self.assertEqual(q.text_metrics(''), (0, 0))
        self.assertEqual(q.text_metrics(' \n\t '), (0, 0))
        self.assertEqual(q.text_metrics('甲乙丙'), (3, 0))
        self.assertEqual(q.text_metrics('甲\ufffd乙'), (3, 1))
        self.assertEqual(q.text_metrics('甲\x00乙'), (3, 1))
        self.assertEqual(q.text_metrics('(cid:123)'), (9, 9))
        self.assertEqual(q.text_metrics('甲(cid:7)乙'), (9, 7))
        # The bad count can never exceed the compact length.
        self.assertEqual(q.text_metrics('\ufffd\ufffd'), (2, 2))
        with self.assertRaises(q.QualityError):
            q.text_metrics('x' * 1_000_001)
        with self.assertRaises(q.QualityError):
            q.text_metrics(7)

    def test_milli_is_bounded_and_rejects_non_finite(self):
        q = self.module()
        self.assertEqual(q.milli(0), 0)
        self.assertEqual(q.milli(-0.375), -375)
        self.assertEqual(q.milli(1.45499), 1455)
        for value in (float('nan'), float('inf'), float('-inf'), 'x', None):
            with self.assertRaises(q.QualityError):
                q.milli(value)

    def test_scored_metrics_reject_unusable_logprobs(self):
        q = self.module()
        for value in (None, scored([]), scored('x'), scored([0.5]), scored([float('nan')]),
                      scored([-1001]), scored([None]), scored(0.1)):
            self.assertIsNone(q.scored_metrics(value), repr(value))
        metrics = q.scored_metrics(scored([-0.5, -0.25]))
        self.assertEqual(metrics, {'tokens': 2, 'meanLogprobMilli': -375, 'minLogprobMilli': -500,
                                   'perplexityMilli': 1455})
        # Exactly zero is a legitimate log-probability.
        self.assertEqual(q.scored_metrics(scored([0.0]))['perplexityMilli'], 1000)

    def test_page_confidence_weights_by_token_count_and_keeps_unscored_blocks_visible(self):
        q = self.module()
        unavailable = q.page_confidence([])
        self.assertFalse(unavailable['available'])
        self.assertEqual(unavailable['totalBlocks'], 0)
        self.assertIsNone(unavailable['meanLogprobMilli'])
        partial = q.page_confidence([None, {'tokens': 2, 'meanLogprobMilli': -375,
                                            'minLogprobMilli': -500, 'perplexityMilli': 1455}])
        self.assertTrue(partial['available'])
        self.assertEqual((partial['tokenCount'], partial['meanLogprobMilli'], partial['minLogprobMilli'],
                          partial['scoredBlocks'], partial['totalBlocks']), (2, -375, -500, 1, 2))
        weighted = q.page_confidence([{'tokens': 1, 'meanLogprobMilli': -1000, 'minLogprobMilli': -1000,
                                      'perplexityMilli': 2718},
                                     {'tokens': 3, 'meanLogprobMilli': 0, 'minLogprobMilli': 0,
                                      'perplexityMilli': 1000}])
        self.assertEqual((weighted['tokenCount'], weighted['meanLogprobMilli'], weighted['minLogprobMilli']),
                         (4, -250, -1000))
        self.assertEqual(weighted['perplexityMilli'], q.milli(math.exp(.25)))

    def test_blank_and_garbled_rates_use_floor_division_and_never_divide_by_zero(self):
        q = self.module()
        quality = q.build_quality([{'page': 1}, {'page': 2}], [self.page(1, '甲'), self.page(2, ' \n')], [None, None])
        self.assertEqual(quality['blankRatePermille'], 500)
        self.assertEqual(quality['blankPages'], [2])
        self.assertEqual([page['blank'] for page in quality['pages']], [False, True])
        self.assertEqual(quality['totalChars'], 1)
        self.assertEqual(quality['garbledRatePermille'], 0)
        empty = q.build_quality([{'page': 1}], [self.page(1, '\ufffd \ufffd\ufffd')], [None])
        self.assertEqual(empty['garbledRatePermille'], 1000)
        blank = q.build_quality([{'page': 1}], [self.page(1, '')], [None])
        self.assertEqual((blank['totalChars'], blank['totalBadChars'], blank['garbledRatePermille'],
                          blank['blankRatePermille']), (0, 0, 0, 1000))

    def test_low_confidence_threshold_is_inclusive_and_fixed_before_acceptance(self):
        q = self.module()
        self.assertEqual(q.LOW_CONFIDENCE_MEAN_LOGPROB_MILLI, -1500)
        for mean, expected in ((-1499, False), (-1500, True), (-1501, True), (0, False)):
            quality = q.build_quality([{'page': 1}], [self.page(1, '甲')],
                                      [{'tokens': 4, 'meanLogprobMilli': mean, 'minLogprobMilli': min(mean, -2000),
                                        'perplexityMilli': 1000}])
            self.assertIs(quality['pages'][0]['lowConfidence'], expected, mean)
        # A page without text is never "low confidence"; it is blank instead.
        blank = q.build_quality([{'page': 1}], [self.page(1, '')],
                                [{'tokens': 4, 'meanLogprobMilli': -9000, 'minLogprobMilli': -9000,
                                  'perplexityMilli': 1000}])
        self.assertFalse(blank['pages'][0]['lowConfidence'])
        self.assertEqual(blank['lowConfidencePages'], [])

    def test_confidence_reason_is_carried_when_the_model_cannot_be_scored(self):
        q = self.module()
        quality = q.build_quality([{'page': 1}], [self.page(1, '甲')], [None], 'MODEL_GENERATE_UNAVAILABLE')
        self.assertFalse(quality['confidence']['available'])
        self.assertEqual(quality['confidence']['reason'], 'MODEL_GENERATE_UNAVAILABLE')
        self.assertEqual(quality['confidence']['totalBlocks'], 1)
        self.assertEqual(quality['pages'][0]['confidence']['reason'], 'MODEL_GENERATE_UNAVAILABLE')
        with self.assertRaises(q.QualityError):
            q.build_quality([{'page': 1}], [self.page(1, '甲')], [None], 'ARBITRARY_REASON')

    def test_document_confidence_aggregates_scored_pages_and_tracks_minimum(self):
        q = self.module()
        blocks = [self.page(1, '甲'), self.page(2, '乙丙')]
        quality = q.build_quality([{'page': 1}, {'page': 2}], blocks,
                                  [{'tokens': 1, 'meanLogprobMilli': -100, 'minLogprobMilli': -900, 'perplexityMilli': 1105},
                                   {'tokens': 3, 'meanLogprobMilli': -300, 'minLogprobMilli': -400, 'perplexityMilli': 1350}])
        self.assertEqual(quality['confidence']['tokenCount'], 4)
        self.assertEqual(quality['confidence']['meanLogprobMilli'], -250)
        self.assertEqual(quality['confidence']['minLogprobMilli'], -900)
        self.assertEqual(quality['confidence']['scoredBlocks'], 2)
        self.assertEqual(quality['confidence']['totalBlocks'], 2)
        q.validate_quality(quality)

    def test_validator_rejects_internally_inconsistent_reports(self):
        q = self.module()
        quality = q.build_quality([{'page': 1}, {'page': 2}], [self.page(1, '甲'), self.page(2, '')],
                                  [{'tokens': 2, 'meanLogprobMilli': -2000, 'minLogprobMilli': -2000,
                                    'perplexityMilli': 7389}, None])
        q.validate_quality(quality)
        mutations = [lambda item: item.update(totalChars=99),
                     lambda item: item['pages'][1].update(chars=5),
                     lambda item: item['pages'][0].update(lowConfidence=False),
                     lambda item: item.update(blankPages=[]),
                     lambda item: item['pages'][0].update(blank=True),
                     lambda item: item.update(blankRatePermille=0),
                     lambda item: item.update(garbledRatePermille=999),
                     lambda item: item['confidence'].update(available=False),
                     lambda item: item['pages'][0].update(page=2),
                     lambda item: item['confidence'].update(scoredBlocks=99),
                     lambda item: item['pages'][0]['confidence'].update(meanLogprobMilli=1),
                     lambda item: item['pages'][1]['confidence'].update(reason=None),
                     lambda item: item.update(policyVersion='ocr-quality-v2'),
                     lambda item: item.update(extra=1)]
        for mutate in mutations:
            broken = q.build_quality([{'page': 1}, {'page': 2}], [self.page(1, '甲'), self.page(2, '')],
                                     [{'tokens': 2, 'meanLogprobMilli': -2000, 'minLogprobMilli': -2000,
                                       'perplexityMilli': 7389}, None])
            mutate(broken)
            with self.subTest(mutation=mutations.index(mutate)), self.assertRaises(q.QualityError):
                q.validate_quality(broken)


if __name__ == '__main__':
    unittest.main()
