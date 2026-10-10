"""Download public evidence and inspect archives; never import downloaded code."""
from pathlib import Path
import hashlib
import io
import json
import urllib.request
import zipfile

BASE = Path(__file__).resolve().parent

def fetch(url, name):
    data = urllib.request.urlopen(url, timeout=35).read()
    (BASE / name).write_bytes(data)
    return data

records = []
for label, url in [('latest', 'https://pypi.org/pypi/pypdfium2/json'),
                   ('release-5.14.0', 'https://pypi.org/pypi/pypdfium2/5.14.0/json')]:
    data = fetch(url, label + '.json')
    meta = json.loads(data)
    records.append({'label': label, 'url': url, 'version': meta['info']['version'],
                    'sha256': hashlib.sha256(data).hexdigest()})
meta = json.loads((BASE / 'release-5.14.0.json').read_bytes())
wheel = next(x for x in meta['urls'] if x['filename'].endswith('py3-none-win_amd64.whl'))
data = fetch(wheel['url'], wheel['filename'])
assert hashlib.sha256(data).hexdigest() == wheel['digests']['sha256']
archive = zipfile.ZipFile(io.BytesIO(data))
selected = [n for n in archive.namelist() if ('LICENSE' in n.upper() or n.endswith('version.json')
            or n.endswith('METADATA') or n.endswith('WHEEL'))]
for name in selected:
    target = BASE / 'wheel-static' / name
    assert target.resolve().is_relative_to(BASE)
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_bytes(archive.read(name))
records.append({'wheel': wheel, 'sha256_verified': True, 'selected': selected})
(BASE / 'download-summary.json').write_text(json.dumps(records, indent=2), encoding='utf-8')
print(json.dumps({'latest': records[0]['version'], 'wheel': wheel, 'selected': selected}, indent=2))
