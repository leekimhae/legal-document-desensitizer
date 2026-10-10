"""Fetch official PDFium build evidence as data, without executing it."""
from pathlib import Path
import hashlib
import io
import json
import tarfile
import urllib.request
import zipfile

BASE = Path(__file__).resolve().parent
records = []
def fetch(url, name):
    request = urllib.request.Request(url, headers={'User-Agent': 'readonly-license-evidence'})
    data = urllib.request.urlopen(request, timeout=35).read()
    (BASE / name).write_bytes(data)
    records.append({'url': url, 'path': name, 'size': len(data), 'sha256': hashlib.sha256(data).hexdigest()})
    return data

ref = json.loads(fetch('https://api.github.com/repos/bblanchon/pdfium-binaries/git/ref/tags/chromium%2F8076', 'builder-tag-8076.json'))
commit = ref['object']['sha']
assert ref['object']['type'] == 'commit'
script = fetch('https://raw.githubusercontent.com/bblanchon/pdfium-binaries/' + commit + '/steps/08-licenses.sh', 'builder-8076-08-licenses.sh')
release = json.loads(fetch('https://api.github.com/repos/bblanchon/pdfium-binaries/releases/tags/chromium%2F8076', 'builder-release-8076.json'))
asset = next(x for x in release['assets'] if x['name'] == 'pdfium-win-x64.tgz')
data = fetch(asset['browser_download_url'], asset['name'])
archive = tarfile.open(fileobj=io.BytesIO(data), mode='r:gz')
names = archive.getnames()
selected = []
for member in archive.getmembers():
    if member.isfile() and ('license' in member.name.lower() or member.name.endswith('pdfium.dll') or member.name.endswith('VERSION')):
        body = archive.extractfile(member).read()
        digest = hashlib.sha256(body).hexdigest()
        selected.append({'path': member.name, 'size': member.size, 'sha256': digest})
        if 'license' in member.name.lower() or member.name.endswith('VERSION'):
            target = BASE / 'release-static' / member.name
            assert target.resolve().is_relative_to(BASE)
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(body)
wheel = zipfile.ZipFile(BASE / 'pypdfium2-5.14.0-py3-none-win_amd64.whl')
wheel_dll = next(n for n in wheel.namelist() if n.endswith('pdfium.dll'))
wheel_digest = hashlib.sha256(wheel.read(wheel_dll)).hexdigest()
release_dll = next(x for x in selected if x['path'].endswith('pdfium.dll'))
assert wheel_digest == release_dll['sha256']
out = {'tag': ref['ref'], 'builder_commit': commit, 'sources': records, 'asset_api_digest': asset.get('digest'),
       'selected': selected, 'archive_members': names, 'wheel_dll': {'path': wheel_dll, 'sha256': wheel_digest},
       'dll_sha256_match': True, 'contains_explicit_libcxx_token': 'libc++' in script.decode(),
       'contains_explicit_compiler_rt_token': 'compiler_rt' in script.decode()}
(BASE / 'builder-summary.json').write_text(json.dumps(out, indent=2), encoding='utf-8')
print(json.dumps({k:out[k] for k in ['builder_commit', 'sources', 'asset_api_digest', 'selected', 'wheel_dll', 'dll_sha256_match']}, indent=2))
