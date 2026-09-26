"""Acceptance harness for the image-region review (T06.5, `sensitive-regions-v1`).

Not production code, and deliberately not a command of
``tools/review/preview_harness.py``: that file is bound by the source hashes of the
T06.2 evidence, and re-pointing it would invalidate that evidence for no gain.
Each board brings its own generator, exactly as the earlier contracts did.

Three commands, one JSON document on stdout:

``contract``  the layer's printed vocabulary, for the cross-language pin;
``regions``   a list of requests read from stdin - a case name or explicit
              materials, plus an optional *damage*.  Returns the materials handed
              in, the resolved receipt and either the review or the refusal code,
              so a caller can hold this implementation against the TypeScript
              contract on identical input;
``sweep``     the invariant checks.  This is the command the acceptance grades.

The sweep is written around one worry.  "The picture really changed, and only
where the boxes are" is the kind of claim that is easy to satisfy by accident.  A
layer that painted the whole page would pass "the value is covered"; a layer that
painted nothing would pass "nothing outside the boxes moved"; a layer that
re-encoded every page would pass "the output is a picture".  So every check below
has a control beside it that fails when the check becomes vacuous:

* the boxes are re-derived here from the recognised text and the findings list,
  not read from the plan, so "the box is the block the occurrence lives in" is an
  independent computation instead of the plan's word for itself;
* the produced pictures are read back with this file's own reader (``_flat_png``,
  written for the writer's format and refusing anything else), so "inside is the
  fill, outside is untouched" is measured on the bytes the engine produced rather
  than on the counts it reported;
* the fixture pictures are required to use **all five** PNG scanline filters, so a
  reader that implements only `None` cannot pass by accident;
* the value-inside-one-block refusal is paired with a control in which the *same*
  text is a single block and is accepted, so the refusal is a statement about
  granularity and not about the text;
* the corpus must contain a page with boxes, a page without, a material with more
  than one page, a case where two values share one box, and a case that cannot be
  published - otherwise "the changes are exactly the boxes" could be a true
  statement about an empty set;
* the two guard codes are declared as guards: no well-formed case may raise one,
  and the acceptance proves each load-bearing with a mutation.

The recognised text is checked against the blocks by this file rather than by the
engine's own join, and the pixel comparison outside the boxes is written from the
complement of the rectangles - the engine's `outsideChangedPixelCount` is compared
against that, not believed.

No check here writes a `status`; the acceptance runner aggregates them.
"""
import argparse
import base64
import hashlib
import json
from pathlib import Path
import re
import struct
import sys
import zlib

REPO = Path(__file__).absolute().parents[2]
sys.path.insert(0, str(REPO / 'python-core'))
from desensitizer_core import sensitive  # noqa: E402
from desensitizer_core.sensitive import decisions, manual, regions, review  # noqa: E402

ALL = list(sensitive.IMPLEMENTED_IDS)
FIXTURE = REPO / 'tests/product/fixtures/region-materials.json'
OCR_CONTRACT = REPO / 'desktop/shared/ocr-contract.ts'
FILL = tuple(regions.OCCLUSION_FILL)

# Six damages, each existing so one named refusal has an input behind it, and each
# applied to the case that can actually reach it.  A material can only go missing
# from a case that has more than one; an offset tamper has to disagree with *the
# receipt* rather than with the file, so it is applied after resolution.
DAMAGES = ('none', 'drop-a-material', 'tamper-an-offset', 'relabel-the-receipt',
           'claim-the-case-is-resolved', 'use-a-character-outside-the-basic-plane',
           'corrupt-an-image')
DAMAGE_CASE = {'none': 'r1', 'drop-a-material': 'w', 'tamper-an-offset': 'r1',
               'relabel-the-receipt': 'r1', 'claim-the-case-is-resolved': 'r1',
               'use-a-character-outside-the-basic-plane': 'r1', 'corrupt-an-image': 'r1'}


def _policy(enabled):
    return {'policyVersion': sensitive.POLICY_VERSION, 'enabled': list(enabled)}


def _fixture():
    return json.loads(FIXTURE.read_text(encoding='utf-8'))


def _corpus_cases():
    return [(entry['caseId'], entry['materials']) for entry in _fixture()['cases']]


def _fixture_case(case_id):
    for entry in _fixture()['cases']:
        if entry['caseId'] == case_id:
            return entry['materials']
    return None


def _split_probe():
    """A value OCR read across two blocks, and so has no covering rectangle.

    `身份证号 110101\\n198503050039` is not invented: the fold joins a number the
    scanner printed across two lines, so the finding's span *contains* the newline
    between the blocks.  Covering it would need a union of two rectangles, and this
    layer's rule is that a value is covered by the block that holds it - so the
    honest answer is a named refusal.  The control is the same text in one block,
    which is accepted.
    """
    image = _fixture()['cases'][0]['materials'][0]['pages'][0]['image']
    blocks = [{'blockId': 'p0001-b0001', 'bbox': [8, 8, 60, 18], 'text': '身份证号 110101'},
              {'blockId': 'p0001-b0002', 'bbox': [8, 24, 88, 34], 'text': '198503050039，到庭。'}]
    return [{'documentId': 'z1', 'text': '\n'.join(block['text'] for block in blocks),
             'pages': [{'page': 1, 'width': 96, 'height': 64, 'image': image, 'blocks': blocks}]}]


def _merged_probe():
    """The split-value probe as one block - the control beside that refusal."""
    material = _split_probe()[0]
    page = material['pages'][0]
    text = '\n'.join(block['text'] for block in page['blocks'])
    return [{'documentId': material['documentId'], 'text': text,
             'pages': [{'page': 1, 'width': page['width'], 'height': page['height'],
                         'image': page['image'],
                         'blocks': [{'blockId': 'p0001-b0001', 'bbox': [8, 8, 88, 34], 'text': text}]}]}]


def _keep_mask_probe(mixed):
    """The same kept name and masked ID in one OCR box or two separate boxes."""
    image = _fixture()['cases'][0]['materials'][0]['pages'][0]['image']
    identity = '110101198503050039'
    if mixed:
        lines = ['原告李四，身份证号 %s，' % identity, '到庭。']
        boxes = ([4, 4, 92, 38], [4, 40, 92, 58])
    else:
        lines = ['原告李四，', '身份证号 %s，' % identity, '到庭。']
        boxes = ([4, 4, 92, 18], [4, 20, 92, 38], [4, 40, 92, 58])
    blocks = [{'blockId': 'p0001-b%04d' % index, 'bbox': bbox, 'text': line}
              for index, (line, bbox) in enumerate(zip(lines, boxes), 1)]
    materials = [{'documentId': 'keep-mask', 'text': '\n'.join(lines),
                  'pages': [{'page': 1, 'width': 96, 'height': 64,
                             'image': image, 'blocks': blocks}]}]
    receipt = _receipt(materials, ALL)
    listing = review.findings_list(receipt)
    salt = 'synthetic-region-keep-mask'
    journal = decisions.new_journal(listing['resolutionVersion'], salt)
    for row in listing['rows']:
        kind = 'keep' if row['categoryId'] == 'name' else 'confirm'
        journal = decisions.decide(journal, listing, salt, row['rowId'], kind,
                                   '测试律师', '2026-09-25T03:00:00Z')
    decision = decisions.replay(journal, listing, salt)
    documents = [{'documentId': materials[0]['documentId'], 'text': materials[0]['text']}]
    draft = manual.replay(manual.new_journal(listing['reviewVersion'], salt),
                          documents, listing, salt)
    try:
        plan = regions.plan_final_regions(materials, receipt, decision, draft)
    except regions.RegionError as error:
        return error.code, None
    return None, plan


def _repeat_probe():
    """Two pages that say the same thing, so no search could tell the blocks apart.

    The line is the second page of the `r4` fixture rather than a line invented
    here, so the findings it resolves to are the real detector's.  A reader that
    located a block by searching for its text would put the second page's values in
    the first page's block - `text.find` names the first copy whichever copy was
    meant - which is why a block states where it begins instead.
    """
    pages = _fixture_case('r4')[0]['pages']
    line = pages[1]['blocks'][0]['text']
    return [{'documentId': 'z2', 'text': '\n'.join([line, line]),
             'pages': [{'page': number, 'width': pages[1]['width'], 'height': pages[1]['height'],
                        'image': pages[1]['image'],
                        'blocks': [{'blockId': 'p%04d-b0001' % number, 'bbox': [8, 8, 88, 34],
                                    'text': line}]}
                       for number in (1, 2)]}]


# ---------------------------------------------------------------------------
# This file's own readers.  Neither asks the engine anything: the header reader is
# how a page's declared size is checked against the picture's own, and the flat
# reader is how the *produced* pictures are measured.
# ---------------------------------------------------------------------------
def _ihdr_of(blob):
    """`(width, height, bit_depth, colour_type)` out of the first chunk."""
    if blob[:8] != b'\x89PNG\r\n\x1a\n':
        raise ValueError('not a PNG')
    length = struct.unpack('>I', blob[8:12])[0]
    if blob[12:16] != b'IHDR' or length != 13:
        raise ValueError('no IHDR')
    return struct.unpack('>IIBB', blob[16:26])


def _chunks_of(blob):
    offset = 8
    while offset + 12 <= len(blob):
        length = struct.unpack('>I', blob[offset:offset + 4])[0]
        yield blob[offset + 4:offset + 8], blob[offset + 8:offset + 8 + length]
        offset += 12 + length


def _inflated(blob):
    """`(width, channels, raw scanlines)` - inflate without trusting the engine."""
    width, _height, _depth, colour = _ihdr_of(blob)
    if colour not in (2, 6):
        raise ValueError('unsupported colour type')
    idat = bytearray()
    for name, payload in _chunks_of(blob):
        if name == b'IDAT':
            idat += payload
    return width, {2: 3, 6: 4}[colour], zlib.decompress(bytes(idat))


def _filters_of(blob):
    """Every scanline's filter byte, inflated here rather than asked of the engine."""
    width, channels, raw = _inflated(blob)
    _w, height, _depth, _colour = _ihdr_of(blob)
    stride = width * channels
    return [raw[row * (stride + 1)] for row in range(height)]


def _flat_png(blob):
    """`(width, height, channels, pixels)` for a picture this layer's writer made.

    The writer emits filter 0 on every scanline, so a reader for its output may
    assume that - and refuses anything else, which also means a writer that ever
    started emitting filtered scanlines (or extra chunks) would be caught here
    instead of quietly measured against the wrong bytes.
    """
    width, height, depth, colour = _ihdr_of(blob)
    if depth != 8 or colour not in (2, 6):
        raise ValueError('the writer produced an unsupported picture')
    if [name for name, _payload in _chunks_of(blob)] != [b'IHDR', b'IDAT', b'IEND']:
        raise ValueError('the writer produced unexpected chunks')
    width, channels, raw = _inflated(blob)
    stride = width * channels
    if len(raw) != height * (stride + 1):
        raise ValueError('wrong inflated length')
    pixels = bytearray(height * stride)
    for row in range(height):
        base = row * (stride + 1)
        if raw[base] != 0:
            raise ValueError('the writer emitted a filtered scanline')
        pixels[row * stride:(row + 1) * stride] = raw[base + 1:base + 1 + stride]
    return width, height, channels, pixels


def _rebuild(chunks):
    out = bytearray(b'\x89PNG\r\n\x1a\n')
    for kind, payload in chunks:
        out += struct.pack('>I', len(payload)) + kind + payload
        out += struct.pack('>I', zlib.crc32(kind + payload) & 0xffffffff)
    return bytes(out)


def _with_extra_chunk(blob, kind=b'tEXt', payload=b'key\x00value'):
    """The same pixels in a different file: a legal ancillary chunk is added."""
    pairs = []
    for name, body in _chunks_of(blob):
        pairs.append((name, body))
        if name == b'IHDR':
            pairs.append((kind, payload))
    return _rebuild(pairs)


def _with_broken_idat(blob):
    raw = bytearray(blob)
    raw[raw.index(b'IDAT') + 8] ^= 0xFF
    return bytes(raw)


def _with_unknown_filter(blob):
    width, channels, raw = _inflated(blob)
    del width, channels
    body = bytearray(raw)
    body[0] = 5                        # a filter number PNG does not define
    return _rebuild([(name, zlib.compress(bytes(body), 9) if name == b'IDAT' else payload)
                     for name, payload in _chunks_of(blob)])


def _with_palette_header(blob):
    """The picture re-declared as a palette image: a colour type this reader refuses."""
    return _rebuild([(name, payload[:9] + bytes((3,)) + payload[10:]) if name == b'IHDR'
                     else (name, payload) for name, payload in _chunks_of(blob)])


def _with_critical_chunk(blob):
    return _with_extra_chunk(blob, kind=b'ZZZZ', payload=b'critical')


# ---------------------------------------------------------------------------
# The oracle.  Written from the specification, not from the implementation.
# ---------------------------------------------------------------------------
def _oracle_block_of(material, row):
    """The block holding a finding's span, found by walking the blocks in order."""
    cursor = 0
    for page in material['pages']:
        for block in page['blocks']:
            start, end = cursor, cursor + len(block['text'])
            if start <= row['start'] and row['end'] <= end:
                return page, block
            cursor = end + 1
    return None


def _oracle_boxes(materials, rows):
    """The boxes this task's rule implies: one per block that holds an occurrence.

    Grouped by `(document, block)` rather than by block id alone: block ids are
    unique inside a material, not across a case, and an oracle that merged two
    materials' `p0001-b0001` would report a box shape the plan never claimed.  The
    objects compared are the plan's own keys - the document is the box's parent,
    not one of its fields.
    """
    boxes, index = [], {}
    for material in materials:
        for row in rows:
            if row['documentId'] != material['documentId']:
                continue
            found = _oracle_block_of(material, row)
            if found is None:
                continue
            page, block = found
            key = (material['documentId'], block['blockId'])
            if key in index:
                boxes[index[key]]['rowIds'].append(row['rowId'])
                continue
            index[key] = len(boxes)
            boxes.append({'blockId': block['blockId'], 'page': page['page'],
                          'bbox': list(block['bbox']), 'fill': list(FILL),
                          'rowIds': [row['rowId']]})
    return boxes


def _rows_of(receipt):
    """The findings list's rows - what the region layer itself is handed.

    Read through the T06.1 projection rather than off the receipt, because that is
    where `documentId` and `rowId` come from: an oracle reading a different shape
    would be measuring a different object.
    """
    return review.findings_list(receipt)['rows']


def _page_image(materials, document_id, number):
    for material in materials:
        if material['documentId'] != document_id:
            continue
        for page in material['pages']:
            if page['page'] == number:
                return page['image']
    raise KeyError('%s#%d' % (document_id, number))


def _damage(kind, materials):
    """Apply one named damage, returning the materials the review is built on."""
    damaged = json.loads(json.dumps(materials))
    if kind == 'none':
        return damaged
    if kind == 'drop-a-material':
        # The receipt still describes every material; the caller hands in one fewer.
        return damaged[:-1]
    if kind == 'use-a-character-outside-the-basic-plane':
        page = damaged[-1]['pages'][-1]
        page['blocks'][-1]['text'] += '\U0001f600'
        damaged[-1]['text'] += '\U0001f600'
        return damaged
    if kind == 'corrupt-an-image':
        page = damaged[0]['pages'][0]
        page['image'] = base64.b64encode(_with_broken_idat(base64.b64decode(page['image']))).decode()
        return damaged
    return damaged


def _damage_receipt(kind, receipt):
    """The damages that live on the receipt rather than on the material."""
    if kind == 'tamper-an-offset':
        # The row's span no longer holds the row's text: coordinates and text from
        # two different artefacts.  Shifted by one, so the offsets stay in range.
        damaged = json.loads(json.dumps(receipt))
        finding = damaged['documents'][0]['findings'][0]
        finding['start'] += 1
        finding['end'] += 1
        return damaged
    if kind == 'relabel-the-receipt':
        return dict(receipt, resolutionVersion='sensitive-resolution-v0')
    if kind == 'claim-the-case-is-resolved':
        return dict(receipt, resolved=not receipt['resolved'])
    return receipt


def _plan_of(materials, damage='none', enabled=ALL):
    """The plan alone: where the boxes go, and nothing decoded.

    Planning and rendering are separate calls, and so are the properties that hang
    off each.  Where a block begins in the recognised text, and which block a value
    sits in, are decided while planning; asking for a full review instead would make
    a check about offsets go red whenever the *painter* was the thing that broke,
    which is a false attribution rather than a strict one.
    """
    given = _damage(damage, materials)
    source = materials if damage == 'drop-a-material' else given
    try:
        receipt = _receipt(source, enabled)
    except sensitive.ResolutionError as error:
        return {'plan': None, 'refused': error.code, 'error': None}
    receipt = _damage_receipt(damage, receipt)
    try:
        return {'plan': regions.plan_regions(given, receipt), 'refused': None, 'error': None}
    except regions.RegionError as error:
        return {'plan': None, 'refused': None, 'error': error.code}


def _review_of(materials, damage, enabled=ALL):
    given = _damage(damage, materials)
    # A material that went missing has to be missing from the *file set*, not from
    # the receipt: resolving the reduced set would describe a different case and
    # nothing would ever disagree.
    source = materials if damage == 'drop-a-material' else given
    try:
        receipt = _receipt(source, enabled)
    except sensitive.ResolutionError as error:
        return {'materials': given, 'receipt': None, 'review': None,
                'refused': error.code, 'error': None}
    receipt = _damage_receipt(damage, receipt)
    try:
        review = regions.build_region_preview(given, receipt)
    except regions.RegionError as error:
        return {'materials': given, 'receipt': receipt, 'review': None,
                'refused': None, 'error': error.code}
    return {'materials': given, 'receipt': receipt, 'review': review,
            'refused': None, 'error': None}


def _receipt(materials, enabled, decisions=()):
    documents = [{'documentId': material['documentId'], 'text': material['text']}
                 for material in materials]
    return sensitive.resolve(documents, _policy(enabled), list(decisions))


def _fill_of(channels):
    return bytes(FILL) if channels == 4 else bytes(FILL[:3])


def _measure_pixels(source, produced, boxes, width, height, channels):
    """This file's own measurement of a produced page.

    Walks each box for `inside`/`filled`/`inside_changed`, then the complement of
    the boxes for `outside`.  Counted pixel by pixel rather than by subtracting box
    areas from a whole-image difference: those two are equal only if every
    differing pixel happens to lie in a box, which is the thing being checked.
    """
    fill = _fill_of(channels)
    stride = width * channels
    inside = filled = inside_changed = 0
    covered = {}
    for box in boxes:
        x0, y0, x1, y1 = box['bbox']
        row_fill = fill * (x1 - x0)
        for row in range(y0, y1):
            base = row * stride + x0 * channels
            stop = base + (x1 - x0) * channels
            inside += x1 - x0
            if produced[base:stop] == row_fill:
                filled += x1 - x0
            inside_changed += sum(1 for index in range(base, stop, channels)
                                  if produced[index:index + channels]
                                  != source[index:index + channels])
            covered.setdefault(row, []).append((x0, x1))
    outside = 0
    for row in range(height):
        cursor = 0
        for start, end in sorted(covered.get(row, ())) + [(width, width)]:
            if start > cursor:
                base = row * stride + cursor * channels
                stop = row * stride + start * channels
                for index in range(base, stop, channels):
                    if produced[index:index + channels] != source[index:index + channels]:
                        outside += 1
            cursor = max(cursor, end)
    return {'inside': inside, 'filled': filled, 'insideChanged': inside_changed, 'outside': outside}


def _file_digest_is_not_the_contract():
    """A demonstration, not a claim: the same pixels in a new file are a new file.

    The engine's writer emits filter 0 and one IDAT, so re-encoding a picture it
    just read gives different bytes and identical pixels.  A rule written on the
    file digest would therefore report a change on a page nothing happened to,
    which is why the contract's "did this page change" is the pixel digest.
    """
    blob = base64.b64decode(_corpus_cases()[0][1][0]['pages'][0]['image'])
    width, height, channels, pixels = regions.decode_image(blob)
    body = regions.encode_image(width, height, channels, pixels)
    return (hashlib.sha256(body).hexdigest() != hashlib.sha256(blob).hexdigest()
            and regions.pixel_digest(channels, pixels)
            == regions.pixel_digest(channels, regions.decode_image(body)[3]))


# ---------------------------------------------------------------------------
# The sweep
# ---------------------------------------------------------------------------
def sweep():
    """Every invariant, measured over every case."""
    checks = []

    def record(check_id, ok, detail):
        checks.append({'id': check_id, 'ok': bool(ok), 'detail': detail})

    built, failures = [], []
    for case_id, materials in _corpus_cases():
        outcome = _review_of(materials, 'none')
        if outcome['review'] is None:
            failures.append('%s: 被拒 %s' % (case_id, outcome['error']))
            continue
        built.append((case_id, materials, outcome['receipt'], outcome['review']))
    record('every-corpus-case-produced-a-review', not failures,
           '%d 个语料案件全部产出区域复核' % len(built) if not failures
           else '未产出：%s' % failures)

    pages_all = [(case_id, materials, receipt, review, material, page)
                 for case_id, materials, receipt, review in built
                 for material in review['materials'] for page in material['pages']]

    # (1) The recognised text is exactly the blocks read in order, and a page's
    # declared size is the picture's own.  Both recomputed here: an engine checking
    # its own join proves nothing.
    bad_text, bad_size = [], []
    for case_id, materials, _receipt_, review in built:
        for material in review['materials']:
            joined = '\n'.join(block['text'] for page in material['pages'] for block in page['blocks'])
            if material['text'] != joined:
                bad_text.append(case_id)
        for source in materials:
            joined = '\n'.join(block['text'] for page in source['pages'] for block in page['blocks'])
            if source['text'] != joined:
                bad_text.append(source['documentId'])
            for page in source['pages']:
                width, height, depth, colour = _ihdr_of(base64.b64decode(page['image']))
                if (page['width'], page['height']) != (width, height) or depth != 8 or colour not in (2, 6):
                    bad_size.append('%s#%d' % (source['documentId'], page['page']))
    record('the-recognised-text-is-the-blocks-read-in-order', not bad_text,
           '每份材料的识别文本等于其区块按序拼接（%d 份材料）' % len(pages_all) if not bad_text
           else '不一致：%s' % bad_text[:3])
    record('the-coordinate-belongs-to-the-page-it-was-declared-on', not bad_size,
           '每页声明的尺寸与图片自身 IHDR 的尺寸一致，且都是 8 位 RGB/RGBA（%d 页）' % len(pages_all)
           if not bad_size else '不一致：%s' % bad_size[:3])

    # (1b) The two text coordinate systems, re-derived here rather than read from
    # the blocks.  An occurrence's offsets index the *material's* text; the block it
    # is filed under declares where it begins; so the value is also a slice of that
    # block, at the offsets the two subtracted.  A screen marks the value inside the
    # block exactly that way, which means a document where the subtraction lands
    # elsewhere highlights the wrong words while every number on it still looks
    # reasonable - so the two halves are measured against each other rather than
    # each on its own.
    #
    # The control is a probe planned rather than rendered, because this property is
    # decided while planning: what it needs is two pages saying the same thing, where
    # a search would file the second page's values under the first page's block.
    repeat = _plan_of(_repeat_probe())
    documents = [('%s' % case_id, review) for case_id, _m, _r, review in built]
    if repeat['plan'] is None:
        documents.append(('repeat', None))
    else:
        documents.append(('repeat', repeat['plan']))
    unbridged, bridged, misfiled, starts = [], 0, [], []
    for case_id, document in documents:
        if document is None:
            unbridged.append('同文探针被拒 %s' % (repeat['error'] or repeat['refused']))
            continue
        for material in document['materials']:
            spans, cursor = {}, 0
            for page in material['pages']:
                for block in page['blocks']:
                    if block['textStart'] != cursor or \
                            material['text'][cursor:cursor + len(block['text'])] != block['text']:
                        unbridged.append('%s/%s 声明从 %d 开始'
                                         % (case_id, block['blockId'], block['textStart']))
                    spans[block['blockId']] = (cursor, block['text'])
                    cursor += len(block['text']) + 1
            if cursor - 1 != len(material['text']):
                unbridged.append('%s 的全文没有被区块铺满' % case_id)
            for page in material['pages']:
                for occurrence in page['occurrences']:
                    offset, text = spans[occurrence['blockId']]
                    begin, end = occurrence['ocrStart'] - offset, occurrence['ocrEnd'] - offset
                    if not 0 <= begin < end <= len(text) or text[begin:end] != occurrence['text']:
                        unbridged.append('%s/%s 换算后落在区块之外' % (case_id, occurrence['rowId']))
                    bridged += 1
        if case_id != 'repeat':
            continue
        # The control's own two facts: the identical blocks have different starts,
        # and the second page's values are filed under the second page's block.
        starts = [block['textStart'] for page in document['materials'][0]['pages']
                  for block in page['blocks']]
        if starts != [0, len(document['materials'][0]['pages'][0]['blocks'][0]['text']) + 1]:
            misfiled.append('两个相同区块的起点是 %s' % starts)
        for page in document['materials'][0]['pages']:
            for occurrence in page['occurrences']:
                if occurrence['blockId'] != 'p%04d-b0001' % page['page']:
                    misfiled.append('%s 被记到了 %s' % (occurrence['rowId'], occurrence['blockId']))
    bridge_bad = unbridged + misfiled
    record('a-block-and-the-values-inside-it-speak-the-same-offsets', not bridge_bad,
           '每块声明自己在识别文本中的起点，逐块首尾相接铺满全文；命中按该起点换算后落在本章区块里、'
           '且恰是那个值（%d 个命中）；对照探针：两页同文时区块起点为 %s，第二页的命中归于第二页的区块'
           % (bridged, starts) if not bridge_bad else str(bridge_bad[:3]))

    # (2) The boxes, re-derived from the recognised text and the findings list
    # rather than read from the plan, and the correspondence both ways.
    box_mismatch, naming, orphan = [], [], []
    for case_id, materials, receipt, review in built:
        actual = [box for material in review['materials'] for page in material['pages']
                  for box in page['boxes']]
        expected = _oracle_boxes(materials, _rows_of(receipt))
        if json.dumps(expected, sort_keys=True) != json.dumps(actual, sort_keys=True):
            box_mismatch.append(case_id)
        named = [row_id for box in actual for row_id in box['rowIds']]
        occurrences = [occurrence['rowId'] for material in review['materials']
                       for page in material['pages'] for occurrence in page['occurrences']]
        if sorted(named) != sorted(occurrences) or len(set(named)) != len(named):
            naming.append(case_id)
        holding = {block['blockId'] for material in review['materials'] for page in material['pages']
                   for block in page['blocks'] if block['rowIds']}
        if holding != {box['blockId'] for box in actual}:
            orphan.append(case_id)
    record('the-box-is-the-block-the-occurrence-lives-in', not box_mismatch,
           '遮挡框由本文件从识别文本与清单行独立推出，与计划逐字节一致（%d 个框）'
           % sum(len(page['boxes']) for _c, _m, _r, v, _material, page in pages_all)
           if not box_mismatch else str(box_mismatch[:3]))
    record('every-occurrence-is-named-by-exactly-one-box', not naming,
           '每个命中恰被一个框指名一次（共 %d 个命中）'
           % sum(len(box['rowIds']) for _c, _m, _r, _v, _material, page in pages_all
                 for box in page['boxes']) if not naming else str(naming[:3]))
    record('a-block-with-no-occurrence-gets-no-box', not orphan,
           '有框的区块恰是有命中的区块：两个集合相等，没有命中不会多画一个框'
           if not orphan else str(orphan[:3]))

    # (3) Disjoint rectangles inside their page: what makes "outside the boxes" well
    # defined, and the painted area a sum rather than a function of paint order.
    geometry = []
    for _c, _m, _r, _v, material, page in pages_all:
        boxes = page['boxes']
        for index, box in enumerate(boxes):
            x0, y0, x1, y1 = box['bbox']
            if not 0 <= x0 < x1 <= page['width'] or not 0 <= y0 < y1 <= page['height']:
                geometry.append('%s#%d/%s' % (material['documentId'], page['page'], box['blockId']))
            for other in boxes[index + 1:]:
                ax0, ay0, ax1, ay1 = box['bbox']
                bx0, by0, bx1, by1 = other['bbox']
                if ax0 < bx1 and bx0 < ax1 and ay0 < by1 and by0 < ay1:
                    geometry.append('%s#%d 重叠' % (material['documentId'], page['page']))
    record('the-boxes-are-disjoint-and-inside-their-page', not geometry,
           '所有遮挡框互不重叠、都落在本页像素范围内' if not geometry else str(geometry[:3]))

    # (4) A value split across two blocks has no covering rectangle: refused, with
    # the same text in one block as the control.
    split = _review_of(_split_probe(), 'none')
    merged = _review_of(_merged_probe(), 'none')
    record('the-value-stays-inside-one-block',
           split['error'] == 'SENSITIVE_REGION_SPAN_SPLIT' and merged['error'] is None,
           '跨块的值被具名拒绝（%s）；同一段文本合成一个区块则被接受（%s，%d 个框）——'
           '拒绝是关于粒度而不是关于文本'
           % (split['error'], merged['error'] or '产出',
              merged['review']['stats']['boxCount'] if merged['review'] else 0))
    mixed_error, _mixed_plan = _keep_mask_probe(True)
    separated_error, separated_plan = _keep_mask_probe(False)
    separated_boxes = (separated_plan['materials'][0]['pages'][0]['boxes']
                       if separated_plan else [])
    record('a-kept-word-and-mask-in-one-ocr-block-are-refused',
           mixed_error == 'SENSITIVE_REGION_KEEP_MASK_CONFLICT'
           and separated_error is None and separated_plan['publishable']
           and [box['blockId'] for box in separated_boxes] == ['p0001-b0002'],
           '同块的保留词和遮挡项被具名拒绝（%s）；分块对照只遮挡识别区块 %s'
           % (mixed_error, [box['blockId'] for box in separated_boxes]))

    # (5) The plan is bound to the picture it was made against: the same pixels in
    # a different file are a different picture as far as the digest is concerned.
    stale = '未取得计划'
    if built:
        _case_id, materials, receipt, _review = built[0]
        plan = regions.plan_regions(materials, receipt)
        swapped = json.loads(json.dumps(materials))
        swapped[0]['pages'][0]['image'] = base64.b64encode(
            _with_extra_chunk(base64.b64decode(swapped[0]['pages'][0]['image']))).decode()
        try:
            regions.render_region_plan(swapped, plan)
            stale = '被接受'
        except regions.RegionError as error:
            stale = error.code
    record('a-plan-presented-against-another-picture-is-refused',
           stale == 'SENSITIVE_REGION_REGION_STALE',
           '同一像素换一个文件（多一个合法 tEXt 块）后，按原计划渲染被拒：%s' % stale)
    record('the-plan-and-the-render-agree-on-what-was-shown',
           bool(built) and all(_review_of(materials, 'none')['review']['regionDigest']
                               == review['regionDigest'] for _c, materials, _r, review in built)
           and len(built[0][3]['regionDigest']) == 64,
           '每案的摘要由计划产出并被渲染接受（%d 位十六进制）' % len(built[0][3]['regionDigest']))

    # (6) The headline, measured on the produced bytes with this file's own reader.
    not_changed, not_filled, moved, verbatim, wrong_count = [], [], [], [], []
    painted = hitless = 0
    inside_total = outside_total = changed_total = 0
    for case_id, materials, _receipt_, _review, material, page in pages_all:
        output = page['output']
        if output is None:
            continue
        label = '%s#%d' % (material['documentId'], page['page'])
        if not page['boxes']:
            hitless += 1
            if (output['outputSha256'] != page['imageSha256'] or output['reencoded']
                    or output['image'] != _page_image(materials, material['documentId'], page['page'])
                    or output['inputPixelSha256'] != output['outputPixelSha256']
                    or output['changedPixelCount'] or output['boxPixelCount']):
                verbatim.append(label)
            continue
        painted += 1
        source = regions.decode_image(base64.b64decode(
            _page_image(materials, material['documentId'], page['page'])))
        produced = _flat_png(base64.b64decode(output['image']))
        if (source[0], source[1], source[2]) != (produced[0], produced[1], produced[2]):
            wrong_count.append('%s 形状不符' % label)
            continue
        measured = _measure_pixels(bytes(source[3]), produced[3], page['boxes'],
                                  source[0], source[1], source[2])
        inside_total += measured['inside']
        outside_total += measured['outside']
        changed_total += measured['insideChanged']
        if measured['inside'] != output['boxPixelCount'] or measured['filled'] != output['filledPixelCount']:
            wrong_count.append('%s 计数不符' % label)
        if measured['filled'] != measured['inside']:
            not_filled.append('%s 框内非纯填充色 %d/%d' % (label, measured['filled'], measured['inside']))
        if measured['outside'] or measured['outside'] != output['outsideChangedPixelCount']:
            moved.append('%s：框外改动 %d' % (label, measured['outside']))
        if (measured['insideChanged'] <= 0
                or measured['insideChanged'] != output['changedPixelCount']
                or output['inputPixelSha256'] == output['outputPixelSha256']
                or output['outputSha256'] == page['imageSha256']):
            not_changed.append(label)
    record('a-painted-page-really-changed-pixels', not not_changed and not wrong_count,
           '%d 个被涂页面：框内共 %d 个像素真的变了（文本说删了而图片没动，在这里是不可能的）'
           % (painted, changed_total) if not not_changed and not wrong_count
           else str((not_changed + wrong_count)[:3]))
    record('inside-every-box-every-pixel-is-the-fill', not not_filled and painted > 0,
           '用本文件自己的读取器复核输出图：%d 个像素、框内每个都等于填充色（%d 页）'
           % (inside_total, painted) if not not_filled else str(not_filled[:3]))
    record('outside-the-boxes-nothing-moved', not moved and painted > 0,
           '%d 页被涂，框外 %d 处变动（逐像素复核，与引擎上报的数一致）' % (painted, outside_total)
           if not moved else str(moved[:3]))
    record('a-page-with-no-box-comes-back-byte-identical', not verbatim and hitless > 0,
           '%d 个无框页面原样返回调用者的字节：未重新编码、文件摘要与像素摘要都不变'
           % hitless if not verbatim else str(verbatim[:3]))
    record('the-picture-is-what-changed-not-the-file', _file_digest_is_not_the_contract(),
           '演示：把输入像素原样重编码，文件摘要必变而像素摘要不变——所以「图片变了没有」'
           '的判据只能是像素，不能是文件')

    # (7) The text layer and the picture layer agree about what is redacted - and
    # where they could not agree, no output is produced at all.
    #
    # Two statements, because the two shapes are not the same statement.  In a
    # publishable case every occurrence has a token, so the boxes cover exactly the
    # occurrences the text replaces and the text really shortens.  In a case that
    # cannot be published the picture is the *stronger* of the two: a box needs no
    # token, so an occurrence with no entity still gets one - it is exactly that
    # asymmetry, a picture already clean beside a draft that still carries the
    # value, that makes publishing the pair misleading, and the check below states
    # it as the reason the output refuses.
    text_mismatch, text_evidence, shortening = [], [], 0
    seen_publishable = seen_blocked = False
    for case_id, materials, receipt, review in built:
        rows = _rows_of(receipt)
        boxes = [box for material in review['materials'] for page in material['pages']
                 for box in page['boxes']]
        covered = {row_id for box in boxes for row_id in box['rowIds']}
        tokens = {row['rowId'] for row in rows if row['suggestedToken']}
        unplaced = {row['rowId'] for row in rows if row['entityId'] is None}
        everything = {row['rowId'] for row in rows}
        if review['publishable']:
            seen_publishable = True
            # A hitless case has all three sets empty and that is not a mismatch;
            # vacuity is guarded below, where the corpus as a whole must contain a
            # case that really shortens.
            if covered != tokens or tokens != everything:
                text_mismatch.append('%s 图片与文本的改动集不等' % case_id)
                continue
            documents = [{'documentId': material['documentId'], 'text': material['text']}
                         for material in materials]
            redacted = {entry['documentId']: entry['text']
                        for entry in sensitive.redacted_case(documents, receipt)}
            shortened = sum(len(material['text']) - len(redacted[material['documentId']])
                            for material in materials)
            shortening += shortened
            # Only a case that had something to replace has to have got shorter: a
            # page with no occurrence is a legitimate member of the corpus, and
            # requiring every case to shorten would make "the text is redacted"
            # mean "every case has something to redact".
            if tokens and shortened <= 0:
                text_mismatch.append('%s 文本未真的缩短' % case_id)
            text_evidence.append('%s：%d 个命中＝%d 个有代称＝%d 个被框覆盖，文本缩短 %d'
                                 % (case_id, len(everything), len(tokens), len(covered), shortened))
        else:
            seen_blocked = True
            if not (covered == everything and tokens == everything - unplaced and unplaced):
                text_mismatch.append('%s 未完成案件的不对称不符' % case_id)
            text_evidence.append('%s：%d 个命中全部有框，其中 %d 个没有代称（图片比文本多遮 %d 处，'
                                 '正因如此不产出输出图）'
                                 % (case_id, len(everything), len(unplaced), len(unplaced)))
    record('the-text-and-the-picture-redact-the-same-occurrences',
           not text_mismatch and shortening > 0 and seen_publishable and seen_blocked,
           '图片的改动集与文本被换成代称的那些处相等；不可发布案件里图片不会假装等同（%s）'
           % '；'.join(text_evidence) if not text_mismatch else str(text_mismatch[:3]))

    # (8) A case that cannot be finished has a map and no output.
    blocked = [review for _c, _m, _r, review in built if not review['publishable']]
    blocked_pages = [page for review in blocked for material in review['materials']
                     for page in material['pages']]
    refusal_names = sorted({page['refusalCode'] for page in blocked_pages})
    blocked_ok = bool(blocked) and refusal_names == ['SENSITIVE_REGION_AGENT_UNPUBLISHABLE'] \
        and all(page['output'] is None for page in blocked_pages) \
        and all(review['blockingRowIds'] for review in blocked) \
        and all(review['stats']['paintedPageCount'] == 0
                and review['stats']['refusedPageCount'] == review['stats']['pageCount']
                and review['stats']['outputPageCount'] == 0 for review in blocked) \
        and all(review['stats']['boxCount'] > 0 for review in blocked)
    record('an-unfinished-case-produces-no-output-image', blocked_ok,
           '%d 案不可发布：%d 页输出逐页具名拒绝（%s）、阻塞行被列名，而坐标与 %d 个框照常给出'
           % (len(blocked), len(blocked_pages), '、'.join(refusal_names),
              sum(review['stats']['boxCount'] for review in blocked)) if blocked_ok
           else '未完成案件的处理不符（被拒页面名 %s、框数 %s）'
                % (refusal_names, [review['stats']['boxCount'] for review in blocked]))

    # (9) Planning reads the header; rendering reads the pixels.
    broken_materials = _damage('corrupt-an-image', _fixture_case('r1'))
    planned = None
    try:
        planned = regions.plan_regions(broken_materials, _receipt(broken_materials, ALL))
    except regions.RegionError:
        planned = None
    broken = _review_of(_fixture_case('r1'), 'corrupt-an-image')
    record('the-plan-needs-the-header-and-the-render-needs-the-pixels',
           planned is not None and planned['stats']['boxCount'] > 0
           and broken['error'] == 'SENSITIVE_REGION_INPUT_INVALID',
           'IHDR 完好而 IDAT 损坏的文件：仍能列出 %s 个坐标，产出图片时具名拒绝（%s）'
           % (planned['stats']['boxCount'] if planned else '0', broken['error']))

    # (10) The reader reads another implementation's bytes, including filters a
    # writer would not choose for itself.
    filters, undecodable, fixture_pages = set(), [], 0
    for entry in _fixture()['cases']:
        for material in entry['materials']:
            for page in material['pages']:
                fixture_pages += 1
                blob = base64.b64decode(page['image'])
                filters.update(_filters_of(blob))
                try:
                    width, height, channels, _pixels = regions.decode_image(blob)
                except regions.PngError as error:
                    undecodable.append('%s/%d: %s' % (entry['caseId'], page['page'], error))
                else:
                    if (width, height) != (page['width'], page['height']) or channels not in (3, 4):
                        undecodable.append('%s/%d 形状不符' % (entry['caseId'], page['page']))
    record('the-reader-reads-another-implementations-png',
           not undecodable and filters == {0, 1, 2, 3, 4},
           'Node 的 zlib 写出的 %d 页全部被读出，扫描线过滤器覆盖 %s'
           % (fixture_pages, sorted(filters)) if not undecodable else str(undecodable[:3]))

    # (11) The codec is a round trip, and the writer is steady.
    round_trip = []
    for entry in _fixture()['cases']:
        for material in entry['materials']:
            for page in material['pages']:
                width, height, channels, pixels = regions.decode_image(base64.b64decode(page['image']))
                first = regions.encode_image(width, height, channels, pixels)
                second = regions.encode_image(width, height, channels, pixels)
                if bytes(regions.decode_image(first)[3]) != bytes(pixels) or first != second:
                    round_trip.append('%s/%d' % (entry['caseId'], page['page']))
    record('the-codec-is-a-round-trip-and-the-writer-is-steady', not round_trip,
           '每页读—写—读回像素不变，且同一输入两次写出同一串字节' if not round_trip
           else str(round_trip[:3]))

    # (12) The reader refuses what it cannot read rather than guessing.
    base = base64.b64decode(_fixture()['cases'][0]['materials'][0]['pages'][0]['image'])
    crafted = {'not-a-picture': b'this is not a picture',
               'truncated': base[:40],
               'broken-crc': _with_broken_idat(base),
               'unknown-filter': _with_unknown_filter(base),
               'palette-colour-type': _with_palette_header(base),
               'unknown-critical-chunk': _with_critical_chunk(base)}
    unread, wrongly_accepted = {}, []
    for label, blob in crafted.items():
        try:
            regions.decode_image(blob)
            wrongly_accepted.append(label)
        except regions.PngError as error:
            unread[label] = str(error)
    record('the-reader-refuses-what-it-cannot-read',
           not wrongly_accepted and len(unread) == len(crafted),
           '%d 种读不出的文件逐条被拒：%s' % (len(crafted), '、'.join(
               '%s(%s)' % (key, value) for key, value in sorted(unread.items())))
           if not wrongly_accepted else '被接受了：%s' % wrongly_accepted)

    # (13) Every code the vocabulary names has an input behind it - except the two
    # that are guards, which are declared instead of faked into reachability.
    produced = {damage: _review_of(_fixture_case(DAMAGE_CASE[damage]), damage)['error']
                for damage in DAMAGES}
    produced['split-value'] = split['error']
    produced['keep-mask-conflict'] = mixed_error
    produced['stale-plan'] = stale
    produced['unpublishable'] = 'SENSITIVE_REGION_AGENT_UNPUBLISHABLE' if blocked else None
    raised = {code for code in produced.values() if code}
    guards = set(regions.RegionError.GUARD_CODES)
    vocabulary = set(regions.RegionError.CODES) - guards
    record('every-input-refusal-is-producible',
           raised == vocabulary and vocabulary <= set(regions.RegionError.CODES)
           and guards <= set(regions.RegionError.CODES),
           '%d 类可被输入触发的拒绝码逐条真的产生过（另有 %d 类守卫码声明在案、不由输入触发）：%s'
           % (len(vocabulary), len(guards),
              '、'.join('%s→%s' % (key, value) for key, value in sorted(produced.items()))))
    record('no-well-formed-case-raises-a-guard',
           not (raised & guards) and len(guards) == 2 and not _guards_raised(_corpus_cases()),
           '语料中没有任何合法案件触发守卫码（守卫只在画笔出错时该响，不该对着正常输入响）；'
           '两个守卫码由验收台的变异各证一次')

    # (14) The page bounds are the OCR contract's own numbers, so a block the OCR
    # layer recognises is a block this layer can place.
    ocr = OCR_CONTRACT.read_text(encoding='utf-8')
    page_max = re.search(r'page:z\.number\(\)\.int\(\)\.min\(1\)\.max\((\d+)\)', ocr)
    side_max = re.search(r'width:z\.number\(\)\.int\(\)\.min\(1\)\.max\((\d+)\)', ocr)
    block_max = re.search(r'n>(\d+)', ocr)
    record('the-page-bounds-are-the-ocr-contracts-own-numbers',
           bool(page_max and side_max and block_max and 'p\\d{4}-b\\d{4}' in ocr)
           and regions.MAX_PAGES == int(page_max.group(1))
           and regions.MAX_SIDE == int(side_max.group(1))
           and regions.MAX_BLOCKS_PER_PAGE == int(block_max.group(1))
           and regions._BLOCK_ID.pattern == 'p\\d{4}-b\\d{4}\\Z',
           '页码上限 %d、边长上限 %d、每页区块上限 %d、区块名形状 %s 与 OCR 契约同源'
           % (regions.MAX_PAGES, regions.MAX_SIDE, regions.MAX_BLOCKS_PER_PAGE,
              regions._BLOCK_ID.pattern))

    # (15) The contract is the module's own declaration, not a copy beside it.
    contract = regions.contract()
    record('the-contract-is-derivable-from-the-module',
           contract['regionVersion'] == regions.REGIONS_VERSION
           and contract['fill'] == list(regions.OCCLUSION_FILL)
           and contract['codes'] == list(regions.RegionError.CODES)
           and contract['guardCodes'] == list(regions.RegionError.GUARD_CODES)
           and set(contract['categoryIds']) == set(sensitive.IMPLEMENTED_IDS),
           '契约由模块自身导出：%d 类拒绝码（其中 %d 类守卫）、%d 个类别、填充色 %s'
           % (len(contract['codes']), len(contract['guardCodes']),
              len(contract['categoryIds']), contract['fill']))

    # (16) Non-vacuity: every shape some check above depends on really occurred.
    painted_pages = [page for _c, _m, _r, _v, _material, page in pages_all
                     if page['boxes'] and page['output']]
    hitless_pages = [page for _c, _m, _r, _v, _material, page in pages_all
                     if not page['boxes'] and page['output']]
    shared = [review for _c, _m, _r, review in built
              if 0 < review['stats']['boxCount'] < review['stats']['occurrenceCount']]
    multipage = [material for _c, _m, _r, _v, _material, page in pages_all
                 if len(_material['pages']) > 1]
    nonvacuous = (len(built) >= 5 and painted_pages and hitless_pages and shared and multipage
                  and blocked and changed_total > 0 and inside_total == changed_total
                  and len(filters) == 5)
    record('the-measurement-is-not-vacuous', nonvacuous,
           '%d 案：%d 个被涂页面、%d 个无框页面、%d 个多页材料、%d 个「两命中共用一框」、'
           '%d 个不可发布；框内共改变 %d 个像素'
           % (len(built), len(painted_pages), len(hitless_pages), len(multipage),
              len(shared), len(blocked), changed_total))

    return {'checks': checks, 'measurements': {
        'cases': len(built), 'corpusCases': len(_corpus_cases()),
        'materials': sum(len(review['materials']) for _c, _m, _r, review in built),
        'pages': len(pages_all),
        'paintedPages': painted, 'hitlessPages': hitless,
        'multiPageMaterials': len(multipage), 'sharedBoxCases': len(shared),
        'publishableCases': sum(1 for _c, _m, _r, review in built if review['publishable']),
        'unpublishableCases': len(blocked),
        'occurrences': sum(review['stats']['occurrenceCount'] for _c, _m, _r, review in built),
        'coveredOccurrences': sum(review['stats']['coveredOccurrenceCount']
                                  for _c, _m, _r, review in built),
        'boxes': sum(review['stats']['boxCount'] for _c, _m, _r, review in built),
        'plannedBoxPixels': sum(review['stats']['plannedBoxPixelCount']
                                for _c, _m, _r, review in built),
        'changedPixels': changed_total, 'insidePixels': inside_total,
        'outsidePixels': outside_total, 'loadedFilters': sorted(filters),
        'craftedFiles': len(crafted), 'refusals': produced, 'failures': failures,
        'guardsRaised': _guards_raised(_corpus_cases())}}


def _guards_raised(cases):
    """Which guard codes a well-formed case reached - ideally none.

    The guards exist to catch this layer's own painter going wrong, so a
    legitimate case that reached one would mean the guard fires on correct work -
    which is the failure mode of a guard written too eagerly.  Measured by running
    the corpus once more and looking at the code of any refusal, including the
    cases the first pass reported as failures.

    The names are returned rather than a boolean because the acceptance has to
    *observe* a guard firing when it mutates the painter: "the sweep went red" is
    not the same statement as "the guard this mutation targets is what fired".
    """
    raised = set()
    for _case_id, materials in cases:
        try:
            regions.build_region_preview(materials, _receipt(materials, ALL))
        except regions.RegionError as error:
            if error.code in regions.RegionError.GUARD_CODES:
                raised.add(error.code)
    return sorted(raised)


def regions_request():
    """A list of reviews read from stdin, for the cross-language check.

    The request is ``{'requests': [{'id', 'case'|'materials', 'damage'}]}`` and
    every answer carries the same keys whichever branch it took, so a caller never
    has to guess which shape a failure left behind.
    """
    request = json.loads(sys.stdin.read())
    wanted = request.get('requests', [])
    if type(wanted) is not list or not wanted:
        return {'results': [], 'error': 'NO_REQUESTS'}
    enabled = request.get('enabled', ALL)
    results = []
    for entry in wanted:
        if type(entry) is not dict or type(entry.get('id')) is not str:
            return {'results': [], 'error': 'MALFORMED_REQUEST'}
        materials = entry.get('materials') or _fixture_case(entry.get('case'))
        if materials is None and entry.get('case') == 'split-value':
            materials = _split_probe()
        if materials is None:
            results.append({'id': entry['id'], 'materials': None, 'receipt': None,
                            'review': None, 'refused': False, 'error': 'UNKNOWN_CASE'})
            continue
        outcome = _review_of(materials, entry.get('damage', 'none'), enabled)
        results.append({'id': entry['id'], 'materials': outcome['materials'],
                        'receipt': outcome['receipt'], 'review': outcome['review'],
                        'refused': outcome['refused'], 'error': outcome['error']})
    return {'results': results}


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('command', choices=('contract', 'sweep', 'regions'))
    arguments = parser.parse_args()
    if arguments.command == 'contract':
        document = regions.contract()
    elif arguments.command == 'sweep':
        document = sweep()
    else:
        document = regions_request()
    sys.stdout.write(json.dumps(document, ensure_ascii=False, sort_keys=True))
    return 0


if __name__ == '__main__':
    sys.exit(main())
