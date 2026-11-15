"""Restore only pinned wheel bytes from the existing audited local offline ZIP."""
import datetime
import hashlib
import json
import os
from pathlib import Path
import re
import stat
import sys
import time
import traceback
from urllib.parse import urlsplit
import zipfile

ROOT = Path.cwd().resolve()
HERE = Path(__file__).resolve().parent
DESTINATION = ROOT / '.runtime/markitdown-wheelhouse'
REPORT = HERE / 'markitdown-wheelhouse-restoration.json'
started = time.time()
report = dict(state='VALIDATING_LOCAL_SOURCE', networkUsed=False, downloaded=False,
              pipOrInstallUsed=False, overwriteAllowed=False, destinationCreated=False,
              destination=str(DESTINATION), modelOrProductChanges=False)


def save():
    report['elapsedSeconds'] = time.time() - started
    REPORT.write_text(json.dumps(report, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')


def require(condition, message):
    if not condition:
        raise RuntimeError(message)


def plain(path, directory=False):
    info = path.lstat()
    require(not stat.S_ISLNK(info.st_mode) and not getattr(info, 'st_file_attributes', 0) & 0x400,
            'link or reparse point refused: ' + str(path))
    require(stat.S_ISDIR(info.st_mode) if directory else stat.S_ISREG(info.st_mode) and info.st_nlink == 1,
            'unexpected file type or hardlink: ' + str(path))
    return info


try:
    require(HERE.is_relative_to(ROOT) and DESTINATION.is_relative_to(ROOT), 'outside workspace')
    plain(DESTINATION.parent, True)
    require(not os.path.lexists(DESTINATION), 'destination exists; no overwrite or merge allowed')
    lock_path = ROOT / 'references/markitdown/runtime-lock.json'
    manifest_path = ROOT / 'references/markitdown/offline-bundle.json'
    review_path = ROOT / 'references/markitdown/vulnerability-review.json'
    lock_bytes, manifest_bytes, review_bytes = (path.read_bytes() for path in (lock_path, manifest_path, review_path))
    lock, manifest, review = (json.loads(value) for value in (lock_bytes, manifest_bytes, review_bytes))
    require((lock['python'], lock['platform'], lock['markitdown']) == ('3.12.10', 'win_amd64', '0.1.7'),
            'unexpected locked runtime version')
    require(len(lock['artifacts']) == 35 and review['status'] == 'no-known-advisories'
            and len(review['packages']) == 35, 'review not closed for 35 artifacts')
    normalize = lambda value: re.sub(r'[-_.]+', '-', value).lower()
    audits = {(normalize(value['name']), value['version']): value for value in review['packages']}
    require(len(audits) == 35, 'duplicate audit identities')
    for artifact in lock['artifacts']:
        name = artifact['filename']
        require(Path(name).name == name and '/' not in name and '\\' not in name and ':' not in name
                and name.endswith('.whl'), 'invalid wheel basename')
        url = urlsplit(artifact['url'])
        require(url.scheme == 'https' and url.netloc == 'files.pythonhosted.org'
                and not url.query and not url.fragment and url.path.endswith('/' + name),
                'unapproved wheel URL')
        require(re.fullmatch('[a-f0-9]{64}', artifact['sha256']) is not None and artifact['bytes'] > 0,
                'missing pinned wheel hash or size')
        audit = audits.get((normalize(artifact['name']), artifact['version']))
        require(audit is not None and audit['vulnerabilities'] == []
                and audit['source'] == artifact['metadataUrl']
                and artifact['metadataUrl'].startswith('https://pypi.org/pypi/')
                and re.fullmatch('[a-f0-9]{64}', audit['metadataSha256']) is not None,
                'artifact review identity mismatch')
    source = ROOT / manifest['file']
    require(source.resolve().is_relative_to(ROOT), 'source outside workspace')
    info = plain(source)
    require(info.st_size == manifest['bytes'], 'local ZIP size mismatch')
    with source.open('rb') as handle:
        source_sha256 = hashlib.file_digest(handle, 'sha256').hexdigest()
    require(source_sha256 == manifest['sha256'], 'local ZIP SHA mismatch')
    declared = {entry['path']: entry for entry in manifest['entries']}
    require(len(declared) == len(manifest['entries']), 'duplicate bundle entries')
    payloads = []
    with zipfile.ZipFile(source) as archive:
        require(len(archive.namelist()) == len(set(archive.namelist()))
                and set(archive.namelist()) == set(declared), 'archive member set mismatch')
        for member in archive.infolist():
            require(not member.is_dir() and stat.S_IFMT(member.external_attr >> 16) != stat.S_IFLNK,
                    'archive directory or link refused')
        for artifact in lock['artifacts']:
            member_name = '.runtime/markitdown-wheelhouse/' + artifact['filename']
            entry = declared[member_name]
            require(entry['bytes'] == artifact['bytes'] and entry['sha256'] == artifact['sha256'],
                    'bundle and current lock differ')
            data = archive.read(member_name)
            require(len(data) == artifact['bytes'] and hashlib.sha256(data).hexdigest() == artifact['sha256'],
                    'wheel bytes differ from current lock')
            payloads.append((artifact, data))
    report.update(source=str(source), sourceBytes=info.st_size, sourceSha256=source_sha256,
                  lockSha256=hashlib.sha256(lock_bytes).hexdigest(),
                  offlineManifestSha256=hashlib.sha256(manifest_bytes).hexdigest(),
                  reviewSha256=hashlib.sha256(review_bytes).hexdigest(), reviewDate=review['reviewDate'],
                  reviewLimitation=review['limitation'], sourceValidatedWheels=35,
                  totalWheelBytes=sum(artifact['bytes'] for artifact, _ in payloads),
                  state='COPYING_CREATE_NEW')
    save()
    require(not os.path.lexists(DESTINATION), 'destination appeared after verification')
    DESTINATION.mkdir(exist_ok=False)
    report['destinationCreated'] = True
    restored = []
    for artifact, data in payloads:
        target = DESTINATION / artifact['filename']
        require(target.parent.resolve() == DESTINATION.resolve(), 'target outside new wheelhouse')
        with target.open('xb') as output:
            output.write(data)
        destination_info = plain(target)
        with target.open('rb') as handle:
            destination_sha256 = hashlib.file_digest(handle, 'sha256').hexdigest()
        require(destination_info.st_size == artifact['bytes'] and destination_sha256 == artifact['sha256'],
                'destination verification failed')
        restored.append(dict(name=artifact['name'], version=artifact['version'], filename=artifact['filename'],
                             bytes=artifact['bytes'], sha256=destination_sha256, officialUrl=artifact['url']))
    report.update(state='PASS', restoredWheelCount=len(restored), destinationNoLinks=True,
                  wheels=restored, completedAt=datetime.datetime.now().astimezone().isoformat())
    save()
    print(json.dumps({key: value for key, value in report.items() if key != 'wheels'}, ensure_ascii=True))
except BaseException:
    report.update(state='FAIL_STOPPED_NO_CLEANUP', exception=traceback.format_exc(),
                  destinationExists=os.path.lexists(DESTINATION))
    save()
    print(json.dumps({key: value for key, value in report.items() if key != 'wheels'}, ensure_ascii=True))
    sys.exit(1)
