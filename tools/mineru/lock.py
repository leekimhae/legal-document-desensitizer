"""Maintenance-only lock generation. Read wheel metadata, verify official origins, never import packages."""
import argparse
from concurrent.futures import ThreadPoolExecutor
from email.parser import BytesParser
import hashlib
import html
import json
from pathlib import Path
import re
import sys
import urllib.parse
import urllib.request
import zipfile

ROOT = Path(__file__).resolve().parents[2]
REFS = ROOT / 'references/mineru'
SOURCE = ROOT / '.runtime/mineru-artifacts'


def canonical(name):
    return re.sub(r'[-_.]+', '-', name).lower()


def dependency_closure(packages, roots):
    from packaging.requirements import Requirement
    from packaging.markers import default_environment
    table = {p['name']: p for p in packages}
    if len(table) != len(packages):
        raise ValueError('Duplicate package')
    env = {**default_environment(), 'sys_platform': 'win32', 'os_name': 'nt',
           'platform_system': 'Windows', 'platform_machine': 'AMD64',
           'python_version': '3.12', 'python_full_version': '3.12.10'}
    selected = {n: set(extras) for n, extras in roots.items()}
    edges = {}
    changed = True
    while changed:
        changed = False
        for name, extras in list(selected.items()):
            if name not in table:
                raise ValueError('Missing root ' + name)
            edges.setdefault(name, set())
            for raw in table[name]['requiresDist']:
                req = Requirement(raw)
                if req.marker and not any(req.marker.evaluate({**env, 'extra': e}) for e in {'', *extras}):
                    continue
                dep = canonical(req.name)
                if req.url or dep not in table or table[dep]['version'] not in req.specifier:
                    raise ValueError(f'Unsatisfied dependency {name} -> {raw}')
                edges[name].add(dep)
                if dep not in selected:
                    selected[dep] = set(req.extras)
                    changed = True
                elif not set(req.extras) <= selected[dep]:
                    selected[dep].update(req.extras)
                    changed = True
    if set(selected) != set(table):
        raise ValueError('Unused packages: ' + ','.join(sorted(set(table) - set(selected))))
    return {name: sorted(deps) for name, deps in sorted(edges.items())}


def write_json(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2) + '\n', 'utf-8')


def digest(path):
    with path.open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def official(package):
    name, version = package['name'], package['version']
    metadata_url = f'https://pypi.org/pypi/{name}/{version.split("+")[0]}/json'
    with urllib.request.urlopen(metadata_url, timeout=40) as stream:
        meta = json.load(stream)
    matches = [v for v in meta['urls'] if v['filename'] == package['filename']]
    if matches:
        item, = matches
        if item['yanked'] or item['digests']['sha256'] != package['sha256'] or item['size'] != package['bytes']:
            raise ValueError('PyPI artifact identity mismatch: ' + name)
        url = item['url']
        origin = metadata_url
    elif name in {'torch', 'torchvision', 'pylatexenc'}:
        origin = f'https://download.pytorch.org/whl/cpu/{name}/'
        with urllib.request.urlopen(origin, timeout=40) as stream:
            page = stream.read().decode()
        matches = [html.unescape(u) for u in re.findall(r'href="([^"]+)"', page)
                   if urllib.parse.unquote(urllib.parse.urlsplit(html.unescape(u)).path.rsplit('/', 1)[-1]) == package['filename']]
        url, = matches
        if urllib.parse.urlsplit(url).fragment != 'sha256=' + package['sha256']:
            raise ValueError('PyTorch index SHA-256 mismatch: ' + name)
        url = urllib.parse.urljoin(origin, url).split('#')[0]
        if urllib.parse.urlsplit(url).hostname not in {'download.pytorch.org', 'download-r2.pytorch.org'}:
            raise ValueError('Unexpected PyTorch artifact host')
    else:
        raise ValueError('No official wheel origin: ' + name)
    package.update(url=url, metadataUrl=origin)
    return {'name': name, 'version': version, 'source': metadata_url,
            'vulnerabilities': meta.get('vulnerabilities', []),
            'metadataSha256': hashlib.sha256(json.dumps(meta, sort_keys=True).encode()).hexdigest()}


def inspect_archive(path, prefix):
    sys.path.insert(0, str(ROOT / 'tools/mineru'))
    from integrity import safe_relative
    files, licenses = [], []
    with zipfile.ZipFile(path) as archive:
        for member in archive.infolist():
            safe_relative(member.filename.rstrip('/'))
            if member.is_dir():
                continue
            with archive.open(member) as stream:
                sha = hashlib.file_digest(stream, 'sha256').hexdigest()
            target = prefix + '/' + member.filename
            files.append({'path': target, 'bytes': member.file_size, 'sha256': sha})
            leaf = member.filename.lower()
            if any(word in leaf for word in ('license', 'licence', 'notice', 'copying', 'copyright')):
                licenses.append(target)
        metadata = [v for v in archive.namelist() if v.endswith('.dist-info/METADATA') and v.count('/') == 1]
        package = None
        if metadata:
            name, = metadata
            meta = BytesParser().parsebytes(archive.read(name))
            package = {'name': canonical(meta['Name']), 'version': meta['Version'], 'filename': path.name,
                       'bytes': path.stat().st_size, 'sha256': digest(path),
                       'requiresDist': meta.get_all('Requires-Dist', []),
                       'licenseExpression': meta.get('License-Expression'),
                       'licenseDeclared': meta.get('License'), 'licenseFiles': licenses,
                       'metadataFile': prefix + '/' + name}
    return files, package


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--online-maintenance', action='store_true', required=True)
    parser.parse_args()
    artifacts = json.loads((REFS / 'acquisition.json').read_text('utf-8'))['artifacts']
    files, packages = [], []
    for path in sorted((SOURCE / 'wheels').glob('*.whl')):
        entries, package = inspect_archive(path, 'packages')
        if not package or not path.name.endswith(('win_amd64.whl', 'any.whl')):
            raise ValueError('Expected Windows x64 wheel')
        files.extend(entries)
        packages.append(package)
    roots = {'mineru': {'vlm'}, 'torch': set(), 'torchvision': set(), 'transformers': set()}
    versions = {p['name']: p['version'] for p in packages}
    for name, version in {'mineru': '3.4.5', 'torch': '2.10.0+cpu', 'torchvision': '0.25.0+cpu', 'transformers': '4.57.6'}.items():
        if versions.get(name) != version:
            raise ValueError('Unexpected pinned root ' + name)
    if set(versions) & {'vllm', 'lmdeploy', 'boto3', 'onnx', 'gradio', 'kernels'}:
        raise ValueError('Disallowed optional runtime')
    edges = dependency_closure(packages, roots)
    print(f'Checking {len(packages)} official package origins', flush=True)
    with ThreadPoolExecutor(max_workers=6) as pool:
        audits = list(pool.map(official, packages))
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    from model_policy import review_advisories
    review = json.loads((REFS / 'advisory-policy.json').read_text('utf-8'))
    status = review_advisories(audits, review)
    audit = {'status': status, 'productionReady': False,
             'scope': 'Known advisories retained; fixed model-load maintenance only, not patched or production-approved', 'packages': audits}
    write_json(REFS / 'vulnerability-review.json', audit)
    for package in packages:
        artifacts.append({'path': 'wheels/' + package['filename'], 'kind': 'zip', 'target': 'packages',
                          'bytes': package['bytes'], 'sha256': package['sha256'], 'url': package['url']})
    for artifact in artifacts:
        path = SOURCE / artifact['path']
        if digest(path) != artifact['sha256'] or path.stat().st_size != artifact['bytes']:
            raise ValueError('Source changed')
        if artifact['kind'] == 'file':
            files.append({'path': artifact['target'], 'bytes': artifact['bytes'], 'sha256': artifact['sha256']})
        elif artifact['target'] == 'python':
            files.extend(inspect_archive(path, 'python')[0])
    if len({v['path'].casefold() for v in files}) != len(files):
        raise ValueError('Cross-artifact file collision')
    supplemental = json.loads((REFS / 'supplemental-licenses.json').read_text('utf-8'))
    for entry in supplemental:
        if digest(REFS / entry['path']) != entry['sha256']:
            raise ValueError('Supplemental license mismatch')
    for package in packages:
        package['supplementalLicenseFiles'] = [s['path'] for s in supplemental
            if s['package'] == package['name'] and s.get('version') == package['version']]
        if not package['licenseFiles'] and not package['supplementalLicenseFiles']:
            raise ValueError('Missing license material for ' + package['name'])
    lock = {'schemaVersion': 1, 'mineru': '3.4.5', 'python': '3.12.10', 'platform': 'win_amd64',
            'backend': 'transformers', 'device': 'cpu',
            'model': {'repository': 'opendatalab/MinerU2.5-Pro-2605-1.2B',
                      'revision': 'bff20d4ae2bf202df9f45284b4d43681555a97ed'},
            'artifacts': sorted(artifacts, key=lambda v: v['path']),
            'files': sorted(files, key=lambda v: v['path']), 'packages': packages,
            'policy': {'runtimeDownload': False, 'trustRemoteCode': False, 'pipeline': False, 'productionReady': False,
                       'advisoryReviewSha256': digest(REFS / 'advisory-policy.json'),
                       'advisorySnapshotSha256': digest(REFS / 'vulnerability-review.json'),
                       'installScope': 'T04.1 maintenance bundle; production adapter is T04.2'},
            'totals': {'sourceBytes': sum(a['bytes'] for a in artifacts),
                       'installedBytes': sum(f['bytes'] for f in files),
                       'modelBytes': sum(a['bytes'] for a in artifacts if a['kind'] == 'file')}}
    write_json(REFS / 'runtime-lock.json', lock)
    requirements = [f'{p["name"]}{"[vlm]" if p["name"] == "mineru" else ""}=={p["version"]} --hash=sha256:{p["sha256"]}' for p in packages]
    (ROOT / 'python-core/requirements-mineru.lock').write_text('\n'.join(requirements) + '\n', 'utf-8')
    components = [{'type': 'library', 'bom-ref': 'pkg:pypi/' + p['name'] + '@' + p['version'],
                   'name': p['name'], 'version': p['version'],
                   'hashes': [{'alg': 'SHA-256', 'content': p['sha256']}],
                   'externalReferences': [{'type': 'distribution', 'url': p['url']}]} for p in packages]
    components += [{'type': 'application', 'bom-ref': 'python-runtime', 'name': 'CPython', 'version': '3.12.10',
                    'hashes': [{'alg': 'SHA-256', 'content': next(a['sha256'] for a in artifacts if a['target'] == 'python')}]},
                   {'type': 'machine-learning-model', 'bom-ref': 'mineru-model', **{'name': lock['model']['repository'], 'version': lock['model']['revision']},
                    'hashes': [{'alg': 'SHA-256', 'content': next(a['sha256'] for a in artifacts if a['path'] == 'models/model.safetensors')}]}]
    write_json(REFS / 'sbom.cdx.json', {'bomFormat': 'CycloneDX', 'specVersion': '1.6', 'version': 1,
        'components': components, 'dependencies': [{'ref': 'pkg:pypi/' + name + '@' + versions[name],
            'dependsOn': ['pkg:pypi/' + dep + '@' + versions[dep] for dep in deps]} for name, deps in edges.items()]})
    print(json.dumps({'packages': len(packages), 'files': len(files), 'totals': lock['totals'],
                      'noLicenseFile': [p['name'] for p in packages if not p['licenseFiles']]}), flush=True)


if __name__ == '__main__':
    main()
