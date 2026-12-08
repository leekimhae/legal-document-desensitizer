"""Strict passive codecs for Main-bound v2 snapshots. No filesystem election."""
import hashlib

from ..publication_limits import MAX_ENTRIES, MAX_FILE_BYTES, MAX_MANIFEST_BYTES
import json
import re
import uuid

PROTOCOL = 'wb05-activation-v2'
PUBLICATION_VERSION = 'wb05-publication-v2'
RESOURCES = ('policy', 'scan', 'resolve', 'mapping', 'region', 'preview-confirmation')
ACTIONS = {'policy.set': 'policy', 'scan.run': 'scan', 'resolve.run': 'resolve',
           'resolve.decide': 'resolve', 'vault.seal': 'mapping', 'region.render': 'region',
           'review.confirm-preview': 'preview-confirmation'}


class PublicationV2Error(ValueError):
    pass


def _refuse():
    raise PublicationV2Error('INVALID_V2_SNAPSHOT')


def canonical_bytes(value):
    def check(item, depth=0):
        if depth > 12:
            _refuse()
        if item is None or type(item) in (bool, str):
            return
        if type(item) is int and abs(item) <= 9007199254740991:
            return
        if type(item) is list:
            for child in item:
                check(child, depth + 1)
            return
        if type(item) is dict and all(type(key) is str for key in item):
            for child in item.values():
                check(child, depth + 1)
            return
        _refuse()
    try:
        check(value)
        return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(',', ':')).encode('utf-8')
    except (ValueError, TypeError, UnicodeError, RecursionError):
        _refuse()


def _pairs(rows):
    result = {}
    for key, value in rows:
        if key in result:
            _refuse()
        result[key] = value
    return result


def _load(raw, limit):
    try:
        if type(raw) is not bytes or not 0 < len(raw) <= limit:
            _refuse()
        value = json.loads(raw.decode('utf-8'), object_pairs_hook=_pairs)
        if canonical_bytes(value) != raw:
            _refuse()
        return value
    except (ValueError, TypeError, UnicodeError, RecursionError):
        _refuse()


def _keys(value, keys):
    if type(value) is not dict or set(value) != set(keys):
        _refuse()


def _id(value):
    try:
        if type(value) is not str or str(uuid.UUID(value)) != value:
            _refuse()
        parsed = uuid.UUID(value)
        if parsed.int not in (0, (1 << 128) - 1) and (parsed.variant != uuid.RFC_4122 or not 1 <= parsed.version <= 8):
            _refuse()
    except (ValueError, TypeError, AttributeError):
        _refuse()


def _digest(value):
    if type(value) is not str or not re.fullmatch('[a-f0-9]{64}', value):
        _refuse()


def _number(value, maximum, minimum=0):
    if type(value) is not int or not minimum <= value <= maximum:
        _refuse()


def _release(value):
    from .atomic_release import _checked_release_id, AtomicReleaseError
    try:
        _checked_release_id(value)
    except (ValueError, TypeError, AtomicReleaseError):
        _refuse()


def parse_format(raw):
    value = _load(raw, 4096)
    _keys(value, ('schemaVersion', 'protocol', 'workspaceId', 'epochId', 'rootRole', 'resourceKeys'))
    if type(value['schemaVersion']) is not int or value['schemaVersion'] != 2 or value['protocol'] != PROTOCOL:
        _refuse()
    _id(value['workspaceId']); _id(value['epochId'])
    expected = list(RESOURCES) if value['rootRole'] == 'case' else ['publication'] if value['rootRole'] == 'publication' else None
    if expected is None or value['resourceKeys'] != expected:
        _refuse()
    return value


def parse_activation(raw):
    value = _load(raw, 4096)
    _keys(value, ('schemaVersion', 'protocol', 'workspaceId', 'epochId', 'resourceKey', 'sequence',
                  'predecessorDigest', 'operationId', 'tokenDigest', 'requestDigest', 'object'))
    if type(value['schemaVersion']) is not int or value['schemaVersion'] != 2 or value['protocol'] != PROTOCOL:
        _refuse()
    for key in ('workspaceId', 'epochId', 'operationId'):
        _id(value[key])
    for key in ('predecessorDigest', 'tokenDigest', 'requestDigest'):
        _digest(value[key])
    _number(value['sequence'], 4096, 1)
    obj = value['object']
    if type(obj) is not dict:
        _refuse()
    if obj.get('kind') == 'publication':
        _keys(obj, ('kind', 'releaseId', 'manifestSha256', 'contentDigest', 'entryCount', 'byteCount', 'sourcePlanDigest'))
        if value['resourceKey'] != 'publication':
            _refuse()
        _release(obj['releaseId']); _number(obj['entryCount'], MAX_ENTRIES); _number(obj['byteCount'], MAX_ENTRIES * MAX_FILE_BYTES)
        for key in ('manifestSha256', 'contentDigest', 'sourcePlanDigest'):
            _digest(obj[key])
    elif obj.get('kind') == 'container':
        _keys(obj, ('kind', 'generationId', 'bytes', 'sha256', 'containerAction'))
        if type(obj['containerAction']) is not str or ACTIONS.get(obj['containerAction']) != value['resourceKey']:
            _refuse()
        _id(obj['generationId']); _number(obj['bytes'], 1048576); _digest(obj['sha256'])
    else:
        _refuse()
    return value


def parse_manifest(raw):
    value = _load(raw, MAX_MANIFEST_BYTES)
    _keys(value, ('schemaVersion', 'releaseVersion', 'workspaceId', 'epochId', 'releaseId',
                  'entries', 'counts', 'contentDigest', 'provenance'))
    if type(value['schemaVersion']) is not int or value['schemaVersion'] != 2 or value['releaseVersion'] != PUBLICATION_VERSION:
        _refuse()
    _id(value['workspaceId']); _id(value['epochId']); _release(value['releaseId'])
    entries = value['entries']
    if type(entries) is not list or not 2 <= len(entries) <= MAX_ENTRIES:
        _refuse()
    paths, aliases, total = [], set(), 0
    for entry in entries:
        _keys(entry, ('path', 'byteSize', 'digest'))
        _number(entry['byteSize'], MAX_FILE_BYTES); _digest(entry['digest']); total += entry['byteSize']
        path = entry['path']
        if type(path) is not str:
            _refuse()
        parts = path.split('/')
        if len(parts) == 1:
            if path not in ('案件材料索引.md', 'safety-report.json'):
                _refuse()
        elif len(parts) == 2:
            placement = {'documents': '.md', 'tables': '.json', 'assets': '.png'}
            folded = re.sub('[A-Z]', lambda m: m[0].lower(), parts[0])
            suffix = '.' + parts[1].rsplit('.', 1)[-1].lower() if '.' in parts[1] else ''
            if placement.get(folded) != suffix or any(part in ('', '.', '..') or part.strip() != part for part in parts):
                _refuse()
        else:
            _refuse()
        alias = re.sub('[A-Z]', lambda m: m[0].lower(), path)
        if alias in aliases:
            _refuse()
        aliases.add(alias); paths.append(path)
    if paths != sorted(paths, key=lambda path: path.encode('utf-8')) or not {'案件材料索引.md', 'safety-report.json'}.issubset(paths):
        _refuse()
    _keys(value['counts'], ('entryCount', 'byteCount'))
    _number(value['counts']['entryCount'], MAX_ENTRIES); _number(value['counts']['byteCount'], MAX_ENTRIES * MAX_FILE_BYTES)
    if value['counts'] != {'entryCount': len(entries), 'byteCount': total}:
        _refuse()
    _digest(value['contentDigest'])
    if value['contentDigest'] != hashlib.sha256(canonical_bytes(entries)).hexdigest():
        _refuse()
    _keys(value['provenance'], ('sourcePlanDigest', 'indexDigest', 'reportDigest'))
    for digest in value['provenance'].values():
        _digest(digest)
    return value
