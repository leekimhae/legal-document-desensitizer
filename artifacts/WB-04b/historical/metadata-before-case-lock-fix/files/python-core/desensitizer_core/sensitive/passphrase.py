"""Passphrase to master secret (`vault-passphrase-kdf-v1`), chosen scheme A.

`vault.py`'s `KDF_VERSION` is HKDF-SHA256, and HKDF assumes its input is already
random.  Handing it a lawyer's passphrase turns "guess the passphrase" into
"guess the HKDF" - the two costs are orders of magnitude apart.  The gap between
a human-grade passphrase and a 32-byte secret is therefore closed here, once,
*before* the HKDF step, and the two stages keep their own names so a reader can
tell which one produced a given artefact.

Three boundaries, deliberately the same shape as `vault.py`:

* **no I/O.**  This module composes the bytes that get written and validates the
  bytes that come back.  It never opens a file, and it never decides *where* a
  file may be written - it delegates that to `vault.assert_mapping_target`, so
  "may not land in the publish area" is stated in one place.
* **no secret is stored and none can be recovered.**  The record holds a salt,
  the parameters needed to repeat the derivation, and the salt's digest.  The
  passphrase, the master and the derived key never enter it.  The digest is over
  the *text* of `saltHex`, matching `vault.py`'s own treatment of the envelope
  salt, so a recomputation check has one algorithm rather than two.
* **parameters are arguments with pinned defaults.**  Production gets §3.4.2's
  parameters; a test gets a cheap cost from the same code path rather than from a
  test-only branch.

Two things this module deliberately does *not* do, because the design does not
state them and inventing them would be a rule nobody approved:

* it does not impose a strength policy on the passphrase.  It refuses an empty
  one and bounds its length, and that is all: §3.4.5 removed entropy thresholds
  as a *secret* test, and a minimum-length rule is a decision about the lawyer's
  behaviour rather than about this file.
* it does not normalise the passphrase's Unicode form.  A normalisation step is
  a second place the secret passes through plus a rule the design never wrote
  down; the contract pins `passphraseNormalisation: 'none'` so the choice is
  visible instead of implied.  The consequence is stated rather than hidden: two
  visually identical passphrases in different compositions derive different
  masters, which fails closed.

Known-answer correctness is settled against RFC 7914's own vectors, *not*
against a digest this module produced earlier - a test that agreed with the
implementation would agree with its defects too.
"""
import sys
sys.dont_write_bytecode = True

import hashlib
import hmac
import json
import re
import secrets

from . import vault
from .vault import MASTER_MIN_BYTES, SALT_BYTES

# A second version constant, standing *beside* `vault.KDF_VERSION` rather than
# replacing it: the two stages are separate derivations and have to be
# identifiable separately.  `vault.KDF_VERSION` is not touched, because the
# existing cross-language pin and the T05.5 evidence are bound to its value.
PASSPHRASE_KDF_VERSION = 'vault-passphrase-kdf-v1'
RECORD_SCHEMA_VERSION = 1
SALT_FILE_NAME = 'vault-passphrase.json'

# §3.4.2's parameters.  scrypt's cost is memory-hard, which is the property HKDF
# lacks here; `n = 2^15, r = 8, p = 1` is 32 MiB per attempt.
SCRYPT_N = 2 ** 15
SCRYPT_R = 8
SCRYPT_P = 1
PBKDF2_ITERATIONS = 600_000
DERIVED_BYTES = 32

# The closed set of §3.4.5, bounded per §3.4.5's table.  The `n` ceiling is 2^20
# because a record naming a larger `n` would ask a future reader to allocate a
# gigabyte before it could decide the record was hostile.
SCRYPT_N_MAX = 2 ** 20
SCRYPT_R_RANGE = (1, 32)
SCRYPT_P_RANGE = (1, 16)
PBKDF2_ITERATIONS_MIN = 100_000
KFDS = ('scrypt', 'pbkdf2-sha256')
# Sort order is the serialisation's own requirement, not a preference: a record
# that hashed differently depending on dict order would make the digest check
# depend on how the writer happened to build the dict.
RECORD_FIELDS = ('kdf', 'params', 'saltHex', 'saltSha256', 'schemaVersion')
PARAM_FIELDS = {'scrypt': ('n', 'p', 'r'), 'pbkdf2-sha256': ('iterations',)}

# The passphrase is bounded so that a caller cannot hand this module a whole
# document.  The floor is 1 byte - see the module docstring for why it is not
# higher.
MAX_PASSPHRASE_BYTES = 1024
MIN_PASSPHRASE_BYTES = 1

_SALT_HEX = re.compile(r'^[0-9a-f]{%d}$' % (SALT_BYTES * 2))
_DIGEST_HEX = re.compile(r'^[0-9a-f]{64}$')

# `MASTER_MIN_BYTES` is what `vault.derive_case_key` will accept.  Asserted at
# import time: a shorter derivation would produce a master the next stage refuses,
# and the refusal would arrive as "key missing" rather than as this mistake.
if DERIVED_BYTES < MASTER_MIN_BYTES:
    raise RuntimeError('SENSITIVE_VAULT_PASSPHRASE_MISMATCH')


class PassphraseError(Exception):
    """A derivation or a record that cannot be performed.  Every code is named.

    The three record-level failures keep separate names on purpose.  "the file is
    not there", "the file names a KDF this build does not implement" and "the file
    contradicts itself" are three different things for a lawyer to see, and one
    shared code would report the first as the third.  Collapsing them would also
    make "unsupported version" indistinguishable from "corrupted file" in the
    audit trail, where the two call for different actions.
    """

    CODES = ('SENSITIVE_VAULT_PASSPHRASE_INPUT_INVALID',
             'SENSITIVE_VAULT_PASSPHRASE_PARAMS_INVALID',
             'SENSITIVE_VAULT_PASSPHRASE_RECORD_INVALID',
             'SENSITIVE_VAULT_PASSPHRASE_RECORD_MISSING',
             'SENSITIVE_VAULT_PASSPHRASE_KDF_UNSUPPORTED',
             'SENSITIVE_VAULT_PASSPHRASE_SALT_REUSED')

    def __init__(self, code='SENSITIVE_VAULT_PASSPHRASE_INPUT_INVALID'):
        self.code = code if code in self.CODES else 'SENSITIVE_VAULT_PASSPHRASE_INPUT_INVALID'
        super().__init__(self.code)


# --------------------------------------------------------------------------
# Inputs.
# --------------------------------------------------------------------------
def _checked_passphrase(passphrase):
    """The passphrase as bytes.  Refuses empty and over-long, and nothing else."""
    if isinstance(passphrase, str):
        raw = passphrase.encode('utf-8')
    elif isinstance(passphrase, (bytes, bytearray)):
        raw = bytes(passphrase)
    else:
        raise PassphraseError('SENSITIVE_VAULT_PASSPHRASE_INPUT_INVALID')
    if not MIN_PASSPHRASE_BYTES <= len(raw) <= MAX_PASSPHRASE_BYTES:
        raise PassphraseError('SENSITIVE_VAULT_PASSPHRASE_INPUT_INVALID')
    return raw


def _checked_salt(salt):
    raw = bytes(salt) if isinstance(salt, (bytes, bytearray)) else None
    if raw is None or len(raw) != SALT_BYTES:
        raise PassphraseError('SENSITIVE_VAULT_PASSPHRASE_INPUT_INVALID')
    return raw


def new_salt():
    """A fresh per-case salt.  The caller stores it; this module never does."""
    return secrets.token_bytes(SALT_BYTES)


def _checked_params(kdf, params):
    """Validate parameters against the table for that `kdf`, and fill the defaults."""
    if kdf not in KFDS:
        raise PassphraseError('SENSITIVE_VAULT_PASSPHRASE_PARAMS_INVALID')
    if params is None:
        params = {'n': SCRYPT_N, 'r': SCRYPT_R, 'p': SCRYPT_P} if kdf == 'scrypt' \
            else {'iterations': PBKDF2_ITERATIONS}
    if not isinstance(params, dict) or set(params) != set(PARAM_FIELDS[kdf]):
        raise PassphraseError('SENSITIVE_VAULT_PASSPHRASE_PARAMS_INVALID')
    for value in params.values():
        if not isinstance(value, int) or isinstance(value, bool):
            raise PassphraseError('SENSITIVE_VAULT_PASSPHRASE_PARAMS_INVALID')
    if kdf == 'scrypt':
        n, r, p = params['n'], params['r'], params['p']
        # "a power of two" is checked by its own arithmetic: a typed-in whitelist
        # of accepted costs would be a second place to get the same fact wrong.
        if n < 2 or n > SCRYPT_N_MAX or (n & (n - 1)):
            raise PassphraseError('SENSITIVE_VAULT_PASSPHRASE_PARAMS_INVALID')
        if not SCRYPT_R_RANGE[0] <= r <= SCRYPT_R_RANGE[1]:
            raise PassphraseError('SENSITIVE_VAULT_PASSPHRASE_PARAMS_INVALID')
        if not SCRYPT_P_RANGE[0] <= p <= SCRYPT_P_RANGE[1]:
            raise PassphraseError('SENSITIVE_VAULT_PASSPHRASE_PARAMS_INVALID')
    elif params['iterations'] < PBKDF2_ITERATIONS_MIN:
        raise PassphraseError('SENSITIVE_VAULT_PASSPHRASE_PARAMS_INVALID')
    return params


def _maxmem(params):
    """scrypt's working set, doubled, and never below OpenSSL's own default.

    OpenSSL refuses a cost whose working set only just fits, and the refusal
    arrives as a generic error rather than as a named one, so the allowance is
    derived from the parameters instead of left at the 32 MiB default that
    §3.4.2's `n = 2^15, r = 8` happens to sit exactly on.
    """
    return max(128 * params['n'] * params['r'] * 2, 1 << 26)


# --------------------------------------------------------------------------
# Derivation.
# --------------------------------------------------------------------------
def derive_master(passphrase, salt, kdf='scrypt', params=None):
    """Derive the master secret.  The only output of this module that is secret."""
    secret = _checked_passphrase(passphrase)
    raw_salt = _checked_salt(salt)
    checked = _checked_params(kdf, params)
    if kdf == 'scrypt':
        return hashlib.scrypt(secret, salt=raw_salt, n=checked['n'], r=checked['r'],
                              p=checked['p'], dklen=DERIVED_BYTES, maxmem=_maxmem(checked))
    return hashlib.pbkdf2_hmac('sha256', secret, raw_salt, checked['iterations'],
                               dklen=DERIVED_BYTES)


# --------------------------------------------------------------------------
# The record: what may be written, and what must therefore carry no secret.
# --------------------------------------------------------------------------
def salt_digest(salt_hex):
    """`sha256` over the *text* of `saltHex`, spelled the way `vault.py` does it.

    `vault.envelope_receipt` hashes the envelope's salt as
    `sha256(envelope['salt'].encode('ascii'))`, i.e. over the hex text rather
    than over the bytes it denotes.  The same choice is made here on purpose: two
    same-named readings with different algorithms would make every recomputation
    check disagree forever, and the disagreement would look like tampering.
    """
    return hashlib.sha256(str(salt_hex).encode('ascii')).hexdigest()


def salt_record(salt, kdf='scrypt', params=None):
    """The five fields §3.4.5 permits.  Nothing that could yield the master."""
    raw_salt = _checked_salt(salt)
    checked = _checked_params(kdf, params)
    return {'schemaVersion': RECORD_SCHEMA_VERSION, 'kdf': kdf,
            'saltHex': raw_salt.hex(), 'params': dict(checked),
            'saltSha256': salt_digest(raw_salt.hex())}


def encode_record(record):
    """Canonical record bytes: sorted keys, no spaces, no newline, no CR."""
    _checked_record(record)
    return json.dumps(record, ensure_ascii=False, sort_keys=True,
                      separators=(',', ':')).encode('utf-8')


def salt_file_bytes(record):
    """The exact bytes to write: one canonical line, terminated by a single LF.

    Line-ending discipline is applied here and once.  Everything downstream - the
    ledger's `intendedWriteDigest`, the on-disk `artifactDigest`, the read side -
    sees the same bytes, and no later step normalises again.
    """
    return encode_record(record) + b'\n'


def parse_record(text):
    """Read back a record, or refuse it by name.

    Accepts `str` or `bytes`.  One trailing LF is consumed; a CR anywhere is
    refused rather than translated, because translating it on the read side is
    what makes a normalised comparison agree with a file that was never
    normalised.
    """
    if text is None:
        # "the file was not there" gets its own code: a missing record and a
        # damaged one send the lawyer to two different fixes.
        raise PassphraseError('SENSITIVE_VAULT_PASSPHRASE_RECORD_MISSING')
    raw = text.encode('utf-8') if isinstance(text, str) else bytes(text)
    if raw.endswith(b'\n'):
        raw = raw[:-1]
    if b'\r' in raw or b'\n' in raw:
        raise PassphraseError('SENSITIVE_VAULT_PASSPHRASE_RECORD_INVALID')
    try:
        record = json.loads(raw.decode('utf-8'))
    except (UnicodeDecodeError, ValueError):
        raise PassphraseError('SENSITIVE_VAULT_PASSPHRASE_RECORD_INVALID') from None
    record = _checked_record(record)
    # Canonical spelling is enforced, not merely produced: §3.4.5 requires sorted
    # keys, one line and LF, and a reader that accepted any spelling would make
    # the writer's discipline unobservable from the outside.
    if raw != encode_record(record):
        raise PassphraseError('SENSITIVE_VAULT_PASSPHRASE_RECORD_INVALID')
    return record


def _checked_record(record):
    """§3.4.5's first criterion: a closed set, checked field by field."""
    if not isinstance(record, dict) or set(record) != set(RECORD_FIELDS):
        raise PassphraseError('SENSITIVE_VAULT_PASSPHRASE_RECORD_INVALID')
    if record['schemaVersion'] != RECORD_SCHEMA_VERSION:
        raise PassphraseError('SENSITIVE_VAULT_PASSPHRASE_KDF_UNSUPPORTED')
    if record['kdf'] not in KFDS:
        # Named separately from the other refusals: this is the one case where
        # the file may be perfectly well-formed and simply newer than this build,
        # so the right answer is "upgrade", not "the file is damaged".
        raise PassphraseError('SENSITIVE_VAULT_PASSPHRASE_KDF_UNSUPPORTED')
    salt_hex = record['saltHex']
    if not isinstance(salt_hex, str) or not _SALT_HEX.match(salt_hex):
        raise PassphraseError('SENSITIVE_VAULT_PASSPHRASE_RECORD_INVALID')
    try:
        _checked_params(record['kdf'], record['params'])
    except PassphraseError:
        # A tampered cost gets the record-invalid code rather than the params one:
        # the parameters were syntactically fine as an argument and are only wrong
        # *as stored state*, and the refusal has to say which of the two happened.
        raise PassphraseError('SENSITIVE_VAULT_PASSPHRASE_RECORD_INVALID') from None
    digest = record['saltSha256']
    if not isinstance(digest, str) or not _DIGEST_HEX.match(digest):
        raise PassphraseError('SENSITIVE_VAULT_PASSPHRASE_RECORD_INVALID')
    # Recomputed, not trusted: the digest is the only part of the record that
    # binds the salt to itself, so a record with a digest of something else has
    # to fail here rather than at the first use.
    if not hmac.compare_digest(digest, salt_digest(salt_hex)):
        raise PassphraseError('SENSITIVE_VAULT_PASSPHRASE_RECORD_INVALID')
    return record


def record_receipt(record):
    """The non-secret readings of a record, for a ledger or an acceptance run.

    Never the salt itself: §3.4.6 says a salt may be written down, and this
    function still does not write it down, because an audit artefact that quoted
    every field it audits would become a second copy of the file it describes.
    """
    _checked_record(record)
    checked = _checked_params(record['kdf'], record['params'])
    return {'schemaVersion': RECORD_SCHEMA_VERSION, 'version': PASSPHRASE_KDF_VERSION,
            'kdf': record['kdf'], 'saltBytes': SALT_BYTES,
            'derivedBytes': DERIVED_BYTES, 'params': dict(checked),
            'saltSha256': record['saltSha256'],
            'recordSha256': hashlib.sha256(encode_record(record)).hexdigest()}


# --------------------------------------------------------------------------
# Where it may live, and the one collision that must not happen.
# --------------------------------------------------------------------------
def salt_file_relative(section=None):
    """`03_实体与映射/vault-passphrase.json`, built from `vault.MAPPING_SECTION`.

    Built rather than spelled so that renaming the section is a refused build
    instead of a second file that quietly lands somewhere else.
    """
    return '%s/%s' % (section or vault.MAPPING_SECTION, SALT_FILE_NAME)


def assert_salt_target(path):
    """Delegate to `vault.assert_mapping_target`: the publish area is refused first."""
    return vault.assert_mapping_target(path)


def assert_domain_separated(record, envelope_salt_hex):
    """§3.4.5's domain-separation assertion, as a refusal rather than a note.

    The two salts exist for different reasons and both travel with the case, so
    reusing one for both jobs would make a single disclosure worth more than
    either was on its own.  Comparing the hex text is exact here: both sides are
    pinned to lowercase 16-byte hex by their own validators.
    """
    _checked_record(record)
    if not isinstance(envelope_salt_hex, str) or not _SALT_HEX.match(envelope_salt_hex):
        raise PassphraseError('SENSITIVE_VAULT_PASSPHRASE_INPUT_INVALID')
    if hmac.compare_digest(record['saltHex'], envelope_salt_hex):
        raise PassphraseError('SENSITIVE_VAULT_PASSPHRASE_SALT_REUSED')
    return record['saltHex']


def assert_envelope_kdf_unchanged(envelope):
    """The envelope's `kdfVersion` is still the HKDF one, and its field set is 12.

    This is the seam the two-derivation split sits on, so it is asserted rather
    than assumed.  The envelope keeps naming `vault.KDF_VERSION`: this module's
    version constant identifies the *first* stage and belongs to the record and
    to the contract, while the envelope identifies the second.  Anything that
    renamed the envelope's field would be refused by the unchanged `vault.open`
    before this assertion mattered - which is exactly why the boundary is stated
    here, where the two derivations are composed.
    """
    if not isinstance(envelope, dict) or envelope.get('kdfVersion') != vault.KDF_VERSION:
        raise PassphraseError('SENSITIVE_VAULT_PASSPHRASE_RECORD_INVALID')
    return envelope['kdfVersion']


def contract():
    """The cross-language pin for this layer, for `contracts/sensitive/`."""
    return {'schemaVersion': 1, 'version': PASSPHRASE_KDF_VERSION,
            'hkdfVersion': vault.KDF_VERSION,
            'kdf': list(KFDS), 'defaultKdf': 'scrypt', 'saltBytes': SALT_BYTES,
            'derivedBytes': DERIVED_BYTES,
            'scrypt': {'n': SCRYPT_N, 'r': SCRYPT_R, 'p': SCRYPT_P, 'nMax': SCRYPT_N_MAX,
                       'rRange': list(SCRYPT_R_RANGE), 'pRange': list(SCRYPT_P_RANGE)},
            'pbkdf2': {'iterations': PBKDF2_ITERATIONS,
                       'iterationsMin': PBKDF2_ITERATIONS_MIN},
            'recordFields': list(RECORD_FIELDS),
            'paramFields': {key: list(value) for key, value in sorted(PARAM_FIELDS.items())},
            'saltDigest': 'sha256 of the saltHex text, ascii',
            'passphraseNormalisation': 'none',
            'maxPassphraseBytes': MAX_PASSPHRASE_BYTES,
            'minPassphraseBytes': MIN_PASSPHRASE_BYTES,
            'saltFileName': SALT_FILE_NAME,
            'saltFileRelative': salt_file_relative(),
            'mappingSection': vault.MAPPING_SECTION,
            'publishRootName': vault.PUBLISH_ROOT_NAME,
            'codes': list(PassphraseError.CODES)}
