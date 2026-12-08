"""Pure v2 attestation adapter. Legacy signature pins and disk writers stay v1."""
import hashlib

from ..publication_limits import MAX_ENTRIES
import json
import re
import uuid

from . import publication_v2
from ..sensitive import signature

RECORD_VERSION = 'release-signature-v2'
BINDING_KEYS = ('workspaceId', 'epochId', 'headDigest', 'sourcePlanDigest')


def _binding(value):
    try:
        if type(value) is not dict or set(value) != set(BINDING_KEYS):
            raise ValueError()
        for key in ('workspaceId', 'epochId'):
            if type(value[key]) is not str or str(uuid.UUID(value[key])) != value[key]:
                raise ValueError()
        for key in ('headDigest', 'sourcePlanDigest'):
            if type(value[key]) is not str or not re.fullmatch('[a-f0-9]{64}', value[key]):
                raise ValueError()
        return dict(value)
    except (ValueError, TypeError, AttributeError):
        raise signature.SignatureError('SENSITIVE_SIGN_INPUT_INVALID') from None


def record_from_snapshot(raw, report, readings, reviewer, signed_at, correlation_id, binding, recognition_version=None):
    context = _binding(binding)
    try:
        manifest = publication_v2.parse_manifest(raw)
        if any(manifest[key] != context[key] for key in ('workspaceId', 'epochId')) \
                or manifest['provenance']['sourcePlanDigest'] != context['sourcePlanDigest']:
            raise ValueError()
    except (ValueError, TypeError, KeyError):
        raise signature.SignatureError('SENSITIVE_SIGN_MANIFEST_INVALID') from None
    # Reuse the existing report/reviewer/material semantic judge, then attest
    # the actual strict v2 bytes and activation binding with the same algorithm.
    projection = {key: value for key, value in manifest.items()
                  if key not in ('workspaceId', 'epochId')}
    projection.update(schemaVersion=1, releaseVersion='atomic-release-v1')
    document, screen = signature.record_from_snapshot(publication_v2.canonical_bytes(projection),
        report, readings, reviewer, signed_at, correlation_id, recognition_version=recognition_version)
    document.update(recordVersion=RECORD_VERSION, manifestDigest=hashlib.sha256(raw).hexdigest(),
                    **context)
    document.pop('recordDigest')
    document['recordDigest'] = signature.digest(document)
    return checked_record(document), screen


def checked_record(document):
    if type(document) is not dict:
        raise signature.SignatureError()
    if document.get('recordVersion') == signature.RECORD_VERSION:
        return signature._checked_record(document)
    if document.get('recordVersion') != RECORD_VERSION \
            or set(document) != set(signature.RECORD_KEYS) | {'recordDigest'} | set(BINDING_KEYS):
        raise signature.SignatureError()
    context = _binding({key: document[key] for key in BINDING_KEYS})
    if type(document['materialCount']) is not int or not 2 <= document['materialCount'] <= MAX_ENTRIES:
        raise signature.SignatureError()
    legacy = {key: value for key, value in document.items() if key not in context}
    legacy.update(recordVersion=signature.RECORD_VERSION)
    legacy.pop('recordDigest')
    legacy['recordDigest'] = signature.digest(legacy)
    signature._checked_record(legacy)
    content = {key: value for key, value in document.items() if key != 'recordDigest'}
    if document['recordDigest'] != signature.digest(content):
        raise signature.SignatureError()
    return dict(document)


def _key(record):
    if record['recordVersion'] == RECORD_VERSION:
        return (RECORD_VERSION, record['workspaceId'], record['epochId'], record['headDigest'])
    return (signature.RECORD_VERSION, record['releaseId'])


def prepare_append(records, ledger_bytes):
    if not isinstance(records, (list, tuple)) or not records:
        raise signature.SignatureError()
    payloads = [checked_record(record) for record in records]
    incoming = [_key(record) for record in payloads]
    if len(set(incoming)) != len(incoming):
        raise signature.SignatureError('SENSITIVE_SIGN_ALREADY_SIGNED')
    existing = []
    if ledger_bytes is not None:
        if type(ledger_bytes) is bytes and ledger_bytes and not ledger_bytes.endswith(b'\n'):
            raise signature.SignatureError('SENSITIVE_SIGN_LEDGER_TRUNCATED')
        try:
            if type(ledger_bytes) is not bytes:
                raise ValueError()
            existing = [checked_record(json.loads(line, object_pairs_hook=signature._unique_object))
                        for line in ledger_bytes.decode('utf-8').splitlines()]
            if len({_key(record) for record in existing}) != len(existing):
                raise ValueError()
        except (ValueError, TypeError, RecursionError, signature.SignatureError):
            raise signature.SignatureError('SENSITIVE_SIGN_LEDGER_INVALID') from None
    if set(incoming) & {_key(record) for record in existing}:
        raise signature.SignatureError('SENSITIVE_SIGN_ALREADY_SIGNED')
    return {'line': ''.join(json.dumps(record, ensure_ascii=False, sort_keys=True) + '\n'
                            for record in payloads), 'count': len(payloads)}


def contract():
    return {'schemaVersion': 2, 'recordVersion': RECORD_VERSION,
            'digestAlgorithm': 'sha256-first-32-hex',
            'recordFields': sorted(set(signature.RECORD_KEYS) | {'recordDigest'} | set(BINDING_KEYS)),
            'bindingFields': sorted(BINDING_KEYS), 'maxMaterials': MAX_ENTRIES,
            'uniquenessFields': ['workspaceId', 'epochId', 'headDigest']}
