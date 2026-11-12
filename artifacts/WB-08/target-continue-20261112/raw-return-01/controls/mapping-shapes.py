"""Read only ZIP metadata and JSON field shapes; never emit payload values."""
import json
import pathlib
import zipfile

root = pathlib.Path(__file__).resolve().parent.parent
def shape(value, depth=0):
    if depth > 5:
        return type(value).__name__
    if isinstance(value, dict):
        return {k: shape(v, depth + 1) for k, v in value.items()}
    if isinstance(value, list):
        return {'count': len(value), 'itemShapes': [shape(v, depth + 1) for v in value[:2]]}
    return type(value).__name__

with zipfile.ZipFile(root / 'original-return.zip', metadata_encoding='gbk') as z:
    names = [n for n in z.namelist() if not n.endswith('/')]
    relevant = [n for n in names if any(s in n for s in ('container.json', 'review-salt', 'versions/', 'storage-format'))]
    for name in relevant:
        raw = z.read(name)
        print(json.dumps({'name': name, 'bytes': len(raw), 'shape': shape(json.loads(raw)) if name.endswith('.json') else 'non-json'}, ensure_ascii=True))
    for name in names:
        if '.idempotency' in name:
            records = [json.loads(line) for line in z.read(name).splitlines()]
            print(json.dumps({'ledger': name, 'count': len(records), 'shapes': [shape(v) for v in records[:3]]}, ensure_ascii=True))
