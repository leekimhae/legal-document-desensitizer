"""Build and verify a self-contained MinerU dependency/model offline ZIP."""
import hashlib
import json
from pathlib import Path
import sys
import uuid
import zipfile

sys.dont_write_bytecode = True
ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(Path(__file__).resolve().parent))
from integrity import PathIndex, checked_directory, stable_open, load_lock, inventory, verify_stream


def verify_sources(source, artifacts):
    records = {a['path']: a for a in artifacts}
    actual = inventory(source)
    if set(actual) != set(records):
        raise ValueError('Source artifacts differ from the reviewed lock')
    for name, path in actual.items():
        with stable_open(path) as stream:
            verify_stream(stream, records[name])


def build_archive(output, members):
    index = PathIndex()
    for name, _ in members:
        index.add(name)
    checked_directory(output.parent, create=True)
    temporary = output.with_name('.bundle-' + uuid.uuid4().hex + '.zip')
    entries = []
    try:
        with zipfile.ZipFile(temporary, 'x', compression=zipfile.ZIP_STORED, allowZip64=True) as archive:
            for name, source in sorted(members):
                member = zipfile.ZipInfo(name, date_time=(2026, 9, 9, 0, 0, 0))
                sha, count = hashlib.sha256(), 0
                with stable_open(source) as stream, archive.open(member, 'w', force_zip64=True) as target:
                    while chunk := stream.read(1024**2):
                        count += len(chunk)
                        sha.update(chunk)
                        target.write(chunk)
                entries.append({'path': name, 'bytes': count, 'sha256': sha.hexdigest()})
        # Reopen the actual archive and verify every byte, not just the input list.
        with zipfile.ZipFile(temporary) as archive:
            if archive.namelist() != [e['path'] for e in entries]:
                raise ValueError('Bundle inventory mismatch')
            for entry in entries:
                with archive.open(entry['path']) as stream:
                    digest = hashlib.file_digest(stream, 'sha256').hexdigest()
                if digest != entry['sha256'] or archive.getinfo(entry['path']).file_size != entry['bytes']:
                    raise ValueError('Bundle member mismatch')
        temporary.replace(output)
        return entries
    finally:
        temporary.unlink(missing_ok=True)


def main():
    refs = ROOT / 'references/mineru'
    lock_path = refs / 'runtime-lock.json'
    lock = load_lock(lock_path)
    source = ROOT / '.runtime/mineru-artifacts'
    verify_sources(source, lock['artifacts'])
    release = ROOT / 'releases/mineru'
    release.mkdir(parents=True, exist_ok=True)
    generated = ROOT / '.runtime/mineru-maintenance/bundle-files'
    generated.mkdir(parents=True, exist_ok=True)
    lock_sha = hashlib.sha256(lock_path.read_bytes()).hexdigest()
    script = (ROOT / 'tools/mineru/install.ps1').read_text('utf-8').replace('__LOCK_SHA256__', lock_sha)
    (generated / 'Install.ps1').write_text(script, 'utf-8-sig')
    (generated / 'Install.cmd').write_text('@echo off\r\npowershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0Install.ps1"\r\npause\r\n', 'ascii')
    members = [('.runtime/mineru-artifacts/' + a['path'], source / a['path']) for a in lock['artifacts']]
    members += [(p.relative_to(ROOT).as_posix(), p) for p in refs.rglob('*') if p.is_file() and p.name != 'offline-bundle.json']
    members += [('tools/mineru/' + name, ROOT / 'tools/mineru' / name) for name in ('prepare.py', 'integrity.py', 'probe.py', 'model_policy.py')]
    members += [('Install.ps1', generated / 'Install.ps1'), ('Install.cmd', generated / 'Install.cmd'),
                ('README.md', refs / 'README.md'), ('python-core/requirements-mineru.lock', ROOT / 'python-core/requirements-mineru.lock')]
    output = release / 'mineru-3.4.5-vlm-cpu-win-x64-offline.zip'
    entries = build_archive(output, members)
    with output.open('rb') as stream:
        sha = hashlib.file_digest(stream, 'sha256').hexdigest()
    record = {'schemaVersion': 1, 'file': output.relative_to(ROOT).as_posix(), 'bytes': output.stat().st_size,
              'sha256': sha, 'lockSha256': lock_sha, 'entries': entries,
              'scope': 'Self-contained Python/dependency/model installer; product OCR adapter is T04.2'}
    (refs / 'offline-bundle.json').write_text(json.dumps(record, indent=2) + '\n', 'utf-8')
    (release / (output.name + '.sha256')).write_text(sha + '  ' + output.name + '\n', 'ascii')
    print(json.dumps({key: record[key] for key in ('file', 'bytes', 'sha256')}))


if __name__ == '__main__':
    main()
