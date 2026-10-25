"""Read-only, byte-for-byte verification before removing local ZIP extractions."""
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
import zipfile


def digest(stream):
    result = hashlib.sha256()
    for chunk in iter(lambda: stream.read(1024 * 1024), b''):
        result.update(chunk)
    return result.hexdigest()


def verify(root, directory, archive, prefix):
    root, directory, archive = map(lambda p: Path(p).resolve(), (root, directory, archive))
    if root not in directory.parents or directory == root or archive.is_relative_to(directory):
        raise ValueError('Unsafe deletion boundary')
    tracked = subprocess.check_output(['git', 'ls-files', '-z', '--', directory.relative_to(root).as_posix()], cwd=root)
    if tracked:
        raise ValueError('Extraction contains tracked files')
    actual = set()
    for current, dirs, files in os.walk(directory, followlinks=False):
        for name in dirs + files:
            path = Path(current) / name
            if path.is_symlink() or path.stat(follow_symlinks=False).st_file_attributes & 1024:
                raise ValueError('Reparse point in extraction')
        actual.update((Path(current) / name).relative_to(directory).as_posix() for name in files)
    expected, total = set(), 0
    with zipfile.ZipFile(archive) as source:
        for info in source.infolist():
            if info.is_dir():
                continue
            if not info.filename.startswith(prefix):
                raise ValueError('Unexpected ZIP prefix')
            name = info.filename[len(prefix):]
            parts = name.split('/')
            if not name or any(part in ('', '.', '..') for part in parts) or ':' in name or '\\' in name:
                raise ValueError('Unsafe ZIP path')
            if name in expected:
                raise ValueError('Duplicate ZIP path')
            expected.add(name)
            target = directory.joinpath(*parts)
            if not target.is_file() or target.stat().st_size != info.file_size:
                raise ValueError('Missing file or size mismatch: ' + name)
            with source.open(info) as packed, target.open('rb') as unpacked:
                if digest(packed) != digest(unpacked):
                    raise ValueError('Content mismatch: ' + name)
            total += info.file_size
    if actual != expected or not actual:
        raise ValueError('Extra files or empty extraction')
    with archive.open('rb') as stream:
        archive_hash = digest(stream)
    return dict(directory=str(directory), archive=str(archive), archiveSha256=archive_hash,
                verifiedFiles=len(actual), verifiedBytes=total)


if __name__ == '__main__':
    root = Path(__file__).resolve().parents[2]
    base = root / 'releases' / 'portable'
    pairs = [('WB07-MINIMAL-20261023', 'WB07-MINIMAL-20261023.zip', 'WB07-MINIMAL-20261023/'),
             ('WB08-UI-20261023', 'WB08-UI-20261023-software-only.zip', '')]
    results = []
    for directory, archive, prefix in pairs:
        results.append(verify(root, base / directory, base / archive, prefix))
        print(json.dumps(results[-1], ensure_ascii=True), flush=True)
    Path(sys.argv[1]).write_text(json.dumps(results, ensure_ascii=False, indent=2), encoding='utf-8')
