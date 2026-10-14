"""Bounded, static-only archival of the exact WB-08 received IR ZIP."""
from hashlib import sha256
from io import BytesIO
import json
from pathlib import Path
import re
import stat
from zipfile import ZipFile, ZIP_STORED, ZIP_DEFLATED

ROOT = Path(__file__).resolve().parent
SOURCE = Path('C:/Users/29628/Desktop/最新1')
PREFIX = '02_解析中间产物/'
GUID = re.compile(r'^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$')
LEAVES = {'route.json', 'pdf-sample.json', 'mineru-request.json', 'ocr.json', 'ocr-complete.json', 'document.md'}
PAGE_LEAVES = {'pages/page-0001.png', 'pages/page-0002.png'}
MAX_ARCHIVE = 1024 * 1024
MAX_MEMBERS = 128
MAX_MEMBER = 64 * 1024
MAX_TOTAL = 256 * 1024
FIXED_ZIP = ('02_解析中间产物.zip', 70529, 'a176d3fd61d71d1e8135e2d58afdabb706c71f186b176068f54815135a0f5304')
FIXED_IMAGE = ('微信图片_20261014134306_821_2.png', 414363, 'f967dd11b5fab1e42d63b19ae3402864b25ae36dde05a0082b2548e2866fdaf3')


def digest(raw):
    return sha256(raw).hexdigest()


def plain_path(path):
    """Reject symlinks/junctions in any existing ancestor of owned outputs."""
    current = path.absolute()
    while True:
        if current.exists() or current.is_symlink():
            info = current.lstat()
            if stat.S_ISLNK(info.st_mode) or getattr(info, 'st_file_attributes', 0) & 0x400:
                raise ValueError('REPARSE_OR_LINK')
        if current == current.parent:
            break
        current = current.parent


def logical_member(info):
    # This received Windows ZIP declared CP437 (flags 0) but used CP936 bytes.
    if info.flag_bits & 1:
        raise ValueError('ENCRYPTED')
    if info.flag_bits not in (0, 0x800):
        raise ValueError('UNAPPROVED_FLAGS')
    logical = info.filename if info.flag_bits & 0x800 else info.filename.encode('cp437').decode('cp936')
    if '\x00' in info.orig_filename or '\x00' in logical or '\\' in logical or ':' in logical:
        raise ValueError('UNSAFE_NAME')
    if not logical.startswith(PREFIX):
        raise ValueError('UNEXPECTED_PREFIX')
    relative = logical[len(PREFIX):]
    if relative.startswith('/') or any(part in ('', '.', '..') for part in relative.rstrip('/').split('/')):
        raise ValueError('UNSAFE_SEGMENT')
    parts = relative.rstrip('/').split('/')
    if not GUID.fullmatch(parts[0]):
        raise ValueError('UNAPPROVED_GUID')
    directory = logical.endswith('/')
    if directory:
        if len(parts) == 1:
            pass
        elif len(parts) == 2 and parts[1] in ('pages', 'crops'):
            pass
        else:
            raise ValueError('UNAPPROVED_DIRECTORY')
        if info.file_size != 0:
            raise ValueError('NONEMPTY_DIRECTORY')
    elif len(parts) == 2 and parts[1] in LEAVES:
        pass
    elif len(parts) == 3 and '/'.join(parts[1:]) in PAGE_LEAVES:
        pass
    else:
        raise ValueError('UNAPPROVED_FILE')
    mode = info.external_attr >> 16
    filetype = stat.S_IFMT(mode)
    if filetype not in (0, stat.S_IFDIR if directory else stat.S_IFREG):
        raise ValueError('LINK_OR_SPECIAL_MEMBER')
    if info.external_attr & 0x10 and not directory:
        raise ValueError('MISMATCHED_DIRECTORY_ATTRIBUTE')
    if info.compress_type not in (ZIP_STORED, ZIP_DEFLATED):
        raise ValueError('UNAPPROVED_COMPRESSION')
    if info.file_size > MAX_MEMBER or info.file_size < 0 or info.compress_size < 0:
        raise ValueError('MEMBER_BUDGET')
    return logical, relative, directory


def inspect_zip(raw):
    if len(raw) > MAX_ARCHIVE:
        raise ValueError('ARCHIVE_BUDGET')
    result, names, total = [], set(), 0
    with ZipFile(BytesIO(raw)) as archive:
        infos = archive.infolist()
        if len(infos) > MAX_MEMBERS:
            raise ValueError('MEMBER_COUNT_BUDGET')
        for info in infos:
            logical, relative, directory = logical_member(info)
            key = logical.rstrip('/').casefold()
            if key in names:
                raise ValueError('DUPLICATE_CASE_INSENSITIVE_NAME')
            names.add(key)
            total += info.file_size
            if total > MAX_TOTAL:
                raise ValueError('TOTAL_BUDGET')
            # ZipFile.read verifies each member CRC; length is checked separately.
            data = archive.read(info)
            if len(data) != info.file_size:
                raise ValueError('MEMBER_LENGTH')
            result.append(({
                'originalName': info.filename,
                'logicalName': logical,
                'relativePath': relative,
                'directory': directory,
                'flags': info.flag_bits,
                'crc32': f'{info.CRC:08x}',
                'bytes': info.file_size,
                'compressedBytes': info.compress_size,
                'sha256': digest(data),
                'extractedPath': 'members/' + relative,
            }, data))
    return result, total


def fixed_source(spec):
    name, expected_bytes, expected_sha = spec
    path = SOURCE / name
    plain_path(path)
    if path.stat().st_size != expected_bytes:
        raise ValueError('FIXED_SOURCE_LENGTH')
    data = path.read_bytes()
    if digest(data) != expected_sha:
        raise ValueError('FIXED_SOURCE_DIGEST')
    return data


def write_exact(path, raw):
    plain_path(path)
    # Every destination must remain inside this new archival directory.
    if ROOT not in path.resolve().parents:
        raise ValueError('OUTPUT_OUTSIDE_ROOT')
    path.parent.mkdir(parents=True, exist_ok=True)
    if path.exists():
        if not path.is_file() or path.read_bytes() != raw:
            raise ValueError('EXISTING_OUTPUT_MISMATCH')
    else:
        with path.open('xb') as handle:
            handle.write(raw)


def main():
    archive_raw, image_raw = fixed_source(FIXED_ZIP), fixed_source(FIXED_IMAGE)
    inspected, total = inspect_zip(archive_raw)
    if len(inspected) != 49 or total != 80509 or any(row['flags'] != 0 for row, _ in inspected):
        raise ValueError('FIXED_ARCHIVE_CONTRACT')
    write_exact(ROOT / 'archive.zip', archive_raw)
    write_exact(ROOT / 'review-ui.png', image_raw)
    for row, data in inspected:
        destination = ROOT / row['extractedPath']
        plain_path(destination)
        if ROOT not in destination.resolve().parents:
            raise ValueError('MEMBER_OUTPUT_OUTSIDE_ROOT')
        if row['directory']:
            destination.mkdir(parents=True, exist_ok=True)
        else:
            write_exact(destination, data)
    manifest = {
        'schemaVersion': 1,
        'status': 'archive_members_verified_review_ui_blocked_pending_semantics_and_cleanup',
        'source': {'originalName': FIXED_ZIP[0], 'path': 'archive.zip', 'bytes': FIXED_ZIP[1], 'sha256': FIXED_ZIP[2]},
        'screenshot': {'originalName': FIXED_IMAGE[0], 'path': 'review-ui.png', 'bytes': FIXED_IMAGE[1], 'sha256': FIXED_IMAGE[2]},
        'archiveValidation': {
            'memberCount': len(inspected), 'totalUncompressedBytes': total,
            'regularFiles': sum(not row['directory'] for row, _ in inspected),
            'directories': sum(row['directory'] for row, _ in inspected),
            'nameInterpretation': 'flags=0: CP437 decoded representation re-encoded as CP437 then decoded strictly as CP936',
            'logicalPrefix': PREFIX, 'allMemberCrcVerified': True,
            'memberNamesAndStaticTypesAllowlisted': True,
            'membersExecuted': False,
            'budgets': {'archiveBytes': MAX_ARCHIVE, 'memberCount': MAX_MEMBERS, 'memberBytes': MAX_MEMBER, 'totalBytes': MAX_TOTAL},
        },
        'members': [row for row, _ in inspected],
        'reviewUiObservation': {
            'provenance': 'manual reading of original screenshot; no product request or console trace received here',
            'workspaceId': 'cfea0e20-aa31-4b06-967f-53afd1ff32bf',
            'caseLabel': 'WB08-混合材料验收', 'step': '律师复核',
            'errorCode': 'SENSITIVE_REVIEW_INPUT_INVALID',
            'displayedReason': '发现清单输入无效（回执版本不符或缺少必要字段），未生成清单。',
            'displayedPublicationGuard': '当前仅供查看：复核有效性校验尚未完成，暂不能据此发布。',
            'reviewListGenerated': False, 'scanTriggeredProven': False,
            'productBugConfirmed': False, 'requestIdentityVerified': False,
        },
        'scopeLimits': {
            'archiveStaticBytesVerified': True, 'textSemanticsVerified': False,
            'normalEntryVerified': False, 'cleanEnvironmentVerified': False,
            'offlineVerified': False, 'ownedProcessCleanupVerified': False,
            'globalCleanupVerified': False, 'fullJourneyPassed': False,
        },
        'gates': {'functionalAcceptance': False, 'formalAcceptance': False, 'distributionAllowed': False, 'productionReady': False, 'wb09HandoffReady': False},
    }
    write_exact(ROOT / 'manifest.json', (json.dumps(manifest, ensure_ascii=False, indent=2) + '\n').encode('utf-8'))
    print(json.dumps({'members': len(inspected), 'regularFiles': manifest['archiveValidation']['regularFiles'], 'bytes': total, 'crcVerified': True, 'manifest': 'manifest.json'}))


if __name__ == '__main__':
    main()
