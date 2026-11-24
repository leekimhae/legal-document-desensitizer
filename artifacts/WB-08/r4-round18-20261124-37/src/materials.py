"""Inspect existing synthetic PDF bytes and compare embedded rasters with the locked truth."""
import hashlib
import json
import sys
from pathlib import Path

REPO = Path(__file__).resolve().parents[4]
sys.path.insert(0, str(REPO / ".runtime/markitdown-0.1.7"))
from PIL import Image
import pypdfium2 as pdfium


def inspect(source, truth_images):
    raw = source.read_bytes()
    with pdfium.PdfDocument(raw) as doc:
        pages = []
        if truth_images:
            assert len(doc) == len(truth_images)
        for index, page in enumerate(doc):
            objects = list(page.get_objects())
            images = [item for item in objects if isinstance(item, pdfium.PdfImage)]
            text = page.get_textpage().count_chars()
            if truth_images:
                assert len(objects) == len(images) == 1 and text == 0 and page.get_rotation() == 0
                bitmap = images[0].get_bitmap()
                with Image.open(truth_images[index]) as reference:
                    actual = bitmap.to_pil().convert("RGB")
                    assert actual.size == reference.size
                    assert actual.tobytes() == reference.convert("RGB").tobytes()
                bitmap.close()
            pages.append(dict(textChars=text, images=len(images), objects=len(objects)))
        return dict(sha256=hashlib.sha256(raw).hexdigest(), pageCount=len(doc), pages=pages)


if __name__ == "__main__":
    print(json.dumps(inspect(Path(sys.argv[1]), [Path(name) for name in sys.argv[2:]])))
