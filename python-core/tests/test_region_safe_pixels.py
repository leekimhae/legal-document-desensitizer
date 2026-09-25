"""Independent byte/pixel acceptance for the WB-03 final image product."""
import base64
import hashlib
import sys
import unittest
import zlib
from pathlib import Path

sys.dont_write_bytecode = True
REPO = Path(__file__).absolute().parents[2]
sys.path[:0] = [str(REPO / 'python-core'), str(Path(__file__).parent)]

from desensitizer_core.sensitive import regions  # noqa: E402
from test_final_regions import case  # noqa: E402


def unfiltered_pixels(blob):
    """Small external-reader oracle for the fixture's filter-0 RGB/RGBA PNGs."""
    assert blob[:8] == b'\x89PNG\r\n\x1a\n'
    offset, compressed, dimensions = 8, bytearray(), None
    while offset < len(blob):
        size = int.from_bytes(blob[offset:offset + 4], 'big')
        kind = blob[offset + 4:offset + 8]
        payload = blob[offset + 8:offset + 8 + size]
        crc = int.from_bytes(blob[offset + 8 + size:offset + 12 + size], 'big')
        assert zlib.crc32(kind + payload) & 0xffffffff == crc
        offset += 12 + size
        if kind == b'IHDR':
            width, height = int.from_bytes(payload[:4], 'big'), int.from_bytes(payload[4:8], 'big')
            assert payload[8] == 8 and payload[9] in (2, 6)
            dimensions = width, height, 3 if payload[9] == 2 else 4
        if kind == b'IDAT':
            compressed.extend(payload)
        if kind == b'IEND':
            break
    assert dimensions and offset == len(blob)
    width, height, channels = dimensions
    raw = zlib.decompress(compressed)
    stride = width * channels
    assert len(raw) == height * (stride + 1)
    pixels = bytearray()
    previous = bytes(stride)
    for row in range(height):
        start = row * (stride + 1)
        method = raw[start]
        assert method in range(5)
        line = bytearray(raw[start + 1:start + 1 + stride])
        for index in range(stride):
            left = line[index - channels] if index >= channels else 0
            above = previous[index]
            upper_left = previous[index - channels] if index >= channels else 0
            if method == 1:
                predictor = left
            elif method == 2:
                predictor = above
            elif method == 3:
                predictor = (left + above) // 2
            elif method == 4:
                estimate = left + above - upper_left
                predictor = min((left, above, upper_left),
                                key=lambda value: abs(estimate - value))
            else:
                predictor = 0
            line[index] = (line[index] + predictor) % 256
        pixels.extend(line)
        previous = bytes(line)
    return width, height, channels, pixels


def verify_safe_pixels(before, after, boxes, reported):
    width, height, channels, source = unfiltered_pixels(before)
    assert (width, height, channels) == unfiltered_pixels(after)[:3]
    output = unfiltered_pixels(after)[3]
    fill = bytes((0, 0, 0, 255)) if channels == 4 else bytes((0, 0, 0))
    inside, changed = 0, 0
    for y in range(height):
        for x in range(width):
            pixel = (y * width + x) * channels
            original, result = source[pixel:pixel + channels], output[pixel:pixel + channels]
            covered = any(x0 <= x < x1 and y0 <= y < y1
                          for x0, y0, x1, y1 in (box['bbox'] for box in boxes))
            if covered:
                inside += 1
                assert result == fill, f'unmasked pixel at {x},{y}'
                changed += original != result
            else:
                assert result == original, f'outside pixel changed at {x},{y}'
    assert reported['boxPixelCount'] == inside
    assert reported['changedPixelCount'] == changed
    assert reported['filledPixelCount'] == inside
    assert reported['outsideChangedPixelCount'] == 0
    assert hashlib.sha256(after).hexdigest() == reported['outputSha256']


class SafePixelAcceptance(unittest.TestCase):
    def test_final_decision_page_and_mutations(self):
        materials, receipt, decision, manual = case()
        plan = regions.plan_final_regions(materials, receipt, decision, manual)
        page = regions._materials(materials)[0]['pages'][0]
        before = base64.b64decode(materials[0]['pages'][0]['image'])
        boxes = plan['materials'][0]['pages'][0]['boxes']
        output = regions.paint_final_page(page, before, boxes)
        after = base64.b64decode(output['image'])
        verify_safe_pixels(before, after, boxes, output)
        width, height, channels, source = unfiltered_pixels(before)
        _, _, _, safe = unfiltered_pixels(after)
        self.assertEqual((width, height), (96, 64))
        covered = {(x, y) for box in boxes for y in range(box['bbox'][1], box['bbox'][3])
                   for x in range(box['bbox'][0], box['bbox'][2])}
        inside = next((x, y) for x, y in covered if source[(y * width + x) * channels:
                     (y * width + x + 1) * channels] != safe[(y * width + x) * channels:
                     (y * width + x + 1) * channels])
        outside = next((x, y) for y in range(height) for x in range(width)
                       if (x, y) not in covered)
        for x, y, replacement in ((*inside, source), (*outside, bytearray([255] * len(safe)))):
            mutant = safe.copy()
            at = (y * width + x) * channels
            mutant[at:at + channels] = replacement[at:at + channels]
            # Construct an ordinary filter-0 PNG without invoking the painter.
            broken = regions.encode_image(width, height, channels, mutant)
            with self.assertRaises(AssertionError):
                verify_safe_pixels(before, broken, boxes, dict(output,
                    outputSha256=hashlib.sha256(broken).hexdigest()))
        with self.assertRaises(AssertionError):
            verify_safe_pixels(before, after + b'x', boxes, output)


if __name__ == '__main__':
    unittest.main()
