"""Pure migration calculation. Plain mapping records never leave the worker."""
import hashlib
import uuid
from . import vault, passphrase


class MigrationError(Exception):
    code = 'SENSITIVE_MIGRATION_INVALID'


def _identity(old_case_id, new_case_id):
    try:
        if any(str(uuid.UUID(value)) != value or uuid.UUID(value).version != 4 for value in (old_case_id, new_case_id)):
            raise MigrationError()
    except (ValueError, TypeError, AttributeError):
        raise MigrationError() from None
    if old_case_id == new_case_id:
        raise MigrationError()


def _master(secret, record):
    return bytearray(passphrase.derive_master(secret, bytes.fromhex(record['saltHex']), record['kdf'], record['params']))


def _records(case_id, envelope, record, secret):
    passphrase.assert_domain_separated(record, envelope['salt'])
    master = _master(secret, record)
    reader = None
    try:
        reader = vault.CaseVault.reopen(case_id, master, envelope)
        return reader.open(envelope)
    finally:
        if reader is not None:
            reader.close()
        master[:] = b'\0' * len(master)


def _parameters(old_case_id, new_case_id, envelope, old_record_bytes, new_record_bytes):
    _identity(old_case_id, new_case_id)
    old = passphrase.parse_record(old_record_bytes)
    new = passphrase.parse_record(new_record_bytes)
    vault._checked_envelope(envelope)
    if envelope['caseId'] != old_case_id or new['saltHex'] in (old['saltHex'], envelope['salt']):
        raise MigrationError()
    return old, new


def reencrypt(old_case_id, new_case_id, envelope, old_record_bytes, new_record_bytes, old_secret, new_secret):
    old, new = _parameters(old_case_id, new_case_id, envelope, old_record_bytes, new_record_bytes)
    records = _records(old_case_id, envelope, old, old_secret)
    master = _master(new_secret, new)
    writer = None
    try:
        writer = vault.CaseVault(new_case_id, master)
        if writer.salt.hex() in (old['saltHex'], new['saltHex'], envelope['salt']):
            raise MigrationError()
        target = writer.seal(records)
        if target['nonce'] == envelope['nonce'] or writer.open(target) != records:
            raise MigrationError()
        return {'envelope': target, 'receipt': vault.envelope_receipt(target), 'verified': True,
                'sourceEnvelopeSha256': hashlib.sha256(vault.canonical(envelope)).hexdigest(),
                'targetEnvelopeSha256': hashlib.sha256(vault.canonical(target)).hexdigest()}
    finally:
        if writer is not None:
            writer.close()
        master[:] = b'\0' * len(master)


def verify_target(old_case_id, new_case_id, envelope, target, old_record_bytes, new_record_bytes, old_secret, new_secret):
    old, new = _parameters(old_case_id, new_case_id, envelope, old_record_bytes, new_record_bytes)
    vault._checked_envelope(target)
    if target['salt'] in (old['saltHex'], new['saltHex'], envelope['salt']) or target['nonce'] == envelope['nonce']:
        raise MigrationError()
    source_records = _records(old_case_id, envelope, old, old_secret)
    target_records = _records(new_case_id, target, new, new_secret)
    if source_records != target_records:
        raise MigrationError()
    return {'verified': True, 'sourceEnvelopeSha256': hashlib.sha256(vault.canonical(envelope)).hexdigest(),
            'targetEnvelopeSha256': hashlib.sha256(vault.canonical(target)).hexdigest()}
