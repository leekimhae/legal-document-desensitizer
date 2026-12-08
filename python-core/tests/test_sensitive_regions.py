"""Unit tests for the image-region review (`sensitive-regions-v1`, T06.5).

The acceptance's sweep measures what the task asks for - the coordinates, the
boxes, and the pixels that changed - and these pin the smaller pieces it would be
tedious to reach from there: the codec on each of PNG's five scanline filters, the
two halves of the layer that only *look* like one call, the refusals a material
can earn one key at a time, and the vocabulary the layer prints.

Two design facts shape every expectation below.  Planning and rendering are
separate calls, so "the coordinates can be listed" and "a picture can be
produced" are different statements - the first needs the PNG header and the
second needs the pixels, and there is a file in here whose header is intact and
whose pixels are not.  And a box is the rectangle of the recognised block that
holds the value, so a value that spans two blocks has no covering rectangle at
all: that is a named refusal, and the same text in one block is its control.

The pictures written here are written by *this file*, over all five filters,
rather than by the engine's writer: a reader tested only against its own encoder
has been tested against nothing.
"""
import base64
import hashlib
import json
import struct
import sys
import unittest
import zlib
from pathlib import Path

sys.dont_write_bytecode = True
REPO = Path(__file__).absolute().parents[2]
sys.path.insert(0, str(REPO / 'python-core'))
from desensitizer_core import sensitive  # noqa: E402
from desensitizer_core.sensitive import regions  # noqa: E402

FIXTURES = REPO / 'tests' / 'product' / 'fixtures'
CORPUS = json.loads((FIXTURES / 'region-materials.json').read_text(encoding='utf-8'))
POLICY = {'policyVersion': sensitive.POLICY_VERSION, 'enabled': list(sensitive.IMPLEMENTED_IDS)}


# ---------------------------------------------------------------------------
# A PNG writer built here, with all five filters.  Deliberately not the engine's.
# ---------------------------------------------------------------------------
def _paeth(left, up, up_left):
    estimate = left + up - up_left
    distances = (abs(estimate - left), abs(estimate - up), abs(estimate - up_left))
    if distances[0] <= distances[1] and distances[0] <= distances[2]:
        return left
    return up if distances[1] <= distances[2] else up_left


def _filter(kind, line, above, channels):
    out = bytearray()
    for index, value in enumerate(line):
        left = line[index - channels] if index >= channels else 0
        up = above[index]
        up_left = above[index - channels] if index >= channels else 0
        predictor = {0: 0, 1: left, 2: up, 3: (left + up) // 2,
                     4: _paeth(left, up, up_left)}.get(kind, 0)
        out.append((value - predictor) & 0xFF)
    return bytes(out)


def _chunk(kind, payload):
    return (struct.pack('>I', len(payload)) + kind + payload
            + struct.pack('>I', zlib.crc32(kind + payload) & 0xFFFFFFFF))


def craft(width, height, channels, pixels, kinds=None, extra=(), colour_type=None,
          bit_depth=8, interlace=0, break_pixels=False, signature=None):
    """A PNG over the given pixels, with whichever filters the caller asks for."""
    kinds = list(kinds) if kinds else [row % 5 for row in range(height)]
    stride = width * channels
    raw, above = bytearray(), bytes(stride)
    for row in range(height):
        line = bytes(pixels[row * stride:(row + 1) * stride])
        raw.append(kinds[row])
        raw.extend(_filter(kinds[row], line, above, channels))
        above = line
    body = bytearray(signature if signature is not None else b'\x89PNG\r\n\x1a\n')
    body += _chunk(b'IHDR', struct.pack('>IIBBBBB', width, height, bit_depth,
                                        colour_type if colour_type is not None else (2 if channels == 3 else 6),
                                        0, 0, interlace))
    for kind, payload in extra:
        body += _chunk(kind, payload)
    stream = zlib.compress(bytes(raw), 9)
    # A deflate stream whose last four bytes are gone still frames as an IDAT with
    # a correct CRC, and still fails to inflate: the header is intact, the pixels
    # are not - which is exactly the file this layer's two halves differ on.
    body += _chunk(b'IDAT', stream[:-4] if break_pixels else stream)
    body += _chunk(b'IEND', b'')
    return bytes(body)


def base(image_bytes):
    return base64.b64encode(image_bytes).decode('ascii')


def gradient(width, height, channels, seed=7):
    """Pixels that vary along both axes, so a wrong filter shows up as wrong bytes."""
    pixels = bytearray()
    for row in range(height):
        for column in range(width):
            for channel in range(channels):
                pixels.append((seed * 31 + row * 17 + column * 41 + channel * 89) % 251)
    return pixels


def picture(width=32, height=12, channels=3, **options):
    return base(craft(width, height, channels, gradient(width, height, channels), **options))


# ---------------------------------------------------------------------------
# Materials, and the receipt they resolve to.
# ---------------------------------------------------------------------------
def page(number, width, height, image, blocks):
    return {'page': number, 'width': width, 'height': height, 'image': image, 'blocks': blocks}


def whole(text, image, width=96, height=64, document_id='m1'):
    """One page, one block that is the whole page's text."""
    box = [8, 8, width - 8, height - 8]
    return {'documentId': document_id, 'text': text,
            'pages': [page(1, width, height, image,
                           [{'blockId': 'p0001-b0001', 'bbox': box, 'text': text}])]}


def receipt_of(materials):
    return sensitive.resolve([{'documentId': material['documentId'], 'text': material['text']}
                              for material in materials], POLICY)


class MixedSuggestionScope(unittest.TestCase):
    def test_mixed_suggestions_do_not_demand_boxes_for_verified_text_findings(self):
        from test_final_regions import mixed_case
        materials, receipt, _decision, _draft, documents = mixed_case()
        try:
            plan = regions.plan_regions(materials, receipt, case_documents=documents)
        except TypeError as error:
            self.fail('OCR suggestions must accept the complete mixed source bundle: ' + str(error))
        self.assertEqual([item['documentId'] for item in plan['materials']], ['m1'])
        self.assertTrue(plan['publishable'])


def corpus(case_id):
    return [case for case in CORPUS['cases'] if case['caseId'] == case_id][0]['materials']


def preview_of(materials):
    return regions.build_region_preview(materials, receipt_of(materials))


def refusal(materials, receipt=None):
    """The code this layer refuses the material with, or `None` when it accepts it.

    The receipt is a parameter so that a material too broken to resolve against -
    one with no text at all - can still be handed to the layer, which is where the
    refusal lives.
    """
    try:
        regions.build_region_preview(materials, receipt if receipt is not None else receipt_of(materials))
    except regions.RegionError as error:
        return error.code
    return None


FIXTURE_IMAGE = corpus('r1')[0]['pages'][0]['image']
FIXTURE_TEXT = '原告李四，\n身份证号 110101198503050039，\n到庭。'


class Codec(unittest.TestCase):
    def test_every_filter_round_trips_to_the_pixels_it_started_from(self):
        pixels = gradient(32, 12, 3)
        for kind in range(5):
            blob = craft(32, 12, 3, pixels, kinds=[kind] * 12)
            width, height, channels, decoded = regions.decode_image(blob)
            self.assertEqual((width, height, channels), (32, 12, 3), f'filter {kind}')
            self.assertEqual(bytes(decoded), bytes(pixels), f'filter {kind}')
        # The five filters in one file as well: the predictor is per scanline, and
        # a reader that carried the previous line's filter forward would pass the
        # five separate cases above and fail this one.
        mixed = craft(32, 12, 3, pixels)
        self.assertEqual(bytes(regions.decode_image(mixed)[3]), bytes(pixels))

    def test_the_reader_reads_rgba_as_four_channels(self):
        pixels = gradient(16, 8, 4)
        width, height, channels, decoded = regions.decode_image(craft(16, 8, 4, pixels))
        self.assertEqual((width, height, channels), (16, 8, 4))
        self.assertEqual(bytes(decoded), bytes(pixels))

    def test_the_writer_is_a_round_trip_and_the_reader_reads_rgba(self):
        pixels = gradient(20, 9, 3)
        written = regions.encode_image(20, 9, 3, pixels)
        self.assertEqual(regions.decode_image(written)[:3], (20, 9, 3))
        self.assertEqual(bytes(regions.decode_image(written)[3]), bytes(pixels))
        self.assertEqual(written, regions.encode_image(20, 9, 3, regions.decode_image(written)[3]),
                         'the writer is steady: encoding what it wrote gives the same bytes')
        # The control: the same pixels behind other filters are a different file,
        # and the reader still reads them.
        self.assertNotEqual(written, craft(20, 9, 3, pixels, kinds=[4] * 9))
        self.assertEqual(bytes(regions.decode_image(craft(20, 9, 3, pixels, kinds=[4] * 9))[3]),
                         bytes(pixels))
        self.assertTrue(written.startswith(b'\x89PNG\r\n\x1a\n'))

    def test_the_pixel_digest_survives_re_encoding_and_not_a_pixel_moving(self):
        pixels = gradient(24, 6, 3)
        flat = regions.encode_image(24, 6, 3, pixels)
        filtered = craft(24, 6, 3, pixels, kinds=[4] * 6)
        self.assertNotEqual(flat, filtered, 'the two files differ')
        self.assertEqual(regions.pixel_digest(3, regions.decode_image(flat)[3]),
                         regions.pixel_digest(3, regions.decode_image(filtered)[3]),
                         'the same pixels are the same pixels')
        moved = bytearray(pixels)
        moved[0] = (moved[0] + 1) % 256
        self.assertNotEqual(regions.pixel_digest(3, moved),
                            regions.pixel_digest(3, regions.decode_image(flat)[3]))

    def test_the_reader_refuses_what_it_cannot_read(self):
        pixels = gradient(16, 8, 3)
        honest = craft(16, 8, 3, pixels)
        wrong_crc = bytearray(honest)
        wrong_crc[-5] ^= 0xFF
        cases = {
            'not a PNG': craft(16, 8, 3, pixels, signature=b'\x89PNG\r\n\x1a\n'[:4] + b'\x00' * 4),
            'truncated': honest[:len(honest) // 2],
            'a broken CRC': bytes(wrong_crc),
            'no IEND': honest[:-12],
            'an unknown filter': craft(16, 8, 3, pixels, kinds=[5] * 8),
            'a palette': craft(16, 8, 3, pixels, colour_type=3),
            'greyscale': craft(16, 8, 3, pixels, colour_type=0),
            'sixteen bits deep': craft(16, 8, 3, pixels, bit_depth=16),
            'interlaced': craft(16, 8, 3, pixels, interlace=1),
            'an unknown critical chunk': craft(16, 8, 3, pixels, extra=[(b'ZZZZ', b'x')]),
            'pixels that cannot be inflated': craft(16, 8, 3, pixels, break_pixels=True),
        }
        for name, blob in cases.items():
            with self.assertRaises(regions.PngError, msg=name):
                regions.decode_image(blob)
        # The control: an unknown *ancillary* chunk is one a reader may skip, and
        # skipping it has to give back the same pixels rather than a refusal.
        skipped = craft(16, 8, 3, pixels, extra=[(b'tEXt', b'key\x00value')])
        self.assertEqual(bytes(regions.decode_image(skipped)[3]), bytes(pixels))

    def test_the_header_can_be_read_without_reading_a_pixel(self):
        pixels = gradient(16, 8, 3)
        self.assertEqual(regions.read_dimensions(craft(16, 8, 3, pixels)), (16, 8, 3))
        self.assertEqual(regions.read_dimensions(
            craft(16, 8, 3, pixels, break_pixels=True)), (16, 8, 3))
        self.assertEqual(regions.read_dimensions(
            craft(16, 8, 3, pixels, extra=[(b'ZZZZ', b'x')])), (16, 8, 3),
            'the header is the first chunk, so what follows it is not read')
        with self.assertRaises(regions.PngError):
            regions.read_dimensions(b'not a picture at all')


class PlanAndRender(unittest.TestCase):
    """Two calls, because "the coordinates" and "the picture" are two claims."""

    def test_an_intact_header_with_broken_pixels_can_be_planned_and_not_rendered(self):
        image = picture(96, 64, 3, break_pixels=True)
        materials = [whole(FIXTURE_TEXT, image)]
        plan = regions.plan_regions(materials, receipt_of(materials))
        self.assertEqual(plan['stats']['boxCount'], 1,
                         'the coordinates come from the header, so they can be listed')
        self.assertEqual(plan['stats']['plannedBoxPixelCount'] > 0, True)
        with self.assertRaises(regions.RegionError) as caught:
            regions.render_region_plan(materials, plan)
        self.assertEqual(caught.exception.code, 'SENSITIVE_REGION_INPUT_INVALID',
                         'the render needs the pixels, and says so by name')

    def test_a_plan_is_bound_to_the_picture_it_was_made_against(self):
        pixels = gradient(96, 64, 3)
        plain = base(craft(96, 64, 3, pixels))
        labelled = base(craft(96, 64, 3, pixels, extra=[(b'tEXt', b'key\x00value')]))
        materials = [whole(FIXTURE_TEXT, plain)]
        plan = regions.plan_regions(materials, receipt_of(materials))
        # The same pixels behind a different file: every coordinate still lines
        # up, and that is precisely why the binding is on the picture's own
        # fingerprint rather than on the boxes agreeing.
        self.assertEqual(regions.decode_image(craft(96, 64, 3, pixels))[3],
                         regions.decode_image(base64.b64decode(labelled))[3])
        moved = [whole(FIXTURE_TEXT, labelled)]
        with self.assertRaises(regions.RegionError) as caught:
            regions.render_region_plan(moved, plan)
        self.assertEqual(caught.exception.code, 'SENSITIVE_REGION_REGION_STALE')
        # The honest pairing still renders, so the refusal is about the picture.
        self.assertIsNotNone(regions.render_region_plan(materials, plan))

    def test_the_plan_reads_only_the_header(self):
        # Measured rather than asserted: a page whose pixels cannot be inflated is
        # planned without complaint, which is only possible if nothing inflated
        # them.
        materials = [whole('原告李四到庭。', picture(96, 64, 3, break_pixels=True))]
        plan = regions.plan_regions(materials, receipt_of(materials))
        self.assertIsNone(plan['refusalCode'])
        self.assertEqual(plan['publishable'], True)

    def test_a_page_with_no_box_comes_back_as_the_callers_own_string(self):
        materials = corpus('r3')
        preview = preview_of(materials)
        for material, given in zip(preview['materials'], materials):
            for page, source in zip(material['pages'], given['pages']):
                self.assertEqual(page['boxes'], [])
                self.assertEqual(page['output']['image'], source['image'],
                                 'the caller\'s own string, not a re-encoding of it')
                self.assertEqual(page['output']['reencoded'], False)
                self.assertEqual(page['output']['outputSha256'], page['imageSha256'])
                self.assertEqual(page['output']['inputPixelSha256'],
                                 page['output']['outputPixelSha256'])
        self.assertEqual(preview['stats']['paintedPageCount'], 0)
        self.assertEqual(preview['stats']['unchangedPageCount'], 2)

    def test_the_box_is_the_block_and_every_occurrence_is_named_by_one(self):
        preview = preview_of(corpus('r4'))
        for material in preview['materials']:
            for page in material['pages']:
                blocks = {block['blockId']: block for block in page['blocks']}
                for box in page['boxes']:
                    self.assertEqual(box['bbox'], blocks[box['blockId']]['bbox'])
                    self.assertEqual(box['fill'], list(regions.OCCLUSION_FILL))
                named = [row for box in page['boxes'] for row in box['rowIds']]
                self.assertEqual(sorted(named),
                                 sorted(occurrence['rowId'] for occurrence in page['occurrences']))
        self.assertEqual(preview['stats']['coveredOccurrenceCount'],
                         preview['stats']['occurrenceCount'])

    def test_a_block_says_where_it_begins_in_the_recognised_text(self):
        # Two pages that say the same thing, so every block's text occurs twice in
        # the material's text and "where does this block begin" has no answer a
        # search could find - `find` names the first copy whichever copy was meant.
        # The block declares it instead, from the same running pass that placed the
        # rows, and an occurrence's material-level offsets become a position inside
        # its own block by subtraction.  That subtraction is what a screen marks,
        # so it is measured here rather than assumed.
        line = '证人张三到庭。'
        materials = [{'documentId': 'm1', 'text': f'{line}\n{line}',
                      'pages': [page(1, 96, 64, picture(96, 64, 3),
                                     [{'blockId': 'p0001-b0001', 'bbox': [8, 8, 88, 40],
                                       'text': line}]),
                                page(2, 96, 64, picture(96, 64, 3),
                                     [{'blockId': 'p0002-b0001', 'bbox': [8, 8, 88, 40],
                                       'text': line}])]}]
        preview = preview_of(materials)
        material = preview['materials'][0]
        # The blocks tile the recognised text with one newline between them, first
        # at zero: the statement `blocks joined by '\n' === text` is the same one,
        # written so that every `textStart` carries weight of its own.
        cursor = 0
        for pg in material['pages']:
            for block in pg['blocks']:
                self.assertEqual(block['textStart'], cursor)
                self.assertEqual(material['text'][block['textStart']:
                                                    block['textStart'] + len(block['text'])],
                                 block['text'])
                cursor += len(block['text']) + 1
        self.assertEqual(cursor - 1, len(material['text']))
        self.assertEqual([block['textStart'] for pg in material['pages'] for block in pg['blocks']],
                         [0, len(line) + 1])
        # The fixture is worth nothing unless a search would have disagreed.
        self.assertEqual(material['text'].find(line), 0)
        self.assertNotEqual(material['text'].find(line), len(line) + 1)
        for pg in material['pages']:
            owners = {block['blockId']: block for block in pg['blocks']}
            for occurrence in pg['occurrences']:
                owner = owners[occurrence['blockId']]
                start = occurrence['ocrStart'] - owner['textStart']
                end = occurrence['ocrEnd'] - owner['textStart']
                self.assertTrue(0 <= start < end <= len(owner['text']), occurrence['rowId'])
                self.assertEqual(owner['text'][start:end], occurrence['text'],
                                 'the value sits inside its own block at the offsets shown')
        # One hit per copy, each in its own page's block - and the second copy is the
        # one a search would have filed under the first.
        self.assertEqual([occurrence['blockId'] for pg in material['pages']
                          for occurrence in pg['occurrences']], ['p0001-b0001', 'p0002-b0001'])

    def test_every_pixel_inside_a_box_becomes_the_fill_and_nothing_outside_moves(self):
        # Read back with this file's reader, so the counts are measured on the
        # bytes rather than believed.
        materials = corpus('r1')
        preview = preview_of(materials)
        for material, given in zip(preview['materials'], materials):
            for page, source in zip(material['pages'], given['pages']):
                before = regions.decode_image(base64.b64decode(source['image']))[3]
                after = regions.decode_image(base64.b64decode(page['output']['image']))
                width, height, channels, pixels = after
                self.assertEqual((width, height), (source['width'], source['height']))
                stride = width * channels
                covered = []
                for box in page['boxes']:
                    for row in range(box['bbox'][1], box['bbox'][3]):
                        covered.extend((row, column) for column in range(box['bbox'][0], box['bbox'][2]))
                fill = bytes(regions.OCCLUSION_FILL[:channels])
                for row, column in covered:
                    start = row * stride + column * channels
                    self.assertEqual(bytes(pixels[start:start + channels]), fill)
                inside = {(row, column) for row, column in covered}
                moved = {(index // stride, (index % stride) // channels)
                         for index in range(0, len(pixels), channels)
                         if bytes(pixels[index:index + channels]) != bytes(before[index:index + channels])}
                self.assertEqual(moved - inside, set(), 'nothing outside the boxes moved')
                self.assertTrue(moved <= inside, 'a pixel that moved outside every box is a leak')
                self.assertNotEqual(moved, set(),
                                    'a box that changed no pixel is the failure this board refuses')
                self.assertEqual(page['output']['changedPixelCount'], len(moved))
                self.assertEqual(page['output']['boxPixelCount'], len(inside))
                self.assertEqual(page['output']['filledPixelCount'], len(inside))

    def test_the_fill_is_opaque_wherever_there_is_an_alpha_channel(self):
        materials = [whole('原告李四，身份证号 110101198503050039。到庭。',
                           picture(96, 64, 4), document_id='a1')]
        preview = preview_of(materials)
        page = preview['materials'][0]['pages'][0]
        self.assertEqual(page['channels'], 4)
        _, _, channels, pixels = regions.decode_image(base64.b64decode(page['output']['image']))
        self.assertEqual(channels, 4)
        box = page['boxes'][0]['bbox']
        start = (box[1] * page['width'] + box[0]) * channels
        self.assertEqual(bytes(pixels[start:start + 4]), bytes(regions.OCCLUSION_FILL))

    def test_a_value_that_spans_two_blocks_has_no_covering_rectangle(self):
        blocks = [{'blockId': 'p0001-b0001', 'bbox': [8, 8, 60, 18], 'text': '身份证号 110101'},
                  {'blockId': 'p0001-b0002', 'bbox': [8, 24, 88, 34], 'text': '198503050039，到庭。'}]
        split = [{'documentId': 'z1', 'text': '\n'.join(b['text'] for b in blocks),
                  'pages': [page(1, 96, 64, FIXTURE_IMAGE, blocks)]}]
        self.assertEqual(refusal(split), 'SENSITIVE_REGION_SPAN_SPLIT')
        # The control: the same text as one block is accepted, so the refusal is
        # about the granularity and not about the value.
        merged = [{'documentId': 'z1', 'text': split[0]['text'],
                   'pages': [page(1, 96, 64, FIXTURE_IMAGE,
                                  [{'blockId': 'p0001-b0001', 'bbox': [8, 8, 88, 34],
                                    'text': split[0]['text']}])]}]
        preview = preview_of(merged)
        self.assertEqual(preview['stats']['boxCount'], 1)
        self.assertEqual(preview['publishable'], True)

    def test_a_block_holding_two_values_gets_one_box_naming_both(self):
        materials = corpus('r2')
        preview = preview_of(materials)
        page = preview['materials'][0]['pages'][0]
        self.assertEqual(len(page['blocks']), 1)
        self.assertEqual(len(page['boxes']), 1)
        self.assertEqual(len(page['occurrences']), 2)
        self.assertEqual(len(page['boxes'][0]['rowIds']), 2)

    def test_a_block_with_no_occurrence_gets_no_box(self):
        preview = preview_of(corpus('r1'))
        page = preview['materials'][0]['pages'][0]
        self.assertEqual(len(page['blocks']), 3)
        self.assertEqual(len(page['boxes']), 2)
        self.assertEqual(page['blocks'][2]['rowIds'], [])
        self.assertEqual([box['blockId'] for box in page['boxes']],
                         [block['blockId'] for block in page['blocks'][:2]])


class UnfinishedCases(unittest.TestCase):
    def test_the_coordinates_are_listed_and_the_picture_refuses(self):
        materials = corpus('w')
        preview = preview_of(materials)
        self.assertEqual(preview['publishable'], False)
        self.assertEqual(preview['refusalCode'], 'SENSITIVE_REGION_AGENT_UNPUBLISHABLE')
        self.assertEqual(preview['blockingRowIds'], ['w3#w3:4'])
        self.assertEqual(preview['stats']['boxCount'], 3,
                         'the coordinates are still handed back')
        self.assertEqual(preview['stats']['plannedBoxPixelCount'] > 0, True)
        for material in preview['materials']:
            for page in material['pages']:
                self.assertIsNone(page['output'])
                self.assertEqual(page['refusalCode'], 'SENSITIVE_REGION_AGENT_UNPUBLISHABLE')
        self.assertEqual(preview['stats']['outputPageCount'], 0)
        self.assertEqual(preview['stats']['refusedPageCount'], preview['stats']['pageCount'])
        # The plan's area and the render's are two different numbers and must not
        # share a name: nothing was painted, and the plan is not nothing.
        self.assertEqual(preview['stats']['boxPixelCount'], 0)

    def test_a_placed_occurrence_always_has_a_proposed_replacement(self):
        for case_id in ('r1', 'r2', 'r4', 'w'):
            preview = preview_of(corpus(case_id))
            for material in preview['materials']:
                for page in material['pages']:
                    for occurrence in page['occurrences']:
                        self.assertEqual(occurrence['placed'], occurrence['token'] is not None)


class Materials(unittest.TestCase):
    """One wrong thing at a time, so each refusal is about that thing."""

    def test_a_wrong_material_is_refused_by_name(self):
        good = [{'documentId': 'm1', 'text': FIXTURE_TEXT,
                 'pages': [page(1, 96, 64, FIXTURE_IMAGE,
                                [{'blockId': 'p0001-b0001', 'bbox': [8, 8, 88, 18], 'text': '原告李四，'},
                                 {'blockId': 'p0001-b0002', 'bbox': [8, 24, 88, 34],
                                  'text': '身份证号 110101198503050039，'},
                                 {'blockId': 'p0001-b0003', 'bbox': [8, 40, 48, 50], 'text': '到庭。'}])]}]
        self.assertEqual(refusal(good), None)

        def altered(change):
            copy = json.loads(json.dumps(good))
            change(copy[0])
            return copy

        def drop_key(material, key):
            material['pages'][0].pop(key)

        def block_id(material, block_id):
            material['pages'][0]['blocks'][0]['blockId'] = block_id

        cases = {
            'a key the page does not carry': lambda m: m['pages'][0].update({'channels': 3}),
            'a missing page key': lambda m: drop_key(m, 'width'),
            'a declared size the picture disagrees with': lambda m: m['pages'][0].update({'width': 80}),
            'a picture that is not a PNG': lambda m: m['pages'][0].update({'image': base(b'not a picture')}),
            'an empty picture': lambda m: m['pages'][0].update({'image': ''}),
            'a base64 that is not base64': lambda m: m['pages'][0].update({'image': '!!!!'}),
            'pages out of order': lambda m: m['pages'][0].update({'page': 2}),
            'no blocks': lambda m: m['pages'][0].update({'blocks': []}),
            'a block with an empty text': lambda m: m['pages'][0]['blocks'][2].update({'text': ''}),
            'a block named after another page': lambda m: block_id(m, 'p0002-b0001'),
            'a block id of the wrong shape': lambda m: block_id(m, 'b1'),
            'a degenerate block': lambda m: m['pages'][0]['blocks'][0].update({'bbox': [8, 8, 8, 18]}),
            'a block outside its page': lambda m: m['pages'][0]['blocks'][1].update({'bbox': [8, 24, 200, 34]}),
            'a text that is not the blocks read in order': lambda m: m.update({'text': '别的。'}),
            'a missing key on the material': lambda m: m.pop('text'),
            'an extra key on the material': lambda m: m.update({'note': 'x'}),
        }
        for name, change in cases.items():
            wrong = altered(change)
            # The material's own shape is checked first, so a material with no text
            # at all is handed to the layer against the honest case's receipt.
            receipt = None if 'text' in wrong[0] else receipt_of(good)
            expected = {'a text that is not the blocks read in order': 'SENSITIVE_REGION_TEXT_MISMATCH',
                        'no blocks': 'SENSITIVE_REGION_TEXT_MISMATCH',
                        'a block with an empty text': 'SENSITIVE_REGION_TEXT_MISMATCH'}.get(name, 'SENSITIVE_REGION_INPUT_INVALID')
            # The text that disagrees with its blocks is refused under the name
            # that says *which* equality failed, so a caller can tell "the
            # material is malformed" from "the coordinates would be wrong".
            self.assertEqual(refusal(wrong, receipt), expected, name)

    def test_the_material_is_judged_against_its_own_picture(self):
        # A block may not be given a rectangle that the picture's own geometry
        # does not contain: the page is 96x64 because its header said so.
        materials = [{'documentId': 'm1', 'text': '原告李四到庭。',
                      'pages': [page(1, 96, 64, picture(64, 96, 3),
                                     [{'blockId': 'p0001-b0001', 'bbox': [8, 8, 56, 18],
                                       'text': '原告李四到庭。'}])]}]
        self.assertEqual(refusal(materials), 'SENSITIVE_REGION_INPUT_INVALID')

    def test_a_text_outside_the_basic_plane_is_refused_rather_than_mis_sliced(self):
        astral = '原告𠮷四到庭。'
        materials = [whole(astral, FIXTURE_IMAGE)]
        self.assertEqual(refusal(materials), 'SENSITIVE_REGION_INPUT_INVALID')


class Vocabulary(unittest.TestCase):
    def test_the_contract_is_the_layers_own_printed_words(self):
        contract = regions.contract()
        self.assertEqual(contract['regionVersion'], regions.REGIONS_VERSION)
        self.assertEqual(contract['schemaVersion'], 1)
        self.assertEqual(contract['fill'], list(regions.OCCLUSION_FILL))
        self.assertEqual(contract['codes'], list(regions.RegionError.CODES))
        self.assertEqual(contract['guardCodes'], list(regions.RegionError.GUARD_CODES))
        self.assertTrue(set(contract['guardCodes']) <= set(contract['codes']))
        self.assertTrue(len(contract['guardCodes']) < len(contract['codes']))
        self.assertEqual(contract['blockIdPattern'], regions._BLOCK_ID.pattern)
        self.assertEqual(len(contract['categoryIds']), 12)

    def test_every_refusal_has_a_name_and_no_guard_is_one_a_case_can_reach(self):
        self.assertEqual(len(set(regions.RegionError.CODES)), len(regions.RegionError.CODES))
        for code in regions.RegionError.CODES:
            self.assertTrue(code.startswith('SENSITIVE_REGION_'), code)
        for case_id in ('r1', 'r2', 'r3', 'r4', 'w'):
            materials = corpus(case_id)
            try:
                regions.build_region_preview(materials, receipt_of(materials))
            except regions.RegionError as error:
                self.assertNotIn(error.code, regions.RegionError.GUARD_CODES,
                                 f'{case_id} is a well-formed case')

    def test_the_digest_names_the_picture_and_the_file_does_not(self):
        materials = [whole(FIXTURE_TEXT, FIXTURE_IMAGE)]
        preview = preview_of(materials)
        page = preview['materials'][0]['pages'][0]
        payload = {'regionVersion': regions.REGIONS_VERSION, 'fill': list(regions.OCCLUSION_FILL),
                   'materials': [{'documentId': 'm1', 'pages': [{
                       'page': 1, 'width': 96, 'height': 64,
                       'imageSha256': hashlib.sha256(base64.b64decode(FIXTURE_IMAGE)).hexdigest(),
                       'boxes': [dict(box) for box in page['boxes']]}]}]}
        expected = hashlib.sha256(json.dumps(payload, sort_keys=True, separators=(',', ':'),
                                             ensure_ascii=False).encode('utf-8')).hexdigest()
        self.assertEqual(preview['regionDigest'], expected)
        self.assertEqual(preview['materials'][0]['pages'][0]['imageSha256'],
                         payload['materials'][0]['pages'][0]['imageSha256'])


if __name__ == '__main__':
    unittest.main()
