"""Restore one missing locked developer runtime from the approved build-04 tree."""
import datetime
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import stat
import sys
import time
import traceback


ROOT = Path.cwd().resolve()
HERE = Path(__file__).resolve().parent
SOURCE = ROOT / '.task-work/paddle-build/paddle-20261115-04/source/.runtime/markitdown-0.1.7'
DESTINATION = ROOT / '.runtime/markitdown-0.1.7'
LOCK = ROOT / 'references/markitdown/runtime-lock.json'
REPORT = HERE / 'markitdown-runtime-restoration.json'
START = time.time()
report = dict(state='VALIDATING_SOURCE', startedAt=datetime.datetime.now().astimezone().isoformat(),
              workspace=str(ROOT), source=str(SOURCE), destination=str(DESTINATION), lock=str(LOCK),
              overwriteAllowed=False, sourceModified=False, destinationCreated=False,
              modelOrPaddleChanges=False, downloadedOrInstalled=False)


def save():
    report['elapsedSeconds'] = time.time() - START
    REPORT.write_text(json.dumps(report, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')


def fail(message):
    raise RuntimeError(message)


def safe_node(path, directory):
    info = path.lstat()
    if stat.S_ISLNK(info.st_mode) or getattr(info, 'st_file_attributes', 0) & 0x400:
        fail('link/reparse point refused: ' + str(path))
    if directory:
        if not stat.S_ISDIR(info.st_mode):
            fail('directory required: ' + str(path))
    elif not stat.S_ISREG(info.st_mode) or info.st_nlink != 1:
        fail('non-regular or hardlinked file refused: ' + str(path))
    return info


def identity(info):
    return info.st_dev, info.st_ino, info.st_size, info.st_mtime_ns


def confined(path, boundary):
    if not path.resolve().is_relative_to(boundary.resolve()):
        fail('path outside approved boundary: ' + str(path))


def digest(path):
    with path.open('rb') as handle:
        return hashlib.file_digest(handle, 'sha256').hexdigest()


try:
    for path in (HERE, SOURCE, DESTINATION.parent, LOCK):
        confined(path, ROOT)
    for path in (SOURCE.parent, SOURCE, DESTINATION.parent):
        safe_node(path, True)
    if os.path.lexists(DESTINATION):
        fail('destination already exists; no overwrite or merge permitted')
    lock_bytes = LOCK.read_bytes()
    lock = json.loads(lock_bytes)
    if (lock['schemaVersion'], lock['python'], lock['platform'], lock['markitdown']) != (
            1, '3.12.10', 'win_amd64', '0.1.7'):
        fail('unexpected runtime lock identity')
    entries = lock['files']
    if len(entries) != 4211:
        fail('expected exactly 4211 locked files')
    expected = {}
    expected_directories = set()
    for entry in entries:
        name = entry['path']
        parsed = PurePosixPath(name)
        if (parsed.is_absolute() or '\\' in name or ':' in name
                or any(part in ('', '.', '..') for part in name.split('/'))):
            fail('invalid locked relative path: ' + name)
        if name.casefold() in {value.casefold() for value in expected}:
            fail('duplicate locked path: ' + name)
        expected[name] = entry
        expected_directories.update(str(parent) for parent in parsed.parents if str(parent) != '.')
    found = set()
    found_directories = set()
    source_identity = {}
    for current, directories, files in os.walk(SOURCE, followlinks=False):
        current = Path(current)
        safe_node(current, True)
        for name in directories:
            path = current / name
            safe_node(path, True)
            found_directories.add(path.relative_to(SOURCE).as_posix())
        for name in files:
            path = current / name
            relative = path.relative_to(SOURCE).as_posix()
            info = safe_node(path, False)
            confined(path, SOURCE)
            found.add(relative)
            source_identity[relative] = identity(info)
    if found != set(expected) or found_directories != expected_directories:
        fail('source tree differs from lock: missing=%r extra=%r missingDirs=%r extraDirs=%r' % (
            sorted(set(expected) - found), sorted(found - set(expected)),
            sorted(expected_directories - found_directories), sorted(found_directories - expected_directories)))
    report.update(lockSha256=hashlib.sha256(lock_bytes).hexdigest(), expectedFileCount=len(entries),
                  totalBytes=sum(entry['bytes'] for entry in entries), sourceDirectoryCount=len(found_directories),
                  sourceNoLinks=True, sourceVerifiedFiles=0)
    save()
    verified = []
    for index, (relative, entry) in enumerate(sorted(expected.items()), 1):
        path = SOURCE / relative
        info = safe_node(path, False)
        if identity(info) != source_identity[relative] or info.st_size != entry['bytes'] or digest(path) != entry['sha256']:
            fail('source digest/size/identity mismatch: ' + relative)
        verified.append(dict(path=relative, bytes=entry['bytes'], sha256=entry['sha256']))
        if index % 500 == 0:
            report['sourceVerifiedFiles'] = index
            save()
    report.update(sourceVerifiedFiles=len(verified), sourceVerifiedAgainstCurrentLock=True,
                  sourceFilesSha256=hashlib.sha256(json.dumps(verified, separators=(',', ':'), ensure_ascii=False).encode()).hexdigest(),
                  state='COPYING_CREATE_NEW', copiedFiles=0)
    save()
    if os.path.lexists(DESTINATION):
        fail('destination appeared after source verification; no overwrite permitted')
    DESTINATION.mkdir(exist_ok=False)
    report['destinationCreated'] = True
    for relative in sorted(expected_directories, key=lambda value: (value.count('/'), value)):
        path = DESTINATION / relative
        confined(path, DESTINATION)
        path.mkdir(exist_ok=False)
        safe_node(path, True)
    for index, entry in enumerate(verified, 1):
        relative = entry['path']
        source = SOURCE / relative
        target = DESTINATION / relative
        confined(source, SOURCE)
        confined(target, DESTINATION)
        safe_node(target.parent, True)
        info = safe_node(source, False)
        if identity(info) != source_identity[relative]:
            fail('source changed before copy: ' + relative)
        copied_digest = hashlib.sha256()
        copied_bytes = 0
        with source.open('rb') as reader:
            if identity(os.fstat(reader.fileno())) != source_identity[relative]:
                fail('source handle identity changed: ' + relative)
            with target.open('xb') as writer:
                for block in iter(lambda: reader.read(1024 * 1024), b''):
                    writer.write(block)
                    copied_digest.update(block)
                    copied_bytes += len(block)
            if identity(os.fstat(reader.fileno())) != source_identity[relative]:
                fail('source changed during copy: ' + relative)
        if copied_bytes != entry['bytes'] or copied_digest.hexdigest() != entry['sha256']:
            fail('copy content mismatch: ' + relative)
        destination_info = safe_node(target, False)
        if destination_info.st_size != entry['bytes'] or digest(target) != entry['sha256']:
            fail('destination validation failed: ' + relative)
        if index % 500 == 0:
            report['copiedFiles'] = index
            save()
    report.update(copiedFiles=len(verified), destinationVerifiedFiles=len(verified),
                  destinationFilesSha256=report['sourceFilesSha256'], destinationNoLinks=True,
                  state='PASS', verifiedFiles=verified,
                  completedAt=datetime.datetime.now().astimezone().isoformat())
    save()
    print(json.dumps({key: value for key, value in report.items() if key != 'verifiedFiles'}, ensure_ascii=True))
except BaseException:
    report.update(state='FAIL_STOPPED_NO_CLEANUP', exception=traceback.format_exc(),
                  destinationExists=os.path.lexists(DESTINATION))
    save()
    print(json.dumps({key: value for key, value in report.items() if key != 'verifiedFiles'}, ensure_ascii=True))
    sys.exit(1)
