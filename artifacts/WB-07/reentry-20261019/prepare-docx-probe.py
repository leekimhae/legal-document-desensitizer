"""Prepare a disposable, synthetic-only probe; never install into a product runtime."""
import base64
import hashlib
import io
import json
from pathlib import Path, PurePosixPath
import stat
import tarfile
import urllib.request
import zipfile

ROOT = Path(__file__).resolve().parents[3]
WORK = ROOT / '.task-work/wb07-reentry-20261019'
HERE = Path(__file__).resolve().parent
assert (ROOT / 'python-core').is_dir() and (ROOT / 'package.json').is_file()
assert WORK.resolve().is_relative_to(ROOT)
VERSION = '1.13.0'
NAMES = {'markitdown', 'markdownify', 'defusedxml', 'beautifulsoup4',
         'soupsieve', 'typing-extensions', 'requests', 'urllib3', 'idna',
         'certifi', 'charset-normalizer', 'six'}


def fetch(url):
    if not url.startswith(('https://registry.npmjs.org/', 'https://files.pythonhosted.org/')):
        raise ValueError('UNAPPROVED_SOURCE')
    print('fetch ' + url.rsplit('/', 1)[-1], flush=True)
    with urllib.request.urlopen(url, timeout=40) as response:
        if not response.url.startswith(('https://registry.npmjs.org/', 'https://files.pythonhosted.org/')):
            raise ValueError('UNAPPROVED_REDIRECT')
        data = response.read(5_000_001)
    if len(data) > 5_000_000:
        raise ValueError('SOURCE_SIZE_LIMIT')
    return data


def save(path, data):
    def validate():
        try:
            relative = path.relative_to(WORK)
        except ValueError:
            raise ValueError('WRITE_OUTSIDE_FIXED_SCRATCH') from None
        if not relative.parts or '..' in relative.parts or WORK.resolve() != WORK:
            raise ValueError('SCRATCH_ALIAS_OR_TRAVERSAL')
        current = ROOT
        for part in path.relative_to(ROOT).parts:
            current = current / part
            try:
                info = current.lstat()
            except FileNotFoundError:
                break
            if (stat.S_ISLNK(info.st_mode)
                    or getattr(info, 'st_file_attributes', 0) & stat.FILE_ATTRIBUTE_REPARSE_POINT):
                raise ValueError('SCRATCH_REPARSE_POINT')
        if not path.resolve().is_relative_to(WORK):
            raise ValueError('RESOLVED_WRITE_OUTSIDE_SCRATCH')
    validate()
    path.parent.mkdir(parents=True, exist_ok=True)
    validate()
    if path.exists():
        if path.read_bytes() != data:
            raise ValueError('EXISTING_PROBE_ASSET_DRIFT: ' + path.name)
        return
    with path.open('xb') as stream:
        stream.write(data)


def identity(path, data, url):
    return {'path': path.relative_to(ROOT).as_posix(), 'bytes': len(data),
            'sha256': hashlib.sha256(data).hexdigest(), 'url': url}


def main():
    metadata_url = 'https://registry.npmjs.org/mammoth/' + VERSION
    metadata_path = WORK / 'npm-metadata.json'
    metadata_bytes = metadata_path.read_bytes() if metadata_path.exists() else fetch(metadata_url)
    save(metadata_path, metadata_bytes)
    metadata = json.loads(metadata_bytes)
    assert metadata['name'] == 'mammoth' and metadata['version'] == VERSION
    archive_path = WORK / ('mammoth-' + VERSION + '.tgz')
    archive_bytes = archive_path.read_bytes() if archive_path.exists() else fetch(metadata['dist']['tarball'])
    algorithm, expected = metadata['dist']['integrity'].split('-', 1)
    assert algorithm == 'sha512'
    assert base64.b64encode(hashlib.sha512(archive_bytes).digest()).decode() == expected
    save(archive_path, archive_bytes)
    sources = [identity(archive_path, archive_bytes, metadata['dist']['tarball'])]
    with tarfile.open(fileobj=io.BytesIO(archive_bytes), mode='r:gz') as archive:
        for source, target in [('package/mammoth.browser.js', 'mammoth.browser.cjs'),
                               ('package/package.json', 'package.json'),
                               ('package/LICENSE', 'LICENSE')]:
            member = archive.getmember(source)
            assert member.isfile() and member.size < 5_000_000
            data = archive.extractfile(member).read()
            path = WORK / 'mammoth' / target
            save(path, data)
            item = identity(path, data, metadata['dist']['tarball'])
            item['archiveMember'] = source
            sources.append(item)
    lock = json.loads((ROOT / 'references/markitdown/runtime-lock.json').read_text('utf-8'))
    selected = [item for item in lock['artifacts'] if item['name'] in NAMES]
    assert {item['name'] for item in selected} == NAMES
    for item in selected:
        path = WORK / 'wheels' / item['filename']
        data = path.read_bytes() if path.exists() else fetch(item['url'])
        assert len(data) == item['bytes'] and hashlib.sha256(data).hexdigest() == item['sha256']
        save(path, data)
        sources.append(identity(path, data, item['url']))
        with zipfile.ZipFile(io.BytesIO(data)) as archive:
            for member in archive.infolist():
                name = PurePosixPath(member.filename)
                if (name.is_absolute() or '..' in name.parts or '\\' in member.filename
                        or ':' in member.filename or member.external_attr >> 16 & 0o170000 == 0o120000):
                    raise ValueError('UNSAFE_WHEEL_MEMBER')
                if not member.is_dir():
                    save(WORK / 'python' / name, archive.read(member))
    receipt = {'schemaVersion': 1, 'scope': 'synthetic-conversion-probe-only',
               'mammothVersion': VERSION, 'npmIntegrity': metadata['dist']['integrity'],
               'directDependencies': metadata.get('dependencies', {}),
               'bundledTransitiveLicenseReviewComplete': False,
               'productRuntimeModified': False, 'productDependenciesInstalled': False,
               'sources': sources}
    (HERE / 'docx-probe-sources.json').write_text(json.dumps(receipt, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print(json.dumps({'status': 'PROBE_ASSETS_READY', 'sourceFiles': len(sources),
                      'downloadBytes': sum(x['bytes'] for x in sources if 'archiveMember' not in x)}))


if __name__ == '__main__':
    main()
