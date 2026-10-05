"""The commit container: one closed shape every case write action lands in.

A case write action replaces a whole file - `03_实体与映射/mapping.json`,
`04_审计与恢复/scan/receipt.commit.json`, `04_审计与恢复/resolve/receipt.commit.json`
- and the same container describes all three.  It carries the four-element
binding that says *which* operation produced these bytes, plus the first result
as it was first handed out.

Two properties are worth stating where they are implemented rather than in a
comment somewhere else:

  * the container holds a self-check digest (`containerSha256`) computed over
    the container *without that key*, and it holds **no field describing its own
    whole file** - not a whole-file digest, not its own byte count.  A value
    that covers the file it lives in depends on itself, and an equation like
    that has no solution.  The whole-file digest and byte count exist, but they
    live in the ledger, which is a different file.
  * `payload` is the *inner* shape's own bytes, lifted verbatim.  For the
    mapping container that is the 12-field envelope `vault._checked_envelope`
    already pins; for the two receipts it is the receipt's own closed shape.
    The container is a wrapper, never a second definition of what it wraps.
"""
import hashlib
import json

CONTAINER_SCHEMA_VERSION = 1
CONTAINER_FIELDS = ('schemaVersion', 'action', 'operationId', 'requestDigest', 'inputDigest',
                    'preStateDigest', 'containerSha256', 'resultPayload', 'stableDigest', 'payload')
_HEX64 = frozenset('0123456789abcdef')


class ContainerError(Exception):
    """Named refusals, kept apart from the shapes this container wraps."""

    CODES = ('SENSITIVE_CONTAINER_INVALID', 'SENSITIVE_CONTAINER_PAYLOAD_INVALID')


def canonical(document):
    """The one spelling that gets hashed.  Same rule as `vault.canonical`."""
    return json.dumps(document, ensure_ascii=False, sort_keys=True,
                      separators=(',', ':')).encode('utf-8')


def _is_digest(value):
    return (isinstance(value, str) and len(value) == 64
            and all(character in _HEX64 for character in value))


def _is_uuid(value):
    if not isinstance(value, str) or len(value) != 36:
        return False
    pieces = value.split('-')
    if [len(piece) for piece in pieces] != [8, 4, 4, 4, 12]:
        return False
    return all(all(character in '0123456789abcdef' for character in piece) for piece in pieces)


def container_digest(container):
    """`sha256(canonical(container without containerSha256))`.

    Removing the key before hashing is the whole point: with it in, the digest
    would be a function of itself.
    """
    body = {key: value for key, value in container.items() if key != 'containerSha256'}
    return hashlib.sha256(canonical(body)).hexdigest()


def build(action, operation_id, request_digest, input_digest, pre_state_digest,
          result_payload, stable_digest, payload):
    """Assemble a container and fill in its self-check digest."""
    container = {'schemaVersion': CONTAINER_SCHEMA_VERSION, 'action': action,
                 'operationId': operation_id, 'requestDigest': request_digest,
                 'inputDigest': input_digest, 'preStateDigest': pre_state_digest,
                 'resultPayload': result_payload, 'stableDigest': stable_digest,
                 'payload': payload}
    container['containerSha256'] = container_digest(container)
    return container


def check(container):
    """V1: the container's own account of itself has to hold, with no ledger."""
    if not isinstance(container, dict) or set(container) != set(CONTAINER_FIELDS):
        raise ContainerError('SENSITIVE_CONTAINER_INVALID')
    if container['schemaVersion'] != CONTAINER_SCHEMA_VERSION:
        raise ContainerError('SENSITIVE_CONTAINER_INVALID')
    if not _is_uuid(container['operationId']):
        raise ContainerError('SENSITIVE_CONTAINER_INVALID')
    for key in ('requestDigest', 'inputDigest', 'stableDigest', 'containerSha256'):
        if not _is_digest(container[key]):
            raise ContainerError('SENSITIVE_CONTAINER_INVALID')
    # `preStateDigest` is the one nullable field: the first write of an action
    # has no predecessor, and inventing a digest for "nothing" would make a
    # first run and a wrong predecessor indistinguishable.
    if container['preStateDigest'] is not None and not _is_digest(container['preStateDigest']):
        raise ContainerError('SENSITIVE_CONTAINER_INVALID')
    if not isinstance(container['resultPayload'], dict) or not isinstance(container['payload'], dict):
        raise ContainerError('SENSITIVE_CONTAINER_INVALID')
    if container['containerSha256'] != container_digest(container):
        raise ContainerError('SENSITIVE_CONTAINER_INVALID')
    return container


def container_bytes(container):
    """The exact bytes to write: one canonical line, terminated by a single LF.

    Line endings are settled here and once.  The ledger's `intendedWriteDigest`,
    the on-disk `artifactDigest` and every read side see these same bytes, and
    nothing downstream normalises again - a second normalisation is what would
    let a digest computed over LF bytes agree with a file that carries CR.
    """
    check(container)
    return canonical(container) + b'\n'


def parse_container(text):
    """Read a container back, or refuse it as not being one."""
    if text is None:
        raise ContainerError('SENSITIVE_CONTAINER_INVALID')
    raw = text.encode('utf-8') if isinstance(text, str) else bytes(text)
    if raw.endswith(b'\n'):
        raw = raw[:-1]
    if b'\r' in raw or b'\n' in raw:
        raise ContainerError('SENSITIVE_CONTAINER_INVALID')
    try:
        container = json.loads(raw.decode('utf-8'))
    except (UnicodeDecodeError, ValueError):
        raise ContainerError('SENSITIVE_CONTAINER_INVALID') from None
    check(container)
    if raw != canonical(container):
        raise ContainerError('SENSITIVE_CONTAINER_INVALID')
    return container


def contract():
    """The cross-language pin for the container, for `contracts/sensitive/`."""
    return {'schemaVersion': CONTAINER_SCHEMA_VERSION, 'fields': list(CONTAINER_FIELDS),
            'selfDigestField': 'containerSha256',
            'selfDigestCovers': 'canonical(container without containerSha256)',
            'forbiddenSelfFields': ['artifactBytes', 'artifactDigest', 'bytes', 'sha256'],
            'nullableFields': ['preStateDigest'],
            'lineEndings': 'LF, exactly one trailing newline, written by container_bytes',
            'codes': list(ContainerError.CODES)}
