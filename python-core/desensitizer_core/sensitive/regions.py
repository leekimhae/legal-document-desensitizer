"""Image-region review (`sensitive-regions-v1`).

T06.2 showed the lawyer *where an occurrence sits in the text* and *what the
Agent would be given*.  A scanned page has neither of those in the form the text
preview assumed.  There is no source text to slice: the sentence the lawyer reads
was produced by OCR, and what will be published is not a string but a **picture**.
So this layer answers the same two questions in the coordinates a picture has:

* *where is it* - the OCR coordinate: which page, which recognised block, which
  rectangle, and what that block's text says;
* *what does the Agent get* - the occlusion: the rectangles painted over the page,
  and the actual bytes of the page after they are painted.

The task's headline is a prohibition - **no redacting the text and leaving the
picture alone** - and a prohibition is worth writing down only if it can be
falsified.  The sentence this module makes measurable is:

    The pixels that changed are exactly the union of the boxes, and the boxes
    are exactly the recognised blocks that hold an occurrence.

Four consequences, each measured on the produced picture rather than asserted
here:

* **inside every box, every pixel is the fill colour.**  The fill is opaque, so
  the value that was under it is not merely covered but gone from this file - a
  semi-transparent brush or a blur leaves it recoverable, which is the difference
  between hiding a value and appearing to;
* **outside the boxes nothing changed, pixel for pixel.**  A layer that redacted
  a whole line, or a whole page, "to be safe" would pass the first check while
  destroying the document the lawyer is reviewing;
* **a page with no box comes back byte-identical.**  The converse, and the reason
  it is stated: a pipeline that re-encodes every page it touches changes pictures
  it was never asked to change, and "this one is unchanged" then becomes a claim
  nobody can verify.  With nothing to paint, this layer returns the caller's own
  bytes, untouched;
* **the picture is what actually changed** - the pixel matrices, not the files.
  Re-encoding alone can change a file's bytes without changing one pixel, so the
  contract's "did this page change" is the digest of the decoded pixels.  File
  digests are recorded beside it as what was written, never as the evidence.

Coordinates are not invented here
---------------------------------
The boxes are not estimated from the text.  A value is redacted by covering the
**OCR block** that holds it, and nothing else: the block's rectangle *is* the
granularity, so an oversized block over-redacts rather than under-redacts, and
this layer never guesses glyph geometry it was not handed.  For that to be true a
value must lie inside **one** block - a value whose recognised text straddles a
block boundary has no single rectangle that provably covers it, so the layer
refuses by name instead of painting a union it has not been shown.

The same discipline makes the geometry honest.  A page declares its width and
height and this layer requires the picture's own header to agree: coordinates
that belong to a differently sized picture are not this picture's coordinates,
and a box at them would cover the wrong pixels while looking well-formed.  The
recognised text is checked the same way - it must be exactly these blocks read in
order, because otherwise the receipt's offsets and these rectangles are two views
of two different documents.

The picture is real, and so is the decode
-----------------------------------------
There is no imaging library in the controlled runtime and there is not going to
be one: this module carries its own PNG reader and writer, because the
alternative is a preview that *describes* an output it never produced.  What the
layer returns as the output preview is the encoded file, so "the preview is what
will be published" is a byte comparison rather than a promise.  The bounds are
stated instead of hidden - 8-bit RGB or RGBA, non-interlaced, at most
`MAX_PIXELS` pixels, every chunk CRC checked, no unknown critical chunk, no
unknown scanline filter.  A file this reader mis-reads would place boxes over the
wrong pixels, which is the one failure a region preview cannot survive.

Planning does not inflate a pixel
---------------------------------
`plan_regions` reads each page's header and fingerprint and stops there, so
listing the coordinates is a different act from producing the output, and the
acceptance keeps the two apart.  The plan's digest covers which images, which
rectangles, which occurrences and what colour, so a plan presented against a
different picture - or against a receipt someone has since decided on - is
refused by name (`REGION_STALE`) rather than painted.

A case that cannot be finished has no output image
--------------------------------------------------
An occurrence with no entity still has a coordinate, so the image layer *could*
cover it: a box needs no token.  This layer does not, and the asymmetry is
deliberate - publishing a picture that is already clean, beside a draft that
still carries the value, is exactly the confusion T06.2 removed from the text
pane, moved somewhere harder to see.  The coordinates and the boxes are still
shown (the lawyer loses the output, not the map) and the rows that block it are
named.

Nothing here reads a file, a clock or a log, and nothing here decides anything:
what a box means to a decision is T06.3; which boxes one bulk action affects is
T06.4.
"""
import sys
sys.dont_write_bytecode = True

import base64
import hashlib
import json
import re
import zlib
from collections import Counter

from . import categories
from . import review
from .manual import SCOPE_UNMARKED
from .scan import MAX_TEXT_CHARS
from .unicode_text import is_scalar_text
from ..ocr_quality import MAX_BLOCKS_PER_PAGE, MAX_PAGES
# Borrowed, not restated: a material whose document id the resolution layer would
# refuse could describe a case the engine has never seen.
from .resolution import (_DOCUMENT_ID, MAX_DOCUMENTS, RESOLUTION_VERSION,  # noqa: F401
                         ResolutionError, redacted_case)

REGIONS_VERSION = 'sensitive-regions-v1'

# The occlusion colour.  Opaque black is what "removed" looks like on paper, and
# the opacity is the part that matters: an alpha below 255 leaves the value
# recoverable from the file this layer produces.
OCCLUSION_FILL = (0, 0, 0, 255)

# Inline previews keep the smaller decoded-pixel budget. A staged
# worker verifies and paints one OCR file at a time at its original resolution.
MAX_SIDE = 2400
MAX_PIXELS = 1_000_000
MAX_STAGED_PAGE_PIXELS = MAX_SIDE * MAX_SIDE
MAX_CASE_PAGES = 4096
MAX_IMAGE_BYTES = 32 * 1024 * 1024
MAX_OUTPUT_BYTES = MAX_IMAGE_BYTES
MAX_TEXT = MAX_TEXT_CHARS

_BLOCK_ID = re.compile(r'p\d{4}-b\d{4}\Z')
_PNG_SIGNATURE = b'\x89PNG\r\n\x1a\n'
_CHANNELS = {2: 3, 6: 4}
_COLOUR_TYPE = {3: 2, 4: 6}
_HEX = re.compile(r'[0-9a-f]{64}\Z')
_SOURCE_UUID = re.compile(r'[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\Z')
_CASE_DOCUMENT_KEYS = frozenset(('documentId', 'text', 'sourceKind', 'sourceSha256',
                                 'routeJobId', 'jobId'))


class RegionError(Exception):
    """A region review that cannot be produced.  Every code is a named refusal."""

    CODES = ('SENSITIVE_REGION_INPUT_INVALID',
              'SENSITIVE_REGION_DOCUMENT_UNKNOWN',
              'SENSITIVE_REGION_TEXT_MISMATCH',
              'SENSITIVE_REGION_SPAN_SPLIT',
              'SENSITIVE_REGION_KEEP_MASK_CONFLICT',
              'SENSITIVE_REGION_REGION_STALE',
             'SENSITIVE_REGION_AGENT_UNPUBLISHABLE',
             'SENSITIVE_REGION_IMAGE_UNCHANGED',
             'SENSITIVE_REGION_PIXELS_OUTSIDE_CHANGED')

    # Two of those are guards on this layer's own work rather than answers to an
    # input.  `IMAGE_UNCHANGED` says "you were given boxes and produced a picture
    # with the same pixels - one of those two is a lie"; `PIXELS_OUTSIDE_CHANGED`
    # says the same about the rest of the page.  A well-formed case cannot reach
    # either, so they are declared here rather than faked into reachability by a
    # contrived fixture, and the acceptance has to demonstrate each with a
    # mutation (the painter replaced by a pass-through, the painter filling a
    # whole scanline).  `every-input-refusal-is-producible` is stated over the
    # complement of this tuple, and `no-well-formed-case-raises-a-guard` checks
    # that a guard never fires on a case the corpus considers legitimate.
    GUARD_CODES = ('SENSITIVE_REGION_IMAGE_UNCHANGED',
                   'SENSITIVE_REGION_PIXELS_OUTSIDE_CHANGED')

    def __init__(self, code='SENSITIVE_REGION_INPUT_INVALID'):
        self.code = code if code in self.CODES else 'SENSITIVE_REGION_INPUT_INVALID'


class PngError(Exception):
    """A picture this reader will not pretend to understand."""


# ---------------------------------------------------------------------------
# The smallest honest PNG codec: 8-bit RGB/RGBA, non-interlaced, filters 0-4.
# ---------------------------------------------------------------------------
def _chunks(blob):
    """Yield `(kind, payload)` for every chunk, refusing a bad frame or CRC."""
    if not isinstance(blob, (bytes, bytearray)) or not blob.startswith(_PNG_SIGNATURE):
        raise PngError('signature')
    offset = len(_PNG_SIGNATURE)
    while offset < len(blob):
        if offset + 12 > len(blob):
            raise PngError('truncated chunk header')
        length = int.from_bytes(blob[offset:offset + 4], 'big')
        kind = bytes(blob[offset + 4:offset + 8])
        start, end = offset + 8, offset + 8 + length
        if end + 4 > len(blob):
            raise PngError('truncated chunk body')
        payload = bytes(blob[start:end])
        if zlib.crc32(kind + payload) & 0xffffffff != int.from_bytes(blob[end:end + 4], 'big'):
            raise PngError('chunk CRC')
        # The case of the first letter is PNG's own rule for "may a reader skip
        # this chunk".  An unknown *critical* chunk is a picture whose meaning this
        # reader cannot know, even though its pixels would decode.
        if kind not in (b'IHDR', b'IDAT', b'IEND') and kind[:1].isupper():
            raise PngError('unknown critical chunk')
        yield kind, payload
        offset = end + 4
        if kind == b'IEND':
            return
    raise PngError('no IEND')


def _header(payload):
    if len(payload) != 13:
        raise PngError('IHDR length')
    width = int.from_bytes(payload[0:4], 'big')
    height = int.from_bytes(payload[4:8], 'big')
    depth, colour, compression, filters, interlace = payload[8:13]
    if depth != 8 or colour not in _CHANNELS or compression or filters or interlace:
        raise PngError('unsupported colour type or layout')
    if not 1 <= width <= MAX_SIDE or not 1 <= height <= MAX_SIDE:
        raise PngError('side out of range')
    return width, height, _CHANNELS[colour]


def read_dimensions(blob):
    """Width, height and channels - without inflating a single pixel."""
    for kind, payload in _chunks(blob):
        if kind == b'IHDR':
            return _header(payload)
    raise PngError('no IHDR')


def decode_image(blob, *, max_pixels=MAX_PIXELS):
    """`(width, height, channels, pixels)`, or a refusal.

    Every scanline's filter is undone against the line above, so a file this
    reader mis-reads puts the boxes over the wrong pixels.  An unknown filter, a
    wrong inflated length or a broken CRC are refusals, never best guesses.
    """
    header, idat, ended = None, bytearray(), False
    for kind, payload in _chunks(blob):
        if kind == b'IHDR':
            if header is not None:
                raise PngError('two IHDR')
            header = _header(payload)
        elif kind == b'IDAT':
            if header is None:
                raise PngError('IDAT before IHDR')
            idat += payload
        elif kind == b'IEND':
            ended = True
    if header is None or not idat or not ended:
        raise PngError('missing chunk')
    width, height, channels = header
    if width * height > max_pixels:
        raise PngError('too many pixels')
    stride = width * channels
    expected = height * (stride + 1)
    try:
        inflater = zlib.decompressobj()
        raw = inflater.decompress(idat, expected + 1)
    except zlib.error:
        raise PngError('inflate') from None
    if len(raw) != expected or not inflater.eof or inflater.unused_data:
        raise PngError('inflated length')
    pixels = bytearray(height * stride)
    prior = bytes(stride)
    zeros = bytes(stride)
    mask7f = int.from_bytes(b'\x7f' * stride, 'little')
    mask80 = int.from_bytes(b'\x80' * stride, 'little')
    position = 0
    for row in range(height):
        method = raw[position]
        position += 1
        line = raw[position:position + stride]
        position += stride
        if method == 0:
            out = line
        elif method == 2:
            if line == zeros:
                out = prior
            else:
                ia = int.from_bytes(line, 'little')
                ib = int.from_bytes(prior, 'little')
                out = (((ia & mask7f) + (ib & mask7f)) ^ ((ia ^ ib) & mask80)).to_bytes(stride, 'little')
        elif method == 1:
            out = bytearray(line)
            for index in range(channels, stride):
                out[index] = (out[index] + out[index - channels]) & 0xFF
        elif method == 3:
            out = bytearray(stride)
            for index in range(channels):
                out[index] = (line[index] + (prior[index] >> 1)) & 0xFF
            for index in range(channels, stride):
                out[index] = (line[index] + ((out[index - channels] + prior[index]) >> 1)) & 0xFF
        elif method == 4:
            out = bytearray(stride)
            for index in range(channels):
                out[index] = (line[index] + prior[index]) & 0xFF
            for index in range(channels, stride):
                left = out[index - channels]
                up = prior[index]
                corner = prior[index - channels]
                estimate = left + up - corner
                da = estimate - left if estimate >= left else left - estimate
                db = estimate - up if estimate >= up else up - estimate
                dc = estimate - corner if estimate >= corner else corner - estimate
                predict = left if da <= db and da <= dc else (up if db <= dc else corner)
                out[index] = (line[index] + predict) & 0xFF
        else:
            raise PngError('unknown filter')
        pixels[row * stride:(row + 1) * stride] = out
        prior = out
    return width, height, channels, pixels


def encode_image(width, height, channels, pixels):
    """A PNG whose every scanline uses filter 0.

    Filter 0 keeps the writer small and its output verifiable; winning a size
    contest is not its job.  It is also why the *file* bytes of an output page are
    not part of any cross-language contract: two zlib implementations compress the
    same pixels differently, so what two languages must agree on is the pixels and
    the boxes, never the compressed stream.
    """
    stride = width * channels
    if channels not in _COLOUR_TYPE or len(pixels) != height * stride:
        raise PngError('pixel count')
    raw = bytearray(height * (stride + 1))
    for row in range(height):
        base = row * (stride + 1)
        raw[base + 1:base + 1 + stride] = pixels[row * stride:(row + 1) * stride]
    body = zlib.compress(bytes(raw), 6)

    def chunk(kind, payload):
        return (len(payload).to_bytes(4, 'big') + kind + payload
                + (zlib.crc32(kind + payload) & 0xffffffff).to_bytes(4, 'big'))

    image_header = (width.to_bytes(4, 'big') + height.to_bytes(4, 'big')
                    + bytes((8, _COLOUR_TYPE[channels], 0, 0, 0)))
    return (_PNG_SIGNATURE + chunk(b'IHDR', image_header)
            + chunk(b'IDAT', body) + chunk(b'IEND', b''))


def pixel_digest(channels, pixels):
    """The digest of a decoded pixel matrix, which is what "changed" means here.

    Not the digest of the file: re-encoding a page changes its bytes without
    changing a pixel, so a contract written on file digests would report a change
    the lawyer cannot see and miss none of the ones they can.
    """
    return hashlib.sha256(bytes((channels,)) + bytes(pixels)).hexdigest()


# ---------------------------------------------------------------------------
# Materials and coordinates
# ---------------------------------------------------------------------------
def _image(value):
    """`(bytes, sha256, (width, height, channels))` from the *header* alone.

    Deliberately not a decode: planning a box needs the page's geometry and the
    file's fingerprint, so a page whose header is intact but whose pixels cannot
    be read can still have its coordinates listed - and the render, which does need
    the pixels, refuses it.  Keeping the two apart is what makes "the coordinates
    can be shown" a different statement from "an output can be produced", and the
    acceptance measures the difference on exactly such a file.
    """
    if type(value) is not str or not value or len(value) > MAX_IMAGE_BYTES * 2:
        raise RegionError()
    try:
        blob = base64.b64decode(value, validate=True)
    except (ValueError, TypeError):
        raise RegionError() from None
    if not blob or len(blob) > MAX_IMAGE_BYTES:
        raise RegionError()
    try:
        return blob, hashlib.sha256(blob).hexdigest(), read_dimensions(blob)
    except PngError:
        raise RegionError() from None


def _blocks(raw, width, height, number):
    """The page's recognised blocks, checked in the OCR contract's own terms."""
    if type(raw) not in (list, tuple) or len(raw) > MAX_BLOCKS_PER_PAGE:
        raise RegionError()
    blocks = []
    seen = set()
    for entry in raw:
        if type(entry) is not dict or frozenset(entry) != frozenset(('blockId', 'bbox', 'text')):
            raise RegionError()
        block_id, bbox, text = entry['blockId'], entry['bbox'], entry['text']
        if (type(block_id) is not str or not _BLOCK_ID.match(block_id)
                or not block_id.startswith('p%04d-' % number)
                or block_id in seen or not is_scalar_text(text)):
            raise RegionError()
        if type(bbox) not in (list, tuple) or len(bbox) != 4 or not all(type(v) is int for v in bbox):
            raise RegionError()
        x0, y0, x1, y1 = bbox
        # A rectangle outside its own page describes a different picture, and a
        # degenerate one would make "every pixel inside is the fill" a true
        # statement about the empty set.
        if not 0 <= x0 < x1 <= width or not 0 <= y0 < y1 <= height:
            raise RegionError()
        seen.add(block_id)
        blocks.append({'blockId': block_id, 'bbox': (x0, y0, x1, y1), 'text': text})
    return blocks


def _materials(raw, *, verified_images=False, allow_empty=False):
    """Validated materials, rebuilt so the caller's objects are never retained.

    The declared page size must equal the picture's own header, and the material's
    text must be exactly its blocks read in order: the coordinates the lawyer reads
    and the pixels they will be covered with have to be the same page, and these
    two equalities are the only way to check it.
    """
    if type(raw) not in (list, tuple) or (not raw and not allow_empty) or len(raw) > MAX_DOCUMENTS:
        raise RegionError()
    max_pixels = MAX_STAGED_PAGE_PIXELS if verified_images else MAX_PIXELS
    prepared, seen = [], set()
    for entry in raw:
        if type(entry) is not dict or frozenset(entry) != frozenset(('documentId', 'text', 'pages')):
            raise RegionError()
        document_id, text, pages = entry['documentId'], entry['text'], entry['pages']
        if (type(document_id) is not str or not _DOCUMENT_ID.match(document_id)
                or document_id in seen or not is_scalar_text(text)
                or len(text) > MAX_TEXT):
            raise RegionError()
        # OCR keeps its existing BMP-only image-block coordinate contract.
        # This narrower projection must not constrain the complete cohort of
        # verified ordinary text, whose offsets use Unicode code points.
        if len(text.encode('utf-16-le')) != 2 * len(text):
            raise RegionError()
        if type(pages) not in (list, tuple) or not pages or len(pages) > MAX_PAGES:
            raise RegionError()
        seen.add(document_id)
        out_pages = []
        for index, page in enumerate(pages):
            expected = (('page', 'width', 'height', 'imageSha256', 'channels', 'blocks')
                        if verified_images else ('page', 'width', 'height', 'image', 'blocks'))
            if type(page) is not dict or frozenset(page) != frozenset(expected):
                raise RegionError()
            number, width, height = page['page'], page['width'], page['height']
            if (type(number) is not int or number != index + 1
                    or type(width) is not int or type(height) is not int
                    or not 1 <= width <= MAX_SIDE or not 1 <= height <= MAX_SIDE
                    or width * height > max_pixels):
                raise RegionError()
            if verified_images:
                digest, channels = page['imageSha256'], page['channels']
                if type(digest) is not str or not _HEX.fullmatch(digest) or type(channels) is not int or channels not in (3, 4):
                    raise RegionError()
                blob = None
                image_base64 = None
            else:
                blob, digest, (image_width, image_height, channels) = _image(page['image'])
                if (image_width, image_height) != (width, height):
                    raise RegionError()
                image_base64 = page['image']
            out_pages.append({'page': number, 'width': width, 'height': height,
                              'channels': channels, 'image': blob,
                              # The caller's own base64 is kept beside the bytes: a
                              # page with nothing to paint is handed back exactly as
                              # it arrived, and "exactly" has to be the string the
                              # caller wrote, not a re-encoding of the same pixels.
                              'imageBase64': image_base64, 'imageSha256': digest,
                              'blocks': _blocks(page['blocks'], width, height, number)})
        joined = '\n'.join(block['text'] for page in out_pages for block in page['blocks'])
        if joined != text:
            raise RegionError('SENSITIVE_REGION_TEXT_MISMATCH')
        prepared.append({'documentId': document_id, 'text': text, 'pages': out_pages})
    return prepared


def _listing(receipt):
    if type(receipt) is not dict:
        raise RegionError()
    try:
        return review.findings_list(receipt)
    except review.ReviewError:
        raise RegionError() from None


def _case_sources(prepared, listing, documents):
    """Bind the complete text cohort before projecting its declared OCR subset.

    None preserves direct legacy all-OCR calls. File-backed workers always supply
    the sealed full cohort; an absent page can never classify a source as text.
    """
    if documents is None:
        return None
    if (type(documents) is not list or not 1 <= len(documents) <= MAX_DOCUMENTS
            or len(documents) != len(listing['documents'])):
        raise RegionError('SENSITIVE_REGION_REGION_STALE')
    texts, ocr = {}, []
    for document, bound in zip(documents, listing['documents']):
        if type(document) is not dict or frozenset(document) != _CASE_DOCUMENT_KEYS:
            raise RegionError()
        document_id, text = document['documentId'], document['text']
        if (type(document_id) is not str or not _DOCUMENT_ID.fullmatch(document_id)
                or document_id in texts or type(text) is not str or len(text) > MAX_TEXT
                or document['sourceKind'] not in ('ocr', 'verified-text')
                or type(document['sourceSha256']) is not str
                or not _HEX.fullmatch(document['sourceSha256'])
                or ((document['routeJobId'] is None) != (document['jobId'] is None))
                or (document['sourceKind'] == 'ocr' and document['jobId'] is None)
                or any(value is not None and (type(value) is not str or not _SOURCE_UUID.fullmatch(value))
                       for value in (document['routeJobId'], document['jobId']))):
            raise RegionError()
        try:
            encoded = text.encode('utf-8')
        except UnicodeError:
            raise RegionError() from None
        if ((document['sourceKind'] == 'ocr'
             and len(text.encode('utf-16-le')) != 2 * len(text))
                or document_id != bound['documentId']
                or len(text) != bound['textLength']
                or hashlib.sha256(encoded).hexdigest() != bound['textSha256']):
            raise RegionError('SENSITIVE_REGION_REGION_STALE')
        texts[document_id] = text
        if document['sourceKind'] == 'ocr':
            ocr.append(document_id)
    if (ocr != [material['documentId'] for material in prepared]
            or any(material['text'] != texts[material['documentId']] for material in prepared)):
        raise RegionError('SENSITIVE_REGION_REGION_STALE')
    _check_case_spans(listing['rows'], texts)
    return texts


def _check_case_spans(spans, texts):
    for span in spans:
        text = texts.get(span.get('documentId'))
        start, end = span.get('start'), span.get('end')
        if (text is None or type(start) is not int or type(end) is not int
                or not 0 <= start < end <= len(text) or text[start:end] != span.get('text')):
            raise RegionError('SENSITIVE_REGION_REGION_STALE')


def _spans_of(pages, text):
    """Each block as `(page, block, start, end)` in the recognised text.

    One running pass, for the same reason T06.2 used one: searching for a block's
    text would find the *first* block that happens to say the same thing, and a
    box over the wrong copy of a repeated line is worse than no box at all.
    """
    spans, cursor = [], 0
    for page in pages:
        for block in page['blocks']:
            length = len(block['text'])
            spans.append((page, block, cursor, cursor + length))
            cursor += length + 1          # the '\n' the join inserted
    if max(0, cursor - 1) != len(text):
        raise RegionError('SENSITIVE_REGION_TEXT_MISMATCH')
    return spans


def _place(spans, rows, text, *, wrapped_rules=()):
    """Bind spans to their source blocks. A manual word can wrap across OCR lines."""
    placed, cursor, index = [], 0, 0
    for row in rows:
        start, end = row['start'], row['end']
        if not 0 <= start < end <= len(text) or start < cursor:
            raise RegionError()
        while index < len(spans) and spans[index][3] <= start:
            index += 1
        if index >= len(spans):
            raise RegionError('SENSITIVE_REGION_SPAN_SPLIT')
        page, block, block_start, block_end = spans[index]
        # `start >= block_start` matters as much as the upper bound: a span that
        # begins in the newline between two blocks is inside neither of them.
        if start < block_start or (end > block_end and row['rowId'] not in wrapped_rules):
            raise RegionError('SENSITIVE_REGION_SPAN_SPLIT')
        if text[start:end] != row['text']:
            raise RegionError('SENSITIVE_REGION_TEXT_MISMATCH')
        while True:
            if block_start < end and start < block_end and block_start < block_end:
                placed.append({'row': row, 'start': max(start, block_start), 'end': min(end, block_end),
                               'page': page, 'block': block})
            if end <= block_end:
                break
            index += 1
            if index >= len(spans) or spans[index][2] >= end:
                raise RegionError('SENSITIVE_REGION_SPAN_SPLIT')
            page, block, block_start, block_end = spans[index]
        cursor = end
    return placed


def _boxes_of(placed):
    """One box per block that holds an occurrence, in block order.

    Grouped by block, not by occurrence: two values inside one recognised block
    are covered by one rectangle, and painting the same rectangle twice is not a
    second redaction.  `rowIds` is what keeps the grouping honest - every
    occurrence is named by exactly one box and every box names the occurrences it
    covers, so the two sets are measured against each other rather than assumed to
    line up.
    """
    order, boxes = [], {}
    for entry in placed:
        block_id = entry['block']['blockId']
        if block_id not in boxes:
            boxes[block_id] = {'blockId': block_id, 'page': entry['page']['page'],
                               'bbox': list(entry['block']['bbox']),
                               'fill': list(OCCLUSION_FILL), 'rowIds': []}
            order.append(block_id)
        boxes[block_id]['rowIds'].append(entry['row']['rowId'])
    return [boxes[block_id] for block_id in order]


def _digest(fill, materials):
    """What the lawyer was shown: which images, which rectangles, which rows.

    Not just the row ids - a box moved to another place, or planned against
    another page, leaves the row list identical and the redaction wrong.
    """
    payload = {'regionVersion': REGIONS_VERSION, 'fill': list(fill),
               'materials': [{'documentId': material['documentId'],
                              'pages': [{'page': page['page'], 'width': page['width'],
                                         'height': page['height'],
                                         'imageSha256': page['imageSha256'],
                                         'boxes': [dict(box) for box in page.get('boxes', ())]}
                                        for page in material['pages']]}
                             for material in materials]}
    return hashlib.sha256(json.dumps(payload, sort_keys=True, separators=(',', ':'),
                                     ensure_ascii=False).encode('utf-8')).hexdigest()


def plan_regions(materials, receipt, *, verified_images=False, case_documents=None):
    """Where the boxes go, and what the lawyer is being shown."""
    prepared = _materials(materials, verified_images=verified_images,
                          allow_empty=verified_images and case_documents is not None)
    listing = _listing(receipt)
    case_texts = _case_sources(prepared, listing, case_documents)
    by_document = {material['documentId'] for material in prepared}
    rows_by_document, blocking = {}, []
    for row in listing['rows']:
        if row['documentId'] not in by_document and case_texts is None:
            raise RegionError('SENSITIVE_REGION_DOCUMENT_UNKNOWN')
        rows_by_document.setdefault(row['documentId'], []).append(row)
        if row['entityId'] is None:
            blocking.append(row['rowId'])
    publishable = not blocking
    if publishable != (receipt.get('resolved') is True):
        raise RegionError()

    out_materials, occurrence_total, placed_total = [], 0, 0
    for material in prepared:
        spans = _spans_of(material['pages'], material['text'])
        placed = _place(spans, rows_by_document.get(material['documentId'], []), material['text'])
        # Where each block begins in the recognised text.  The offsets the plan
        # hands back for an occurrence (`ocrStart`/`ocrEnd`) index the *material's*
        # text, and a reader who wants to highlight that value inside the block it
        # was read from needs the block's own start - re-deriving it by searching
        # for the block's text would find the first block that happens to say the
        # same thing, and a highlight over the wrong copy of a repeated line is
        # worse than no highlight at all.  So it is stated here, from the same
        # single pass that placed the rows, and the contract re-checks it as a
        # property of the document rather than trusting it.
        text_start = {block['blockId']: start for _, block, start, _ in spans}
        occurrences = {}
        for entry in placed:
            row, page, block = entry['row'], entry['page'], entry['block']
            occurrences.setdefault(page['page'], []).append({'rowId': row['rowId'], 'mentionId': row['mentionId'],
                                'categoryId': row['categoryId'], 'risk': row['risk'],
                                'text': row['text'], 'token': row['suggestedToken'],
                                'page': page['page'], 'blockId': block['blockId'],
                                'ocrStart': entry['start'], 'ocrEnd': entry['end'],
                                'bbox': list(block['bbox']),
                                'placed': row['entityId'] is not None})
        by_page = {}
        for box in _boxes_of(placed):
            by_page.setdefault(box['page'], []).append(box)
        by_block = {}
        for occurrence in (item for page_items in occurrences.values() for item in page_items):
            by_block.setdefault(occurrence['blockId'], []).append(occurrence['rowId'])
            occurrence_total += 1
            placed_total += occurrence['placed']
        out_pages = []
        for page in material['pages']:
            out_pages.append({
                'page': page['page'], 'width': page['width'], 'height': page['height'],
                'channels': page['channels'], 'imageSha256': page['imageSha256'],
                'blocks': [{'blockId': block['blockId'], 'bbox': list(block['bbox']),
                            'text': block['text'], 'textStart': text_start[block['blockId']],
                            'rowIds': by_block.get(block['blockId'], [])}
                           for block in page['blocks']],
                'occurrences': occurrences.get(page['page'], []),
                'boxes': by_page.get(page['page'], []),
            })
        out_materials.append({'documentId': material['documentId'], 'text': material['text'],
                              'pages': out_pages})

    all_boxes = [box for material in out_materials for page in material['pages']
                 for box in page['boxes']]
    return {
        'regionVersion': REGIONS_VERSION,
        'resolutionVersion': RESOLUTION_VERSION,
        'reviewVersion': review.REVIEW_VERSION,
        'fill': list(OCCLUSION_FILL),
        'publishable': publishable,
        'refusalCode': None if publishable else 'SENSITIVE_REGION_AGENT_UNPUBLISHABLE',
        'blockingRowIds': list(blocking),
        'materials': out_materials,
        'regionDigest': _digest(OCCLUSION_FILL, out_materials),
        'stats': {
            'materialCount': len(out_materials),
            'pageCount': sum(len(material['pages']) for material in out_materials),
            'blockCount': sum(len(page['blocks']) for material in out_materials
                              for page in material['pages']),
            'occurrenceCount': occurrence_total,
            'placedOccurrenceCount': placed_total,
            'blockingCount': len(blocking),
            'boxCount': len(all_boxes),
            'coveredOccurrenceCount': sum(len(box['rowIds']) for box in all_boxes),
            # The area the plan *would* cover.  The area actually painted is the
            # render's `boxPixelCount`, and the two must not share a name: for a
            # case that cannot be published this one is the plan's and that one is
            # zero, and a single word for both would make "nothing was painted"
            # indistinguishable from "nothing was planned".
            'plannedBoxPixelCount': sum((right - left) * (bottom - top)
                                        for material in out_materials for page in material['pages']
                                        for left, top, right, bottom in _union_rectangles(page['boxes'])),
        },
    }


def _union_rectangles(boxes):
    """Disjoint horizontal bands covering exactly the boxes, including overlaps."""
    edges = {}
    for box in boxes:
        left, top, right, bottom = box['bbox']
        edges.setdefault(top, []).append((left, right, 1))
        edges.setdefault(bottom, []).append((left, right, -1))
    active = Counter()
    previous = 0
    for y in sorted(edges):
        end = -1
        for left, right in sorted(active):
            if left > end:
                if end >= 0:
                    yield start, previous, end, y
                start, end = left, right
            else:
                end = max(end, right)
        if end >= 0:
            yield start, previous, end, y
        for left, right, change in edges[y]:
            interval = (left, right)
            active[interval] += change
            if active[interval] == 0:
                del active[interval]
        previous = y


def _intersects(bbox, other):
    left, top, right, bottom = bbox
    x, y, x2, y2 = other
    return left < x2 and x < right and top < y2 and y < bottom


def _fill_bytes(channels):
    return bytes(OCCLUSION_FILL) if channels == 4 else bytes(OCCLUSION_FILL[:3])


def _decode_or_refuse(blob, max_pixels):
    """The pixels, or this layer's own refusal - never the reader's own exception.

    `PngError` is the codec's private vocabulary.  Letting it escape would make a
    corrupt picture an internal error rather than a named refusal, and a caller
    that switches on refusal codes would see a crash where it should see
    `INPUT_INVALID`.
    """
    try:
        return decode_image(blob, max_pixels=max_pixels)
    except PngError:
        raise RegionError() from None


def _paint(page, boxes, *, max_pixels=MAX_PIXELS):
    """Cover the boxes on one page, then report what actually happened to it.

    The four pixel counts are the evidence, not decoration: a preview that says
    "the picture is redacted" without the number of pixels it changed is exactly
    the claim this task exists to test.
    """
    blob = page['image']
    width, height, channels, pixels = _decode_or_refuse(blob, max_pixels)
    if not boxes:
        if 'blocks' in page and not any(block['text'].strip() for block in page['blocks']):
            # A recognition miss can also yield no text. Pass through only a
            # raster whose pixels prove it is blank.
            if (pixels != pixels[:channels] * (width * height)
                    or not blob.endswith(b'\x00\x00\x00\x00IEND\xaeB`\x82')
                    or any(kind not in (b'IHDR', b'IDAT', b'IEND') for kind, _ in _chunks(blob))):
                raise RegionError('SENSITIVE_REGION_TEXT_MISMATCH')
        # Nothing to paint: hand back the caller's own bytes.  Re-encoding would
        # "change" a page this layer was never asked to touch, and the pixel digest
        # is still computed, so that "no box, no change" is measured on the same
        # scale as its converse instead of being a null.
        flat = pixel_digest(channels, pixels)
        return {'outputSha256': page['imageSha256'], 'bytes': len(blob),
                'image': page['imageBase64'],
                'boxCount': 0, 'boxPixelCount': 0, 'changedPixelCount': 0,
                'filledPixelCount': 0, 'outsideChangedPixelCount': 0,
                'inputPixelSha256': flat, 'outputPixelSha256': flat, 'reencoded': False}
    if (width, height) != (page['width'], page['height']):
        raise RegionError()
    original = bytes(pixels)
    stride = width * channels
    fill = _fill_bytes(channels)
    spans = list(_union_rectangles(boxes))
    for x0, y0, x1, y1 in spans:
        row_fill = fill * (x1 - x0)
        for row in range(y0, y1):
            base = row * stride + x0 * channels
            pixels[base:base + (x1 - x0) * channels] = row_fill
    inside = changed = filled = 0
    for x0, y0, x1, y1 in spans:
        inside += (x1 - x0) * (y1 - y0)
        row_fill = fill * (x1 - x0)
        for row in range(y0, y1):
            base = row * stride + x0 * channels
            end = base + (x1 - x0) * channels
            if pixels[base:end] == row_fill:
                filled += x1 - x0
            if pixels[base:end] != original[base:end]:
                changed += _count_changed(original[base:end], pixels[base:end], channels)
    outside = _outside_changed(original, pixels, spans, width, height, channels)
    # The guards.  `changed == 0` with boxes present is the headline failure: the
    # text layer says these values are gone and the picture says nothing happened.
    if not changed:
        raise RegionError('SENSITIVE_REGION_IMAGE_UNCHANGED')
    if outside:
        raise RegionError('SENSITIVE_REGION_PIXELS_OUTSIDE_CHANGED')
    body = encode_image(width, height, channels, pixels)
    return {'outputSha256': hashlib.sha256(body).hexdigest(), 'bytes': len(body),
            'image': base64.b64encode(body).decode('ascii'),
            'boxCount': len(boxes), 'boxPixelCount': inside, 'changedPixelCount': changed,
            'filledPixelCount': filled, 'outsideChangedPixelCount': outside,
            'inputPixelSha256': pixel_digest(channels, original),
            'outputPixelSha256': pixel_digest(channels, pixels), 'reencoded': True}


def _count_changed(before, after, channels):
    return sum(1 for index in range(0, len(before), channels)
               if before[index:index + channels] != after[index:index + channels])


def _outside_changed(original, painted, spans, width, height, channels):
    """Pixels that differ *outside* every box, walked row by row.

    Measured on the complement of the boxes rather than by subtracting the box
    areas from a whole-image difference - those two are equal only if every
    differing pixel happens to be inside a box, which is the thing being checked.
    """
    covered = {}
    for x0, y0, x1, y1 in spans:
        for row in range(y0, y1):
            covered.setdefault(row, []).append((x0, x1))
    stride, changed = width * channels, 0
    for row in range(height):
        cursor = 0
        for start, end in sorted(covered.get(row, ())) + [(width, width)]:
            if start > cursor:
                base = row * stride + cursor * channels
                stop = row * stride + start * channels
                if painted[base:stop] != original[base:stop]:
                    changed += _count_changed(original[base:stop], painted[base:stop], channels)
            cursor = max(cursor, end)
    return changed


FINAL_REGIONS_VERSION = 'sensitive-final-regions-v1'


def _sha_json(value):
    try:
        encoded = json.dumps(value, sort_keys=True, separators=(',', ':'),
                             ensure_ascii=False, allow_nan=False).encode('utf-8')
    except (TypeError, ValueError, UnicodeError):
        raise RegionError('SENSITIVE_REGION_REGION_STALE') from None
    return hashlib.sha256(encoded).hexdigest()


def plan_final_regions(materials, receipt, decision, manual_draft, *, verified_images=False,
                       case_documents=None):
    """Project standing lawyer choices onto sealed OCR blocks, without painting.

    This is deliberately separate from ``plan_regions``: that older plan shows
    recognition suggestions, while a final mask must respect keep decisions and
    in-force manual rules. No caller-supplied rectangle is accepted.
    """
    prepared = _materials(materials, verified_images=verified_images,
                          allow_empty=verified_images and case_documents is not None)
    listing = _listing(receipt)
    case_texts = _case_sources(prepared, listing, case_documents)
    bound_documents = {item['documentId']: item for item in listing['documents']}
    if case_texts is None and (len(bound_documents) != len(prepared) or any(
        item['documentId'] not in bound_documents
        or len(item['text']) != bound_documents[item['documentId']]['textLength']
        or hashlib.sha256(item['text'].encode('utf-8')).hexdigest()
        != bound_documents[item['documentId']]['textSha256'] for item in prepared
    )):
        raise RegionError('SENSITIVE_REGION_REGION_STALE')
    if type(decision) is not dict or type(decision.get('entries')) is not list:
        raise RegionError()
    if type(manual_draft) is not dict or type(manual_draft.get('rules')) is not list \
            or type(manual_draft.get('hits')) is not list:
        raise RegionError()
    rows = {row['rowId']: row for row in listing['rows']}
    entries = decision['entries']
    if (decision.get('resolutionVersion') != listing['resolutionVersion']
            or manual_draft.get('resolutionVersion') != listing['resolutionVersion']
            or manual_draft.get('reviewVersion') != listing['reviewVersion']
            or len(entries) != len(rows)
            or any(type(entry) is not dict or type(entry.get('rowId')) is not str
                   for entry in entries)
            or {entry['rowId'] for entry in entries} != set(rows)):
        raise RegionError('SENSITIVE_REGION_REGION_STALE')
    kept_hits = manual_draft.get('keptHits', [])
    if type(kept_hits) is not list:
        raise RegionError('SENSITIVE_REGION_REGION_STALE')
    all_hits = manual_draft['hits'] + kept_hits
    if (any(type(rule) is not dict or type(rule.get('ruleId')) is not str
            for rule in manual_draft['rules'])
            or any(type(hit) is not dict or type(hit.get('ruleId')) is not str
                   for hit in all_hits)):
        raise RegionError('SENSITIVE_REGION_REGION_STALE')
    active_rules = {rule['ruleId']: rule for rule in manual_draft['rules']
                    if rule.get('inForce') is True}
    rule_counts = Counter(hit['ruleId'] for hit in manual_draft['hits'])
    for rule_id, rule in active_rules.items():
        if type(rule.get('hitCount')) is not int or rule_counts[rule_id] != rule['hitCount']:
            raise RegionError('SENSITIVE_REGION_REGION_STALE')
    if any(hit.get('ruleId') not in active_rules for hit in manual_draft['hits']):
        raise RegionError('SENSITIVE_REGION_REGION_STALE')
    inactive = {rule['ruleId']: rule for rule in manual_draft['rules'] if rule.get('inForce') is False}
    if any(hit['ruleId'] not in inactive for hit in kept_hits):
        raise RegionError('SENSITIVE_REGION_REGION_STALE')
    _check_case_spans(all_hits, case_texts if case_texts is not None else
                      {material['documentId']: material['text'] for material in prepared})
    wrapped_rules = {rule_id for rule_id, rule in active_rules.items() if rule.get('scope') == SCOPE_UNMARKED}
    blockers = []
    if any(row['entityId'] is None for row in rows.values()):
        blockers.append('UNRESOLVED_CONFLICT')
    if any(entry.get('state') == 'undecided' for entry in entries):
        blockers.append('UNDECIDED')
    if any(entry.get('state') not in ('confirm', 'edit', 'keep', 'undecided')
           or entry.get('documentId') != rows[entry['rowId']]['documentId']
           for entry in entries):
        raise RegionError('SENSITIVE_REGION_REGION_STALE')

    out_materials = []
    for material in prepared:
        document_id = material['documentId']
        spans = _spans_of(material['pages'], material['text'])
        selected = [rows[entry['rowId']] for entry in entries
                    if entry['documentId'] == document_id
                    and entry['state'] in ('confirm', 'edit')]
        selected.sort(key=lambda row: (row['start'], row['end']))
        placed = _place(spans, selected, material['text'])
        kept = [rows[entry['rowId']] for entry in entries
                if entry['documentId'] == document_id and entry['state'] == 'keep']
        kept.extend(hit for hit in kept_hits if hit['documentId'] == document_id)
        # OCR gives one rectangle per block, not per word. A mask on any part of
        # a block containing a kept span would erase pixels the lawyer kept.
        kept_ranges = sorted((row['start'], row['end']) for row in kept)
        protected, keep_index = {}, 0
        for page, block, block_start, block_end in spans:
            while (keep_index < len(kept_ranges)
                   and kept_ranges[keep_index][1] <= block_start):
                keep_index += 1
            if (keep_index < len(kept_ranges)
                    and kept_ranges[keep_index][0] < block_end):
                protected.setdefault(page['page'], []).append(block['bbox'])
        manual_rows = []
        for hit in manual_draft['hits']:
            if hit.get('documentId') != document_id:
                continue
            manual_rows.append({'rowId': hit['ruleId'], 'start': hit['start'],
                                'end': hit['end'], 'text': hit['text']})
        manual_rows.sort(key=lambda row: (row['start'], row['end']))
        placed_manual = _place(spans, manual_rows, material['text'], wrapped_rules=wrapped_rules)
        by_page = {}
        for item, origin in [(item, 'decision') for item in placed] + \
                            [(item, 'manual') for item in placed_manual]:
            page_number = item['page']['page']
            block = item['block']
            if any(_intersects(block['bbox'], kept_bbox)
                   for kept_bbox in protected.get(page_number, ())):
                raise RegionError('SENSITIVE_REGION_KEEP_MASK_CONFLICT')
            box = by_page.setdefault(page_number, {}).setdefault(block['blockId'], {
                                           'blockId': block['blockId'], 'page': page_number,
                                           'bbox': list(block['bbox']),
                                           'fill': list(OCCLUSION_FILL),
                                           'rowIds': [], 'ruleIds': []})
            origins = box['rowIds' if origin == 'decision' else 'ruleIds']
            if item['row']['rowId'] not in origins:
                origins.append(item['row']['rowId'])
        pages = []
        for page in material['pages']:
            boxes = list(by_page.get(page['page'], {}).values())
            pages.append({'page': page['page'], 'width': page['width'],
                          'height': page['height'], 'imageSha256': page['imageSha256'],
                          'boxes': boxes})
        out_materials.append({'documentId': document_id, 'pages': pages})
    source = [{'documentId': item['documentId'], 'textSha256':
               hashlib.sha256(item['text'].encode('utf-8')).hexdigest(),
               'pages': [{'page': page['page'], 'width': page['width'],
                          'height': page['height'], 'channels': page['channels'],
                          'imageSha256': page['imageSha256'],
                          'blocks': page['blocks']} for page in item['pages']]}
              for item in prepared]
    source_digest = _sha_json(source if case_documents is None else
                              {'caseDocuments': case_documents, 'ocrMaterials': source})
    resolution_digest = _sha_json(receipt)
    decision_digest = _sha_json(decision)
    manual_digest = _sha_json(manual_draft)
    context_digest = _sha_json({'sourceDigest': source_digest,
                                'resolutionDigest': resolution_digest,
                                'decisionDigest': decision_digest,
                                'manualDigest': manual_digest})
    payload = {'finalRegionVersion': FINAL_REGIONS_VERSION,
               'resolutionVersion': listing['resolutionVersion'],
               'sourceDigest': source_digest, 'resolutionDigest': resolution_digest,
               'decisionDigest': decision_digest, 'manualDigest': manual_digest,
               'contextDigest': context_digest,
               'fill': list(OCCLUSION_FILL), 'publishable': not blockers,
               'blockers': blockers, 'materials': out_materials}
    payload['planDigest'] = _sha_json(payload)
    return payload


def paint_final_page(page, blob, boxes):
    """Paint one sealed source page; never retain another page's decoded pixels."""
    if (type(page) is not dict or type(blob) is not bytes or not 0 < len(blob) <= MAX_IMAGE_BYTES
            or type(boxes) is not list or hashlib.sha256(blob).hexdigest() != page.get('imageSha256')):
        raise RegionError('SENSITIVE_REGION_REGION_STALE')
    try:
        width, height, channels = read_dimensions(blob)
    except PngError:
        raise RegionError('SENSITIVE_REGION_INPUT_INVALID') from None
    if (width, height, channels) != (page.get('width'), page.get('height'), page.get('channels')):
        raise RegionError('SENSITIVE_REGION_REGION_STALE')
    staged = dict(page, image=blob, imageBase64=base64.b64encode(blob).decode('ascii'))
    painted = _paint(staged, boxes, max_pixels=MAX_STAGED_PAGE_PIXELS)
    if painted['bytes'] > MAX_OUTPUT_BYTES:
        raise RegionError('SENSITIVE_REGION_INPUT_INVALID')
    return painted


def render_region_plan(materials, plan):
    """Paint the boxes the plan names, then measure what was painted.

    The plan is verified against the materials it is handed: the digest covers the
    images' own fingerprints, so a plan made against another picture, or against a
    receipt someone has since decided on, is refused by name here rather than
    painted onto whatever arrived.
    """
    if type(plan) is not dict or plan.get('regionVersion') != REGIONS_VERSION:
        raise RegionError()
    prepared = _materials(materials)
    boxes_of = {}
    for material in plan.get('materials', ()):
        if type(material) is not dict:
            raise RegionError()
        boxes_of[material.get('documentId')] = [page.get('boxes') if type(page) is dict else None
                                                for page in material.get('pages', ())]
    stripped = []
    for material in prepared:
        if material['documentId'] not in boxes_of:
            raise RegionError('SENSITIVE_REGION_DOCUMENT_UNKNOWN')
        pages = boxes_of[material['documentId']]
        if len(pages) != len(material['pages']):
            raise RegionError('SENSITIVE_REGION_REGION_STALE')
        stripped.append({'documentId': material['documentId'],
                         'pages': [dict(page, boxes=boxes)
                                   for page, boxes in zip(material['pages'], pages)]})
    if _digest(plan.get('fill'), stripped) != plan.get('regionDigest'):
        raise RegionError('SENSITIVE_REGION_REGION_STALE')

    publishable = plan.get('publishable') is True
    totals = {'pageCount': 0, 'outputPageCount': 0, 'paintedPageCount': 0,
              'unchangedPageCount': 0, 'refusedPageCount': 0, 'boxPixelCount': 0,
              'changedPixelCount': 0, 'filledPixelCount': 0, 'outsideChangedPixelCount': 0}
    out_materials = []
    for material in prepared:
        out_pages = []
        for page, boxes in zip(material['pages'], boxes_of[material['documentId']]):
            if type(boxes) is not list:
                raise RegionError()
            totals['pageCount'] += 1
            if not publishable:
                # The coordinates are still handed back; only the output refuses.
                totals['refusedPageCount'] += 1
                out_pages.append({'page': page['page'], 'output': None,
                                  'refusalCode': 'SENSITIVE_REGION_AGENT_UNPUBLISHABLE'})
                continue
            measured = _paint(page, boxes)
            for key in ('boxPixelCount', 'changedPixelCount', 'filledPixelCount',
                        'outsideChangedPixelCount'):
                totals[key] += measured[key]
            totals['outputPageCount'] += 1
            totals['paintedPageCount' if boxes else 'unchangedPageCount'] += 1
            out_pages.append({'page': page['page'], 'output': measured, 'refusalCode': None})
        out_materials.append({'documentId': material['documentId'], 'pages': out_pages})
    return {'regionVersion': REGIONS_VERSION, 'fill': list(plan.get('fill')),
            'publishable': publishable,
            'refusalCode': None if publishable else 'SENSITIVE_REGION_AGENT_UNPUBLISHABLE',
            'materials': out_materials, 'regionDigest': plan.get('regionDigest'),
            'stats': totals}


def build_region_preview(materials, receipt):
    """The region review end to end: the map, the boxes, and the produced pages.

    The plan and the render are two calls here on purpose - the same two a caller
    makes - so the digest binding is exercised on every case rather than only in
    the acceptance.
    """
    plan = plan_regions(materials, receipt)
    rendered = render_region_plan(materials, plan)
    outputs = {(material['documentId'], page['page']): page
               for material in rendered['materials'] for page in material['pages']}
    for material in plan['materials']:
        for page in material['pages']:
            produced = outputs[(material['documentId'], page['page'])]
            page['output'] = produced['output']
            page['refusalCode'] = produced['refusalCode']
    plan['stats'].update(rendered['stats'])
    return plan


def contract():
    """The cross-language pin for this layer, for `contracts/review/`."""
    return {'schemaVersion': 1, 'regionVersion': REGIONS_VERSION,
            'resolutionVersion': RESOLUTION_VERSION, 'reviewVersion': review.REVIEW_VERSION,
            'fill': list(OCCLUSION_FILL),
            'codes': list(RegionError.CODES),
            'guardCodes': list(RegionError.GUARD_CODES),
            'maxPages': MAX_PAGES, 'maxSide': MAX_SIDE, 'maxPixels': MAX_PIXELS,
            'maxBlocksPerPage': MAX_BLOCKS_PER_PAGE, 'maxDocuments': MAX_DOCUMENTS,
            'maxImageBytes': MAX_IMAGE_BYTES, 'maxText': MAX_TEXT,
            'blockIdPattern': _BLOCK_ID.pattern,
            'categoryIds': list(categories.IMPLEMENTED_IDS)}
