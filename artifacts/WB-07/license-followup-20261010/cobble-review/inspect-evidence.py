"""Inspect downloaded data only; never import or execute upstream code."""
import ast
import base64
import csv
import hashlib
import io
import json
import re
import zipfile
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent
PRIOR = ROOT.parents[1] / 'closeout-85314f90-19d4-473c-a70c-a9b5b8e6c0d8' / 'upstream-cobble' / 'provenance.json'

def read_json(name):
    return json.loads((ROOT / name).read_text(encoding='utf-8-sig'))

def sha256(data):
    return hashlib.sha256(data).hexdigest()

def git_blob(data):
    return hashlib.sha1(b'blob ' + str(len(data)).encode() + b'\0' + data).hexdigest()

def function_source(text, name):
    # AST parsing reads syntax only. It does not import or evaluate the source.
    node = next(n for n in ast.parse(text).body if isinstance(n, ast.FunctionDef) and n.name == name)
    return ast.get_source_segment(text, node)

def flatten_records(item):
    # Windows PowerShell can serialize a nested array as a {value: [...]} wrapper.
    if isinstance(item, list):
        return [r for child in item for r in flatten_records(child)]
    if isinstance(item, dict) and 'file' in item:
        return [item]
    if isinstance(item, dict) and 'value' in item:
        return flatten_records(item['value'])
    raise ValueError(f'Unexpected download record shape: {type(item).__name__}')

records = flatten_records(read_json('download-results.json'))
for filename, url in [
    ('pypi-cobble-0.1.4.json', 'https://pypi.org/pypi/cobble/0.1.4/json'),
    ('github-tree-a4f92a3462303c1402c8c55e3b5a45fa3bc2fa37.json',
     'https://api.github.com/repos/mwilliamson/python-cobble/git/trees/a4f92a3462303c1402c8c55e3b5a45fa3bc2fa37?recursive=1'),
]:
    data = (ROOT / filename).read_bytes()
    records.append({'file': filename, 'url': url, 'finalUrl': url, 'status': 200,
                    'bytes': len(data), 'sha256': sha256(data),
                    'captureNote': 'Initial read-only HTTP fetch; recorded in task tool output.'})
for record in records:
    data = (ROOT / record['file']).read_bytes()
    assert record['status'] == 200 and len(data) == record['bytes']
    assert sha256(data) == record['sha256'], record['file']

metadata = read_json('pypi-cobble-0.1.4.json')
wheel_info = next(r for r in metadata['urls'] if r['packagetype'] == 'bdist_wheel')
wheel_path = ROOT / wheel_info['filename']
wheel_bytes = wheel_path.read_bytes()
assert len(wheel_bytes) == wheel_info['size'] == 3984
assert sha256(wheel_bytes) == wheel_info['digests']['sha256']
with zipfile.ZipFile(io.BytesIO(wheel_bytes)) as archive:
    payloads = {name: archive.read(name) for name in archive.namelist()}
assert len(payloads) == 6
license_members = [name for name in payloads if re.search(r'(^|/)(licen[cs]e|copying|copyright|notice)([./_-]|$)', name, re.I)]
assert not license_members
record_name = next(name for name in payloads if name.endswith('/RECORD'))
record_checks = []
for name, digest, size in csv.reader(io.StringIO(payloads[record_name].decode('utf-8'))):
    data = payloads[name]
    actual = base64.urlsafe_b64encode(hashlib.sha256(data).digest()).rstrip(b'=').decode()
    matches = digest == 'sha256=' + actual and int(size) == len(data) if digest else name == record_name and size == ''
    assert matches, name
    record_checks.append({'member': name, 'matches': matches, 'selfRecordUnhashed': not bool(digest)})
metadata_name = next(name for name in payloads if name.endswith('/METADATA'))
metadata_text = payloads[metadata_name].decode('utf-8')
assert '\nName: cobble\n' in metadata_text and '\nVersion: 0.1.4\n' in metadata_text

commit = read_json('github-commit-a4f92a3.json')
tree = read_json('github-actual-tree-52ae76f.json')
assert commit['sha'] == 'a4f92a3462303c1402c8c55e3b5a45fa3bc2fa37'
assert commit['commit']['tree']['sha'] == tree['sha'] == '52ae76fd7f112b5e9fc597ded2c37bb3cb096b5c'
assert tree['truncated'] is False and len(tree['tree']) == 10
assert not [e for e in tree['tree'] if re.search(r'(^|/)(licen[cs]e|copying|copyright|notice)([./_-]|$)', e['path'], re.I)]
source_checks = []
copyright_hits = []
for entry in tree['tree']:
    if entry['type'] != 'blob':
        continue
    filename = 'frozen-cobble-' + entry['path'].replace('/', '-')
    data = (ROOT / filename).read_bytes()
    assert len(data) == entry['size'] and git_blob(data) == entry['sha'], entry['path']
    source_checks.append({'path': entry['path'], 'gitBlobSha1': entry['sha'], 'gitBlobMatches': True,
                          'bytes': len(data), 'sha256': sha256(data)})
    for number, line in enumerate(data.decode('utf-8').splitlines(), 1):
        if re.search(r'copyright|\(c\)|©', line, re.I):
            copyright_hits.append({'path': entry['path'], 'line': number, 'text': line})
assert len(source_checks) == 9
assert len(copyright_hits) == 1 and copyright_hits[0]['path'] == 'cobble/inflection.py'
source_payload_matches = []
for member in ('cobble/__init__.py', 'cobble/inflection.py'):
    frozen = (ROOT / ('frozen-cobble-' + member.replace('/', '-'))).read_bytes()
    assert payloads[member] == frozen
    source_payload_matches.append({'member': member, 'matchesFrozenGitBytes': True, 'sha256': sha256(frozen)})

prior = json.loads(PRIOR.read_text(encoding='utf-8-sig'))
prior_texts = {r['member']: r for r in prior['readTexts']}
sdist_text_matches = []
for member, data in [('PKG-INFO', payloads[metadata_name]),
                     ('cobble/inflection.py', payloads['cobble/inflection.py']),
                     ('README.rst', (ROOT / 'frozen-cobble-README.rst').read_bytes()),
                     ('setup.py', (ROOT / 'frozen-cobble-setup.py').read_bytes())]:
    key = 'cobble-0.1.4/' + member
    if key in prior_texts:
        matches = sha256(data) == prior_texts[key]['sha256']
        assert matches, key
        sdist_text_matches.append({'member': key, 'matchesPriorSdistTextSha256': matches})
assert len(sdist_text_matches) >= 3

inflection = (ROOT / 'frozen-inflection-0.3.1-inflection.py').read_text(encoding='utf-8')
vendored = payloads['cobble/inflection.py'].decode('utf-8')
inflection_license = (ROOT / 'frozen-inflection-0.3.1-LICENSE').read_text(encoding='utf-8')
assert function_source(vendored, 'underscore') == function_source(inflection, 'underscore')
assert inflection.splitlines()[:11] == vendored.splitlines()[:11]
assert inflection_license.startswith('Copyright (C) 2012-2015 Janne Vanhala\n')
tag = read_json('inflection-0.3.1-commit.json')
origin = read_json('cobble-inflection-origin-commit.json')
origin_file = next(f for f in origin['files'] if f['filename'] == 'cobble/inflection.py')
assert origin_file['status'] == 'added'
assert tag['commit']['committer']['date'] < origin['commit']['committer']['date']
assert "__version__ = '0.3.1'" in inflection
assert 'version=inflection.__version__' in (ROOT / 'frozen-inflection-0.3.1-setup.py').read_text(encoding='utf-8')
assert read_json('github-license-history.json') == []

report = {
    'schemaVersion': 1, 'task': 'WB-07', 'component': 'cobble', 'version': '0.1.4',
    'checkedAt': datetime.now(timezone.utc).isoformat(),
    'method': 'Static official downloads; ZIP enumeration and RECORD digests; Git blob hashes; AST source comparison only. No upstream import, execution, installation, archive extraction, package rebuild or expensive acceptance.',
    'status': 'main-package-original-license-and-copyright-unresolved',
    'closed': False, 'formalAcceptance': False, 'distributionAllowed': False, 'productionReady': False,
    'captures': records,
    'wheel': {'filename': wheel_path.name, 'bytes': len(wheel_bytes), 'sha256': sha256(wheel_bytes),
              'matchesOfficialPypiSha256': True, 'members': [{'name': n, 'bytes': len(d), 'sha256': sha256(d)} for n, d in payloads.items()],
              'standaloneLicenseMembers': license_members, 'recordChecks': record_checks,
              'licenseRelatedMetadataLines': [line for line in metadata_text.splitlines() if re.search(r'license|bsd|copyright', line, re.I)]},
    'frozenCobble': {'commit': commit['sha'], 'commitDate': commit['commit']['committer']['date'],
                     'actualTreeSha': tree['sha'], 'treeTruncated': tree['truncated'], 'treeEntryCount': len(tree['tree']),
                     'allNineBlobHashesVerified': True, 'sourceChecks': source_checks, 'copyrightHits': copyright_hits,
                     'wheelSourceMatches': source_payload_matches, 'priorSdistTextMatches': sdist_text_matches,
                     'licensePathHistoryAtCommit': []},
    'vendoredInflection': {'upstreamRef': tag['sha'], 'tag': '0.3.1', 'refDate': tag['commit']['committer']['date'],
                           'cobbleCopyCommit': origin['sha'], 'cobbleCopyDate': origin['commit']['committer']['date'],
                           'underscoreSourceExactMatch': True, 'elevenLineHeaderExactMatch': True,
                           'licenseFile': 'frozen-inflection-0.3.1-LICENSE', 'licenseBytes': 1062,
                           'licenseSha256': sha256((ROOT / 'frozen-inflection-0.3.1-LICENSE').read_bytes()),
                           'copyrightNotice': 'Copyright (C) 2012-2015 Janne Vanhala',
                           'scope': 'Vendored underscore/header only; does not establish cobble main-package copyright or an author-approved release-wide license text.'},
    'remainingEvidenceRequired': [
        'Authentic upstream BSD-2-Clause full text and main-package copyright notice explicitly applicable to cobble 0.1.4 / commit a4f92a3462303c1402c8c55e3b5a45fa3bc2fa37; or maintainer-authenticated release-bound confirmation.',
        'User-provided existing correspondence or original upstream release/source attachment with provenance and SHA; outbound author contact requires separate authorization.'
    ],
    'forbiddenSubstitutions': ['author field as copyright notice', 'current-version license as historical original', 'SPDX/OSI template as upstream supplied original'],
    'verification': {'captureHashes': len(records), 'wheelRecordEntries': len(record_checks), 'frozenGitBlobs': len(source_checks),
                     'wheelSourceByteMatches': len(source_payload_matches), 'priorSdistTextMatches': len(sdist_text_matches),
                     'inflectionSourceAndHeaderMatch': True, 'allAssertionsPassed': True}
}
(ROOT / 'provenance.json').write_text(json.dumps(report, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
print(json.dumps(report['verification'], ensure_ascii=False))
print(json.dumps({'closed': False, 'distributionAllowed': False, 'productionReady': False}, ensure_ascii=False))
