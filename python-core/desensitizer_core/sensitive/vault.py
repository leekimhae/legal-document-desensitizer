"""Lawful sensitive-information engine (`sensitive-vault-v1`).

T05.1-T05.4 find, validate, resolve and replace sensitive values.  T05.5 keeps
the one artefact that undoes all of it: the mapping from a token back to the
value it replaced.  That artefact has to exist - a redacted file nobody can put
back is not something a lawyer can hand over - so the work is not to avoid
writing it, but to make its disclosure survivable and its absence impossible:

* **One key per case, derived and never stored.**  A master secret is combined
  with a 16-byte salt drawn from the CSPRNG for *this* case and with the case id
  itself (`HKDF-SHA256`, RFC 5869).  Two cases therefore never share a key, not
  even if one salt were reused by accident, and the key exists only while the
  vault is open.  Nothing on disk is a key.
* **A standard AEAD, not a construction of our own.**  AES-256-GCM, written
  against the standard so its output is byte-identical to OpenSSL's - and that is
  *checkable* rather than asserted: the acceptance cross-checks every vector
  against Node's OpenSSL binding, so a mistake in this module cannot hide behind
  a test that agrees with it.  The case id, the vault version and the record kind
  go in as associated data, so an envelope cannot be transplanted into another
  case or read back under another format.
* **Fail closed on both leak paths.**  The vault refuses a target inside the
  Agent publish area and refuses to write anywhere but the mapping section of the
  internal area.  A log filter refuses any record that carries key material or a
  recovered value, and the acceptance scans a real log file and a real publish
  tree instead of trusting the filter.

Three boundaries are deliberate:

* this module performs **no I/O**.  It classifies a path, it does not open one;
  it filters a log record, it does not write a log.  The host does the I/O and
  the acceptance measures the bytes that reached disk.
* the salt and the nonce are **parameters with CSPRNG defaults**, so production
  gets fresh randomness and a test gets reproducibility out of the same code path
  rather than out of a test-only branch.
* a receipt carries **digests only**.  An acceptance artefact that quoted the
  salt, the nonce or a recovered value would be the very leak it exists to
  prevent, so the module never offers one.

What this layer does not do: it does not decide who may hold the master secret
(that is the host's provisioning problem, and the acceptance shows what happens
when it is missing), and it does not rotate keys.  Rotating a case key means
re-sealing the mapping, which is a decision rather than a derivation, so it is
left to the task that owns key lifecycle.
"""
import sys
sys.dont_write_bytecode = True

import base64
import hashlib
import hmac
import json
import re
import secrets

from . import categories

VAULT_VERSION = 'sensitive-vault-v1'
KDF_VERSION = 'vault-kdf-v1'
CIPHER_VERSION = 'vault-cipher-v1'

# Sizes are pinned in the contract because a stored envelope has to be readable
# years later by a different build: 16/12/16 is the AES-GCM parameter set every
# implementation defaults to, and 32 bytes of master is the cipher's own key size
# rather than a policy choice we would have to justify differently.
SALT_BYTES = 16
NONCE_BYTES = 12
TAG_BYTES = 16
KEY_BYTES = 32
MASTER_MIN_BYTES = 32
# The two sections of the workspace this layer touches by name.  They are pinned
# against `desktop/electron/workspace/layout.ts` by a test, so renaming a section
# is a refused build rather than a vault that quietly lands somewhere else.
MAPPING_SECTION = '03_实体与映射'
PUBLISH_ROOT_NAME = '02_Agent脱敏材料'

RECORD_KINDS = ('mapping',)
BASES = ('findings', 'records')
# A case mapping is a few hundred values; the cap is a guard against a caller
# handing the vault an entire document rather than against legitimate use.
MAX_RECORDS = 100_000
MAX_VALUES = MAX_RECORDS
MAX_PLAINTEXT_BYTES = 30 * 1024 * 1024

LINKED_CATEGORIES = tuple(categories.IMPLEMENTED_IDS)
# A record names the category of the value it restores, so a category the
# catalogue added has to be storable.  Asserted at import time: a new category
# must be a refused start, not a mapping that cannot be written.
if not LINKED_CATEGORIES:
    raise RuntimeError('SENSITIVE_VAULT_CATEGORY_MISMATCH')

_CASE_ID = re.compile(r'^[A-Za-z0-9_.\-]{1,64}$')
_HEX = re.compile(r'^[0-9a-f]*$')


class VaultError(Exception):
    """A sealing or unsealing that cannot be performed.  Every code is named."""

    CODES = ('SENSITIVE_VAULT_INPUT_INVALID',
             'SENSITIVE_VAULT_KEY_MISSING',
             'SENSITIVE_VAULT_NONCE_REUSED',
             'SENSITIVE_VAULT_AUTH_FAILED',
             'SENSITIVE_VAULT_REALM_MISMATCH',
             'SENSITIVE_VAULT_LIMIT_EXCEEDED',
             'SENSITIVE_VAULT_PUBLISH_FORBIDDEN',
             'SENSITIVE_VAULT_TARGET_FORBIDDEN',
             'SENSITIVE_VAULT_SECRET_IN_LOG')

    def __init__(self, code='SENSITIVE_VAULT_INPUT_INVALID'):
        self.code = code if code in self.CODES else 'SENSITIVE_VAULT_INPUT_INVALID'
        super().__init__(self.code)


# --------------------------------------------------------------------------
# AES-256 (FIPS-197) in the standard library only.
#
# The fixed runtime ships neither `cryptography` nor `nacl` and the offline rule
# forbids adding one, so the block cipher is implemented here.  The S-box is
# *computed from its definition* (the multiplicative inverse in GF(2^8), then the
# affine transform) instead of being typed in as a 256-entry table: a mistyped
# table entry is exactly the kind of defect that would pass any test that agreed
# with the same table, and there is no way to type 256 constants correctly by
# hand.  Correctness against the real cipher is settled by the OpenSSL
# cross-check, not by this comment.
# --------------------------------------------------------------------------
_GF_POLY = 0x1B


def _xtime(value):
    """Multiply by x in GF(2^8) modulo the AES polynomial."""
    return ((value << 1) ^ _GF_POLY) & 0xFF if value & 0x80 else (value << 1) & 0xFF


def _multiply(left, right):
    result = 0
    while right:
        if right & 1:
            result ^= left
        left = _xtime(left)
        right >>= 1
    return result & 0xFF


def _build_sbox():
    """The AES S-box from its definition, plus the log/exp tables it needs."""
    exponent = []
    logarithm = [0] * 256
    value = 1
    for power in range(255):
        exponent.append(value)
        logarithm[value] = power
        value ^= _xtime(value)          # multiply by 3, a generator of GF(2^8)*
    exponent.append(1)                  # 3^255 == 3^0, so exp has 256 entries
    box = []
    for candidate in range(256):
        inverse = 0 if candidate == 0 else exponent[255 - logarithm[candidate]]
        folded = (inverse ^ _rotate8(inverse, 1) ^ _rotate8(inverse, 2)
                  ^ _rotate8(inverse, 3) ^ _rotate8(inverse, 4))
        box.append(folded ^ 0x63)
    return tuple(box), tuple(exponent), tuple(logarithm)


def _rotate8(value, shift):
    return ((value << shift) | (value >> (8 - shift))) & 0xFF


SBOX, _EXPONENT, _LOGARITHM = _build_sbox()
# The generator has to have multiplicative order 255, otherwise the table above
# is a permutation of the wrong group and the S-box is silently wrong.
if sorted(_EXPONENT[:255]) != list(range(1, 256)):
    raise RuntimeError('SENSITIVE_VAULT_SBOX_INVALID')
MULTIPLY_2 = tuple(_multiply(2, value) for value in range(256))
MULTIPLY_3 = tuple(_multiply(3, value) for value in range(256))

ROUNDS = 14
_ROUND_KEY_WORDS = 4 * (ROUNDS + 1)


def _expand_key(key):
    """FIPS-197 key expansion for a 256-bit key: 8 words in, 60 words out."""
    if len(key) != KEY_BYTES:
        raise VaultError('SENSITIVE_VAULT_KEY_MISSING')
    words = [list(key[4 * index:4 * index + 4]) for index in range(8)]
    constant = 1
    for index in range(8, _ROUND_KEY_WORDS):
        temp = list(words[index - 1])
        if index % 8 == 0:
            temp = temp[1:] + temp[:1]
            temp = [SBOX[byte] for byte in temp]
            temp[0] ^= constant
            constant = _xtime(constant)
        elif index % 8 == 4:
            temp = [SBOX[byte] for byte in temp]
        words.append([words[index - 8][position] ^ temp[position] for position in range(4)])
    return tuple(words)


def _round_keys(key):
    """The expanded key as 15 flat 16-byte blocks, in column-major order.

    Word `4*round + column` is column `column` of that round's key, so the block
    is the four words laid end to end and `index == row + 4*column` holds for it.
    """
    words = _expand_key(key)
    return tuple(bytes(byte for column in range(4) for byte in words[4 * round_number + column])
                 for round_number in range(ROUNDS + 1))


def _encrypt_block(keys, block):
    state = [block[index] ^ keys[0][index] for index in range(16)]
    for round_number in range(1, ROUNDS):
        state = [SBOX[byte] for byte in state]
        state = _shift_rows(state)
        state = _mix_columns(state)
        keys_here = keys[round_number]
        state = [state[index] ^ keys_here[index] for index in range(16)]
    state = [SBOX[byte] for byte in state]
    state = _shift_rows(state)
    final = keys[ROUNDS]
    return bytes(state[index] ^ final[index] for index in range(16))


def _shift_rows(state):
    """Row r rotates left by r; the state is column-major (`index == row + 4*column`)."""
    return [state[(index % 4) + 4 * ((index // 4 + index % 4) % 4)] for index in range(16)]


def _mix_columns(state):
    out = []
    for column in range(4):
        a0, a1, a2, a3 = state[4 * column:4 * column + 4]
        out.extend((MULTIPLY_2[a0] ^ MULTIPLY_3[a1] ^ a2 ^ a3,
                    a0 ^ MULTIPLY_2[a1] ^ MULTIPLY_3[a2] ^ a3,
                    a0 ^ a1 ^ MULTIPLY_2[a2] ^ MULTIPLY_3[a3],
                    MULTIPLY_3[a0] ^ a1 ^ a2 ^ MULTIPLY_2[a3]))
    return out


def aes256_encrypt_block(key, block):
    """One 16-byte block, for the FIPS-197 known-answer vector."""
    if len(block) != 16:
        raise VaultError('SENSITIVE_VAULT_INPUT_INVALID')
    return _encrypt_block(_round_keys(key), block)


# --------------------------------------------------------------------------
# GCM (NIST SP 800-38D).
# --------------------------------------------------------------------------
_REDUCTION = 0xE1 << 120


def _multiply_gf128(left, right):
    result, shifted = 0, right
    for bit in range(128):
        if (left >> (127 - bit)) & 1:
            result ^= shifted
        shifted = (shifted >> 1) ^ _REDUCTION if shifted & 1 else shifted >> 1
    return result


def _ghash(hash_key, data):
    state = 0
    for offset in range(0, len(data), 16):
        state = _multiply_gf128(state ^ int.from_bytes(data[offset:offset + 16], 'big'), hash_key)
    return state


def _pad(data):
    remainder = len(data) % 16
    return data if remainder == 0 else data + bytes(16 - remainder)


def _lengths(associated, payload):
    return (len(associated) * 8).to_bytes(8, 'big') + (len(payload) * 8).to_bytes(8, 'big')


def _increment(counter):
    prefix = counter[:12]
    tail = (int.from_bytes(counter[12:16], 'big') + 1) % (1 << 32)
    return prefix + tail.to_bytes(4, 'big')


def _gctr(keys, initial, data):
    out = bytearray()
    counter = initial
    for offset in range(0, len(data), 16):
        block = data[offset:offset + 16]
        stream = _encrypt_block(keys, counter)
        out.extend(block[index] ^ stream[index] for index in range(len(block)))
        counter = _increment(counter)
    return bytes(out)


def _seal_blocks(key, nonce, plaintext, associated):
    keys = _round_keys(key)
    hash_key = int.from_bytes(_encrypt_block(keys, bytes(16)), 'big')
    initial = nonce + b'\x00\x00\x00\x01'
    ciphertext = _gctr(keys, _increment(initial), plaintext)
    summary = _ghash(hash_key, _pad(associated) + _pad(ciphertext) + _lengths(associated, ciphertext))
    # `GCTR_K(J0, S)` starts *at* J0, so the tag mask is one block encryption.
    mask = _encrypt_block(keys, initial)
    tag = bytes(value ^ mask[index] for index, value in
                enumerate(summary.to_bytes(16, 'big')))
    return ciphertext, tag


def aes256gcm_seal(key, nonce, plaintext, associated=b''):
    """Authenticated encryption: returns `(ciphertext, tag)`."""
    if len(key) != KEY_BYTES or len(nonce) != NONCE_BYTES:
        raise VaultError('SENSITIVE_VAULT_INPUT_INVALID')
    return _seal_blocks(key, nonce, plaintext, associated)


def aes256gcm_open(key, nonce, ciphertext, tag, associated=b''):
    """Authenticated decryption; the plaintext is never released unverified."""
    if len(key) != KEY_BYTES or len(nonce) != NONCE_BYTES or len(tag) != TAG_BYTES:
        raise VaultError('SENSITIVE_VAULT_INPUT_INVALID')
    keys = _round_keys(key)
    hash_key = int.from_bytes(_encrypt_block(keys, bytes(16)), 'big')
    initial = nonce + b'\x00\x00\x00\x01'
    summary = _ghash(hash_key, _pad(associated) + _pad(ciphertext) + _lengths(associated, ciphertext))
    mask = _encrypt_block(keys, initial)
    expected = bytes(value ^ mask[index] for index, value in
                     enumerate(summary.to_bytes(16, 'big')))
    # Compared before any decryption, so a wrong key, a wrong case and a flipped
    # byte are one and the same outcome: no plaintext, and a named refusal.
    if not hmac.compare_digest(expected, tag):
        raise VaultError('SENSITIVE_VAULT_AUTH_FAILED')
    return _gctr(keys, _increment(initial), ciphertext)


# --------------------------------------------------------------------------
# Key derivation (RFC 5869).
# --------------------------------------------------------------------------
def hkdf_sha256(source, salt, info=b'', length=KEY_BYTES):
    """HKDF-SHA256.  Exposed because the acceptance pins it against OpenSSL."""
    if not source or not salt or length < 1 or length > 255 * 32:
        raise VaultError('SENSITIVE_VAULT_INPUT_INVALID')
    pseudorandom = hmac.new(salt, source, hashlib.sha256).digest()
    blocks, previous, counter = b'', b'', 1
    while len(blocks) < length:
        previous = hmac.new(pseudorandom, previous + info + bytes([counter]), hashlib.sha256).digest()
        blocks += previous
        counter += 1
    return blocks[:length]


def derive_case_key(master, case_id, salt):
    """The key for one case.  Bound to the case id as well as to the salt."""
    if not isinstance(master, (bytes, bytearray)) or len(master) < MASTER_MIN_BYTES:
        raise VaultError('SENSITIVE_VAULT_KEY_MISSING')
    if not isinstance(salt, (bytes, bytearray)) or len(salt) != SALT_BYTES:
        raise VaultError('SENSITIVE_VAULT_INPUT_INVALID')
    return hkdf_sha256(bytes(master), bytes(salt),
                       ('%s|%s|%s' % (VAULT_VERSION, 'mapping', case_id)).encode('utf-8'))


def _associated(case_id, kind):
    """Associated data: version, kind and case id, in one pinned spelling."""
    return ('%s\x1f%s\x1f%s' % (VAULT_VERSION, kind, case_id)).encode('utf-8')


def associated_data(case_id, kind='mapping'):
    """The associated data one envelope is authenticated against.

    Public by construction - GCM's associated data is context both sides already
    know, and this one carries nothing but the version, the record kind and the
    case id.  It is exposed because the acceptance has to be able to check that
    what the engine binds is what `contract()` *declares*: the declaration lists
    the parts and the separator, and a check that rebuilds the value from that
    list notices an implementation that quietly dropped a part.

    That check cannot be replaced by an envelope round trip.  The key is bound to
    the case id too, so an envelope relabelled into another case is refused by
    the wrong key before the associated data is ever consulted - which means the
    associated data's own contribution is invisible from the outside unless it is
    asked for directly.
    """
    if kind not in RECORD_KINDS:
        raise VaultError('SENSITIVE_VAULT_INPUT_INVALID')
    return _associated(case_id, kind)


# --------------------------------------------------------------------------
# Records: what a mapping actually contains.
# --------------------------------------------------------------------------
def records_from_findings(findings):
    """Pair every settled token with the surface forms it replaced.

    A finding whose entity the resolution layer abstained on has no token and
    cannot be restored, so it is counted and skipped rather than stored under an
    empty token.  Tokens are unique by construction in T05.4, and a mapping that
    broke that would be unable to say which value a token stands for, so a
    repeated token is refused here instead of being silently merged.

    Returns `(records, unresolvedCount)`.
    """
    buckets, order = {}, []
    unresolved = 0
    for finding in findings:
        token = finding.get('suggestedToken') if isinstance(finding, dict) else None
        if not token:
            unresolved += 1
            continue
        category = finding.get('categoryId')
        text = finding.get('text')
        if not isinstance(text, str) or not text:
            raise VaultError('SENSITIVE_VAULT_INPUT_INVALID')
        bucket = buckets.get(token)
        if bucket is None:
            bucket = {'token': token, 'categoryId': category, 'values': set()}
            buckets[token] = bucket
            order.append(token)
        elif bucket['categoryId'] != category:
            # One token, two categories: the mapping could not be restored
            # unambiguously, and a mapping that guesses is worse than none.
            raise VaultError('SENSITIVE_VAULT_INPUT_INVALID')
        bucket['values'].add(text)
    records = [{'token': token, 'categoryId': buckets[token]['categoryId'],
                'values': sorted(buckets[token]['values'])} for token in order]
    return records, unresolved


def _checked_records(records):
    if not isinstance(records, (list, tuple)) or not records:
        raise VaultError('SENSITIVE_VAULT_INPUT_INVALID')
    if len(records) > MAX_RECORDS:
        raise VaultError('SENSITIVE_VAULT_LIMIT_EXCEEDED')
    seen, values, checked = set(), 0, []
    for record in records:
        if not isinstance(record, dict):
            raise VaultError('SENSITIVE_VAULT_INPUT_INVALID')
        token, category = record.get('token'), record.get('categoryId')
        forms = record.get('values')
        if not isinstance(token, str) or not token or token in seen:
            raise VaultError('SENSITIVE_VAULT_INPUT_INVALID')
        if category not in LINKED_CATEGORIES:
            raise VaultError('SENSITIVE_VAULT_INPUT_INVALID')
        if not isinstance(forms, (list, tuple)) or not forms:
            raise VaultError('SENSITIVE_VAULT_INPUT_INVALID')
        collected = set()
        for form in forms:
            if not isinstance(form, str) or not form:
                raise VaultError('SENSITIVE_VAULT_INPUT_INVALID')
            collected.add(form)
        if len(collected) != len(forms):
            raise VaultError('SENSITIVE_VAULT_INPUT_INVALID')
        values += len(collected)
        if values > MAX_VALUES:
            raise VaultError('SENSITIVE_VAULT_LIMIT_EXCEEDED')
        seen.add(token)
        checked.append({'token': token, 'categoryId': category, 'values': sorted(collected)})
    return checked


def canonical(document):
    """The one spelling of a document that gets hashed, compared and sealed."""
    return json.dumps(document, ensure_ascii=False, sort_keys=True,
                      separators=(',', ':')).encode('utf-8')


class CaseVault:
    """One case's mapping, sealed under a key derived for that case alone.

    The instance holds the derived key, never the master secret it came from: a
    vault that kept the master would turn one leaked object into every case.
    `close()` drops the key, after which sealing and opening refuse by name.
    """

    def __init__(self, case_id, master, salt=None):
        self._check_case(case_id)
        self._case_id = case_id
        self._salt = bytes(salt) if salt is not None else secrets.token_bytes(SALT_BYTES)
        self._key = derive_case_key(master, case_id, self._salt)
        self._nonces = set()

    @classmethod
    def reopen(cls, case_id, master, envelope):
        """Open a stored envelope: the salt travels with it, the key does not."""
        _checked_envelope(envelope)
        if envelope['caseId'] != case_id:
            raise VaultError('SENSITIVE_VAULT_REALM_MISMATCH')
        return cls(case_id, master, bytes.fromhex(envelope['salt']))

    @staticmethod
    def _check_case(case_id):
        if not isinstance(case_id, str) or not _CASE_ID.match(case_id or ''):
            raise VaultError('SENSITIVE_VAULT_INPUT_INVALID')

    @property
    def case_id(self):
        return self._case_id

    @property
    def salt(self):
        return self._salt

    @property
    def closed(self):
        return not self._key

    def close(self):
        """Drop the key.  The case id and the salt are not secrets; the key is."""
        self._key = b''

    def seal(self, records, nonce=None, kind='mapping'):
        """Seal a mapping; returns the envelope that may be written to disk."""
        if not self._key:
            raise VaultError('SENSITIVE_VAULT_KEY_MISSING')
        if kind not in RECORD_KINDS:
            raise VaultError('SENSITIVE_VAULT_INPUT_INVALID')
        checked = _checked_records(records)
        payload = {'caseId': self._case_id, 'vaultVersion': VAULT_VERSION, 'kind': kind,
                   'records': checked}
        plaintext = canonical(payload)
        if len(plaintext) > MAX_PLAINTEXT_BYTES:
            raise VaultError('SENSITIVE_VAULT_LIMIT_EXCEEDED')
        chosen = bytes(nonce) if nonce is not None else secrets.token_bytes(NONCE_BYTES)
        if len(chosen) != NONCE_BYTES:
            raise VaultError('SENSITIVE_VAULT_INPUT_INVALID')
        # A repeated nonce under one key is the one mistake GCM cannot survive,
        # so it is refused here rather than left to the caller's discipline.
        # Only *sealing* consumes a nonce: opening one envelope twice is a
        # legitimate re-read, not a reuse.
        if chosen in self._nonces:
            raise VaultError('SENSITIVE_VAULT_NONCE_REUSED')
        self._nonces.add(chosen)
        ciphertext, tag = _seal_blocks(self._key, chosen, plaintext,
                                       _associated(self._case_id, kind))
        envelope = {'vaultVersion': VAULT_VERSION, 'kdfVersion': KDF_VERSION,
                    'cipherVersion': CIPHER_VERSION, 'caseId': self._case_id, 'kind': kind,
                    'salt': self._salt.hex(), 'nonce': chosen.hex(),
                    'ciphertext': ciphertext.hex(), 'tag': tag.hex(),
                    'recordCount': len(checked), 'valueCount': sum(len(r['values']) for r in checked),
                    'plaintextBytes': len(plaintext)}
        return envelope

    def open(self, envelope):
        """Unseal a mapping; returns the records as a list of dictionaries."""
        if not self._key:
            raise VaultError('SENSITIVE_VAULT_KEY_MISSING')
        _checked_envelope(envelope)
        if envelope['caseId'] != self._case_id or envelope['kind'] not in RECORD_KINDS:
            raise VaultError('SENSITIVE_VAULT_REALM_MISMATCH')
        if envelope['vaultVersion'] != VAULT_VERSION or envelope['kdfVersion'] != KDF_VERSION \
                or envelope['cipherVersion'] != CIPHER_VERSION:
            raise VaultError('SENSITIVE_VAULT_REALM_MISMATCH')
        if envelope['salt'] != self._salt.hex():
            # The salt is what the key was derived from, so an envelope carrying
            # another case's salt is not this case's envelope.
            raise VaultError('SENSITIVE_VAULT_REALM_MISMATCH')
        plaintext = aes256gcm_open(self._key, bytes.fromhex(envelope['nonce']),
                                   bytes.fromhex(envelope['ciphertext']),
                                   bytes.fromhex(envelope['tag']),
                                   _associated(self._case_id, envelope['kind']))
        payload = json.loads(plaintext.decode('utf-8'))
        if payload.get('caseId') != self._case_id or payload.get('vaultVersion') != VAULT_VERSION:
            raise VaultError('SENSITIVE_VAULT_REALM_MISMATCH')
        return _checked_records(payload['records'])

    def receipt(self, envelope):
        """A digest-only account of one envelope.  Never the salt, never a value."""
        return envelope_receipt(envelope)


def envelope_receipt(envelope):
    """Describe an envelope without its secrets.

    Deliberately a module function rather than vault state: an auditor holding
    only the stored envelope and no key can still produce and compare this, which
    is what makes it usable as evidence instead of as a convenience.
    """
    _checked_envelope(envelope)
    raw = canonical(envelope)
    return {'schemaVersion': 1, 'vaultVersion': VAULT_VERSION, 'kdfVersion': KDF_VERSION,
            'cipherVersion': CIPHER_VERSION, 'caseId': envelope['caseId'],
            'kind': envelope['kind'], 'recordCount': envelope['recordCount'],
            'valueCount': envelope['valueCount'], 'plaintextBytes': envelope['plaintextBytes'],
            'ciphertextBytes': len(envelope['ciphertext']) // 2,
            'saltBytes': len(envelope['salt']) // 2, 'nonceBytes': len(envelope['nonce']) // 2,
            'tagBytes': len(envelope['tag']) // 2,
            'saltSha256': hashlib.sha256(envelope['salt'].encode('ascii')).hexdigest(),
            'nonceSha256': hashlib.sha256(envelope['nonce'].encode('ascii')).hexdigest(),
            'envelopeSha256': hashlib.sha256(raw).hexdigest()}


def _checked_envelope(envelope):
    required = ('vaultVersion', 'kdfVersion', 'cipherVersion', 'caseId', 'kind', 'salt',
                'nonce', 'ciphertext', 'tag', 'recordCount', 'valueCount', 'plaintextBytes')
    if not isinstance(envelope, dict) or set(envelope) != set(required):
        raise VaultError('SENSITIVE_VAULT_INPUT_INVALID')
    if not isinstance(envelope['caseId'], str) or not _CASE_ID.match(envelope['caseId'] or ''):
        raise VaultError('SENSITIVE_VAULT_INPUT_INVALID')
    for field, size in (('salt', SALT_BYTES), ('nonce', NONCE_BYTES), ('tag', TAG_BYTES)):
        value = envelope[field]
        if not isinstance(value, str) or len(value) != size * 2 or not _HEX.match(value):
            raise VaultError('SENSITIVE_VAULT_INPUT_INVALID')
    ciphertext = envelope['ciphertext']
    if not isinstance(ciphertext, str) or len(ciphertext) % 2:
        raise VaultError('SENSITIVE_VAULT_INPUT_INVALID')
    if len(ciphertext) > 2 * MAX_PLAINTEXT_BYTES:
        raise VaultError('SENSITIVE_VAULT_LIMIT_EXCEEDED')
    if not _HEX.match(ciphertext or ''):
        raise VaultError('SENSITIVE_VAULT_INPUT_INVALID')
    for field in ('recordCount', 'valueCount', 'plaintextBytes'):
        if not isinstance(envelope[field], int) or envelope[field] < 0:
            raise VaultError('SENSITIVE_VAULT_INPUT_INVALID')
    if (envelope['recordCount'] > MAX_RECORDS or envelope['valueCount'] > MAX_VALUES
            or envelope['plaintextBytes'] > MAX_PLAINTEXT_BYTES):
        raise VaultError('SENSITIVE_VAULT_LIMIT_EXCEEDED')
    return envelope


# --------------------------------------------------------------------------
# Leak path 1: the Agent publish area.
#
# Pure path arithmetic - this module never opens a file.  The rule is stated once
# and in one direction: a vault may be written to the mapping section of the
# internal area and to nowhere else, so a new caller cannot leak by forgetting a
# rule it was never told.
# --------------------------------------------------------------------------
def path_parts(path):
    return [part for part in re.split(r'[\\/]+', str(path)) if part]


def is_publish_path(path, publish_root=PUBLISH_ROOT_NAME):
    """Whether a path lies inside the Agent publish area, by name or by descent."""
    parts = [part.lower() for part in path_parts(path)]
    return any(part == publish_root.lower() for part in parts)


def assert_mapping_target(path, publish_root=PUBLISH_ROOT_NAME, section=MAPPING_SECTION):
    """Classify a write target; raises rather than returning a verdict to ignore.

    Returns the section name it accepted - the concrete place, not a label like
    `'mapping'`, so that this function and its TypeScript twin answer with the
    same value and an agreement table over paths can compare them directly.  The
    publish area is refused *first* and by its own code, because it is the one
    mistake that cannot be undone by moving a file back.
    """
    parts = path_parts(path)
    if not parts or any(part in ('.', '..') for part in parts):
        raise VaultError('SENSITIVE_VAULT_TARGET_FORBIDDEN')
    if is_publish_path(path, publish_root):
        raise VaultError('SENSITIVE_VAULT_PUBLISH_FORBIDDEN')
    if section not in parts or parts.index(section) == len(parts) - 1:
        raise VaultError('SENSITIVE_VAULT_TARGET_FORBIDDEN')
    return section


# --------------------------------------------------------------------------
# Leak path 2: the log.
#
# The filter is duck-typed (`filter(record)` is the whole contract `logging`
# needs) so that this module stays free of a logging import and can be exercised
# by a test that attaches it to a real handler.
# --------------------------------------------------------------------------
SECRET_LABELS = ('master', 'salt', 'nonce', 'key', 'ciphertext', 'value')
# A slice of at least this many characters of a registered form counts as the
# secret too.  A careless logger prints a prefix of a hex blob (`ciphertext[:64]`)
# far more often than it prints the whole thing, and a matcher that only knew
# complete forms would let the first half of an envelope into the log while still
# reporting a clean scan.  Sixteen characters is eight bytes: too short to break
# anything, long enough that an accidental match in ordinary text is not a
# realistic worry - and a false positive only costs a dropped record, which is the
# safe direction.
PARTIAL_MIN_CHARS = 16


class SecretRedactor:
    """Recognises the vault's own secrets in a string, and never echoes them.

    Every form a secret could take on its way into a log is registered: the
    literal string, its hexadecimal spelling (either case) and its URL-safe
    base64, because those are the three shapes a careless `repr()` or a hex dump
    produces.

    Detection is written the hard way round on purpose.  The obvious approach -
    pull the long tokens out of the text and ask whether each one sits inside a
    registered form - needs a rule for where a token starts, and the rule is
    wrong exactly when a label runs into the value (`ct=` is glued to the hex
    that follows, so the token is no longer a slice of anything).  Instead, for
    each form, every window of `PARTIAL_MIN_CHARS` is looked for in the text: a
    longer slice always contains such a window, so this is exact, and it needs no
    guess about the surrounding characters.  A hit is then extended outwards
    until it stops matching that form, so `scrub` removes the whole slice rather
    than the sixteen characters that happened to be tested.

    `hits()` reports labels and positions only - a report that quoted the secret
    would be the leak.
    """

    def __init__(self, labelled):
        self._forms = {}
        for label, secret in labelled:
            for form in _forms_of(secret):
                if form:
                    self._forms.setdefault(form, label)

    def __bool__(self):
        return bool(self._forms)

    @property
    def form_count(self):
        return len(self._forms)

    @staticmethod
    def _extend(text, form, offset, start):
        """Widen a matched window to the whole slice of `form` that it belongs to."""
        begin, cursor = start, offset
        while begin > 0 and cursor > 0 and text[begin - 1] == form[cursor - 1]:
            begin, cursor = begin - 1, cursor - 1
        end, cursor = start + PARTIAL_MIN_CHARS, offset + PARTIAL_MIN_CHARS
        while end < len(text) and cursor < len(form) and text[end] == form[cursor]:
            end, cursor = end + 1, cursor + 1
        return begin, end

    def _spans(self, text):
        """`[(label, start, end), ...]`, including partial forms, largest slice kept."""
        if not isinstance(text, str) or not self._forms:
            return []
        spans = set()
        for form, label in self._forms.items():
            whole = text.find(form)
            while whole >= 0:
                spans.add((label, whole, whole + len(form)))
                whole = text.find(form, whole + 1)
            if len(form) < PARTIAL_MIN_CHARS:
                continue
            for offset in range(len(form) - PARTIAL_MIN_CHARS + 1):
                window = form[offset:offset + PARTIAL_MIN_CHARS]
                start = text.find(window)
                while start >= 0:
                    begin, end = self._extend(text, form, offset, start)
                    spans.add((label, begin, end))
                    start = text.find(window, start + 1)
        return sorted(spans)

    def hits(self, text):
        """`[(label, position), ...]`, sorted, with no secret in the result."""
        return sorted({(label, start) for label, start, _ in self._spans(text)})

    def scrub(self, text, replacement='[已屏蔽]'):
        """The same string with every registered form replaced."""
        if not isinstance(text, str):
            return text
        spans = self._spans(text)
        if not spans:
            return text
        merged = []
        for label, start, end in sorted(spans, key=lambda span: (span[1], -span[2])):
            if merged and start < merged[-1][2]:
                merged[-1] = (merged[-1][0], merged[-1][1], max(merged[-1][2], end))
            else:
                merged.append((label, start, end))
        out, cursor = [], 0
        for _, start, end in merged:
            out.append(text[cursor:start])
            out.append(replacement)
            cursor = end
        out.append(text[cursor:])
        return ''.join(out)


def _forms_of(secret):
    if isinstance(secret, str):
        raw = secret.encode('utf-8')
        forms = {secret}
    elif isinstance(secret, (bytes, bytearray)):
        raw = bytes(secret)
        forms = set()
    else:
        return set()
    if not raw:
        return set()
    forms.add(raw.hex())
    forms.add(raw.hex().upper())
    forms.add(base64.urlsafe_b64encode(raw).decode('ascii'))
    return forms


class VaultLogFilter:
    """A `logging.Filter` that drops any record carrying vault secrets.

    Fail closed: the record is dropped, not redacted, because a redacted line can
    still carry the surrounding plaintext a leak scan would find, and a lawyer
    reading an audit log is not helped by half a case file.
    """

    def __init__(self, redactor):
        self.redactor = redactor
        self.dropped = 0
        self.seen = 0

    def filter(self, record):
        self.seen += 1
        candidates = [str(getattr(record, 'msg', '')), str(getattr(record, 'args', ''))]
        getter = getattr(record, 'getMessage', None)
        if callable(getter):
            candidates.append(str(getter()))
        if any(self.redactor.hits(candidate) for candidate in candidates):
            self.dropped += 1
            return False
        return True


def log_leaks(lines, redactor):
    """Every line that carries a secret, as `(lineNumber, label)` - never the text."""
    found = []
    for number, line in enumerate(lines, start=1):
        for label, _ in redactor.hits(line):
            found.append((number, label))
    return sorted(set(found))


def contract():
    """The cross-language pin for this layer, for `contracts/sensitive/`."""
    return {'schemaVersion': 1, 'vaultVersion': VAULT_VERSION, 'kdfVersion': KDF_VERSION,
            'cipherVersion': CIPHER_VERSION,
            'kdf': 'HKDF-SHA256', 'cipher': 'AES-256-GCM',
            'saltBytes': SALT_BYTES, 'nonceBytes': NONCE_BYTES, 'tagBytes': TAG_BYTES,
            'keyBytes': KEY_BYTES, 'masterMinBytes': MASTER_MIN_BYTES,
            'recordKinds': list(RECORD_KINDS), 'bases': list(BASES),
            'categoryIds': list(LINKED_CATEGORIES),
            'maxRecords': MAX_RECORDS, 'maxValues': MAX_VALUES,
            'maxPlaintextBytes': MAX_PLAINTEXT_BYTES,
            'mappingSection': MAPPING_SECTION, 'publishRootName': PUBLISH_ROOT_NAME,
            'secretLabels': list(SECRET_LABELS),
            'envelopeFields': ['cipherVersion', 'ciphertext', 'caseId', 'kdfVersion', 'kind',
                               'nonce', 'plaintextBytes', 'recordCount', 'salt', 'tag',
                               'valueCount', 'vaultVersion'],
            # The associated data as parts rather than as a template string: a
            # template would let a reader disagree about whether it shows a
            # control character or four characters, and this is a security
            # boundary rather than documentation.
            'associatedDataParts': ['vaultVersion', 'kind', 'caseId'],
            'associatedDataSeparator': 'U+001F',
            'codes': list(VaultError.CODES)}
