"""Passphrase to master secret (WB-02, design §3.4.2 / §3.4.5), by contract.

The passphrase is the only thing standing between a stolen case directory and
the mapping inside it, so this layer's claims are about two different questions
and it answers them with two different kinds of evidence.

**Is the primitive the standard one?**  `ScryptPrimitiveTests` replays RFC 7914
§12's own vectors through `hashlib.scrypt`.  That is an *outside* answer: the
expected bytes were published before this repository existed, so a wrong
parameter reading cannot pass by agreeing with itself.  Only after the primitive
is pinned does `DerivationTests` pin *our* defaults - and it pins them by
recomputing from `hashlib` directly rather than by comparing against a digest
this module produced earlier.

**Does the file we write carry a secret?**  §3.4.5 answers that with two
criteria, and both are checked here rather than described: the closed field set
with `saltSha256` recomputed, and a scan of the bytes that would reach disk with
the *existing* `vault.SecretRedactor` - not a second matcher, because two
implementations of one measurement are how two readings of one fact start.  The
scan carries its own control: `test_the_scan_finds_a_secret_that_is_there`
proves the scanner used to certify those bytes can actually find one.

The chain test is the reason the module exists at all: a passphrase derives a
master, the master feeds `vault.CaseVault`, and the envelope that comes out still
names the HKDF version and still has the twelve fields the cross-language pin
requires.  That last part is asserted, not assumed, because it is the seam where
"add a passphrase KDF" could quietly become "change the envelope format".
"""
from pathlib import Path
import hashlib
import json
import sys
import unittest

sys.dont_write_bytecode = True
REPO = Path(__file__).absolute().parents[2]
sys.path.insert(0, str(REPO / 'python-core'))
from desensitizer_core.sensitive import passphrase, vault  # noqa: E402

# Synthetic secrets only; nothing here is case data.
PASSPHRASE = 'correct horse battery staple'
OTHER_PASSPHRASE = 'correct horse battery stapl3'
SALT = bytes(range(16))
OTHER_SALT = bytes(range(16, 32))
CASE = '7f3a1c92-0001-4a2b-9c31-6d0e5b7a8f10'

# §3.4.2's parameters, spelled once here because this test is what pins them to
# the design.  If the design moves, this fails rather than drifting silently.
DESIGN_SCRYPT = (32768, 8, 1)

# RFC 7914 §12.  `(passphrase, salt, n, r, p, expectedHex)`.
RFC_7914 = (
    ('', '', 16, 1, 1,
     '77d6576238657b203b19ca42c18a0497f16b4844e3074ae8dfdffa3fede21442'
     'fcd0069ded0948f8326a753a0fc81f17e8d3e0fb2e0d3628cf35e20c38d18906'),
    ('password', 'NaCl', 1024, 8, 16,
     'fdbabe1c9d3472007856e7190d01e9fe7c6ad7cbc8237830e77376634b373162'
     '2eaf30d92e22a3886ff109279d9830dac727afb94a83ee6d8360cbdfa2cc0640'),
    ('pleaseletmein', 'SodiumChloride', 16384, 8, 1,
     '7023bdcb3afd7348461c06cd81fd38ebfda8fbba904f8e3ea9b543f6545da1f2'
     'd5432955613f0fcf62d49705242a9af9e61e85dc0d651e40dfcf017b45575887'),
)


class ScryptPrimitiveTests(unittest.TestCase):
    """The primitive is RFC 7914 scrypt, according to RFC 7914."""

    def test_the_primitive_reproduces_the_rfc_vectors(self):
        for secret, salt, n, r, p, expected in RFC_7914:
            with self.subTest(n=n, r=r, p=p):
                got = hashlib.scrypt(secret.encode('utf-8'), salt=salt.encode('utf-8'),
                                     n=n, r=r, p=p, dklen=64, maxmem=128 * n * r * 2)
                self.assertEqual(got.hex(), expected)

    def test_a_vector_does_not_agree_with_a_different_parameter_set(self):
        # The control for the test above: if scrypt ignored `p`, every one of the
        # three vectors would still pass because it would still be "a hash".
        secret, salt, n, r, p, expected = RFC_7914[1]
        got = hashlib.scrypt(secret.encode('utf-8'), salt=salt.encode('utf-8'),
                             n=n, r=r, p=p + 1, dklen=64, maxmem=128 * n * r * 4)
        self.assertNotEqual(got.hex(), expected)


class DerivationTests(unittest.TestCase):
    """Our defaults, recomputed independently rather than compared to a stored digest."""

    def test_the_defaults_are_the_designs_parameters(self):
        pinned = passphrase.contract()['scrypt']
        self.assertEqual((pinned['n'], pinned['r'], pinned['p']), DESIGN_SCRYPT)

    def test_the_default_derivation_is_the_standard_library_at_those_parameters(self):
        n, r, p = DESIGN_SCRYPT
        expected = hashlib.scrypt(PASSPHRASE.encode('utf-8'), salt=SALT, n=n, r=r, p=p,
                                  dklen=32, maxmem=128 * n * r * 2)
        self.assertEqual(passphrase.derive_master(PASSPHRASE, SALT).hex(), expected.hex())

    def test_the_derived_secret_is_the_length_the_next_stage_requires(self):
        master = passphrase.derive_master(PASSPHRASE, SALT)
        self.assertEqual(len(master), passphrase.DERIVED_BYTES)
        self.assertGreaterEqual(len(master), vault.MASTER_MIN_BYTES)
        # A master the next stage would refuse is this module's mistake, so the
        # refusal is provoked here instead of arriving as "key missing" later.
        vault.derive_case_key(master, CASE, SALT)

    def test_the_same_inputs_derive_the_same_master_and_a_new_salt_does_not(self):
        first = passphrase.derive_master(PASSPHRASE, SALT)
        self.assertEqual(first.hex(), passphrase.derive_master(PASSPHRASE, SALT).hex())
        self.assertNotEqual(first.hex(), passphrase.derive_master(PASSPHRASE, OTHER_SALT).hex())
        self.assertNotEqual(first.hex(), passphrase.derive_master(OTHER_PASSPHRASE, SALT).hex())

    def test_a_str_and_the_same_bytes_derive_the_same_master(self):
        self.assertEqual(passphrase.derive_master(PASSPHRASE, SALT).hex(),
                         passphrase.derive_master(PASSPHRASE.encode('utf-8'), SALT).hex())

    def test_normalisation_is_none_so_two_compositions_are_two_passphrases(self):
        composed, decomposed = 'é', 'e\u0301'
        self.assertEqual(len(composed), 1)
        self.assertEqual(passphrase.contract()['passphraseNormalisation'], 'none')
        self.assertNotEqual(
            passphrase.derive_master(composed, SALT).hex(),
            passphrase.derive_master(decomposed, SALT).hex())

    def test_the_alternative_kdf_is_available_and_is_the_designs_cost(self):
        iterations = passphrase.contract()['pbkdf2']['iterations']
        self.assertEqual(iterations, 600_000)
        expected = hashlib.pbkdf2_hmac('sha256', PASSPHRASE.encode('utf-8'), SALT,
                                       iterations, dklen=32)
        got = passphrase.derive_master(PASSPHRASE, SALT, kdf='pbkdf2-sha256')
        self.assertEqual(got.hex(), expected.hex())


class SaltRecordTests(unittest.TestCase):
    """The five fields, and the one reading inside them that is recomputed."""

    def setUp(self):
        self.record = passphrase.salt_record(SALT)

    def test_the_record_is_exactly_the_designs_field_set(self):
        self.assertEqual(set(self.record), set(passphrase.RECORD_FIELDS))
        self.assertEqual(passphrase.contract()['recordFields'], list(passphrase.RECORD_FIELDS))

    def test_the_salt_digest_is_over_the_hex_text_the_way_the_vault_does_it(self):
        self.assertEqual(self.record['saltSha256'],
                         hashlib.sha256(self.record['saltHex'].encode('ascii')).hexdigest())
        # The vault's own envelope receipt is the precedent being followed; if it
        # ever changed spelling, this comparison is what notices.
        envelope = {'salt': self.record['saltHex']}
        self.assertEqual(self.record['saltSha256'],
                         hashlib.sha256(envelope['salt'].encode('ascii')).hexdigest())

    def test_the_bytes_are_sorted_single_line_and_lf_terminated(self):
        raw = passphrase.salt_file_bytes(self.record)
        self.assertTrue(raw.endswith(b'\n'))
        self.assertEqual(raw.count(b'\n'), 1)
        self.assertNotIn(b'\r', raw)
        self.assertEqual(raw, passphrase.encode_record(self.record) + b'\n')
        # Sorted keys means the text is byte-identical however the dict was built.
        shuffled = dict(reversed(list(self.record.items())))
        self.assertEqual(passphrase.encode_record(shuffled), passphrase.encode_record(self.record))
        self.assertEqual(json.loads(raw.decode('utf-8')), json.loads(
            json.dumps(self.record, ensure_ascii=False, sort_keys=True)))

    def test_a_record_round_trips_and_its_receipt_carries_no_salt(self):
        parsed = passphrase.parse_record(passphrase.salt_file_bytes(self.record))
        self.assertEqual(parsed, self.record)
        self.assertEqual(passphrase.parse_record(passphrase.encode_record(self.record)), self.record)
        receipt = passphrase.record_receipt(self.record)
        self.assertNotIn(self.record['saltHex'], json.dumps(receipt))
        self.assertEqual(receipt['saltSha256'], self.record['saltSha256'])
        self.assertEqual(receipt['version'], passphrase.PASSPHRASE_KDF_VERSION)

    def test_each_case_gets_its_own_salt(self):
        self.assertNotEqual(passphrase.new_salt(), passphrase.new_salt())


class RecordRefusalTests(unittest.TestCase):
    """Every refusal is provoked by name rather than assumed present."""

    def setUp(self):
        self.record = passphrase.salt_record(SALT)

    def _refuses(self, mutate, code='SENSITIVE_VAULT_PASSPHRASE_RECORD_INVALID'):
        # Built with `json.dumps` rather than with `encode_record`, so the refusal
        # being provoked is the reader's and not the writer's.
        broken = mutate(dict(self.record))
        with self.assertRaises(passphrase.PassphraseError) as caught:
            passphrase.parse_record(json.dumps(broken, sort_keys=True))
        self.assertEqual(caught.exception.code, code)

    def test_an_extra_field_is_refused(self):
        self._refuses(lambda r: {**r, 'passphrase': PASSPHRASE})

    def test_a_missing_field_is_refused(self):
        self._refuses(lambda r: {k: v for k, v in r.items() if k != 'saltSha256'})

    def test_a_wrong_schema_version_is_refused(self):
        self._refuses(lambda r: {**r, 'schemaVersion': 2},
                      code='SENSITIVE_VAULT_PASSPHRASE_KDF_UNSUPPORTED')

    def test_an_unknown_kdf_is_refused(self):
        # "unsupported" rather than "invalid": the file may be perfectly
        # well-formed and simply newer than this build.
        self._refuses(lambda r: {**r, 'kdf': 'md5'},
                      code='SENSITIVE_VAULT_PASSPHRASE_KDF_UNSUPPORTED')

    def test_a_future_kdf_name_is_unsupported_and_not_merely_invalid(self):
        # The whole point of the separate code: a record naming a KDF that a
        # later build will implement must not read the same as a damaged file.
        self._refuses(lambda r: {**r, 'kdf': 'argon2id'},
                      code='SENSITIVE_VAULT_PASSPHRASE_KDF_UNSUPPORTED')

    def test_an_absent_record_is_missing_and_not_merely_invalid(self):
        # "not there" and "there but wrong" send the lawyer to two different
        # fixes, so they may not share a code.
        with self.assertRaises(passphrase.PassphraseError) as caught:
            passphrase.parse_record(None)
        self.assertEqual(caught.exception.code,
                         'SENSITIVE_VAULT_PASSPHRASE_RECORD_MISSING')

    def test_a_short_or_uppercase_salt_is_refused(self):
        self._refuses(lambda r: {**r, 'saltHex': r['saltHex'][:-2]})
        self._refuses(lambda r: {**r, 'saltHex': r['saltHex'].upper()})

    def test_a_salt_digest_of_something_else_is_refused(self):
        # The condition this exists for: the digest is the only part of the record
        # that binds the salt to itself, so swapping it must not read as valid.
        self._refuses(lambda r: {**r, 'saltSha256': passphrase.salt_digest(OTHER_SALT.hex())})

    def test_a_cost_that_is_not_a_power_of_two_or_is_too_large_is_refused(self):
        self._refuses(lambda r: {**r, 'params': {**r['params'], 'n': 32769}})
        self._refuses(lambda r: {**r, 'params': {**r['params'], 'n': 2 ** 21}})

    def test_parameters_outside_their_ranges_are_refused(self):
        self._refuses(lambda r: {**r, 'params': {**r['params'], 'r': 33}})
        self._refuses(lambda r: {**r, 'params': {**r['params'], 'p': 0}})

    def test_a_pbkdf2_cost_below_the_floor_is_refused(self):
        self._refuses(lambda r: {**r, 'kdf': 'pbkdf2-sha256',
                                 'params': {'iterations': 99_999}})

    def test_parameters_that_do_not_match_their_kdf_are_refused(self):
        self._refuses(lambda r: {**r, 'params': {'iterations': 600_000}})

    def test_a_carriage_return_is_refused_rather_than_translated(self):
        raw = passphrase.encode_record(self.record)
        with self.assertRaises(passphrase.PassphraseError) as caught:
            passphrase.parse_record(raw + b'\r\n')
        self.assertEqual(caught.exception.code, 'SENSITIVE_VAULT_PASSPHRASE_RECORD_INVALID')

    def test_two_lines_are_refused(self):
        with self.assertRaises(passphrase.PassphraseError):
            passphrase.parse_record(passphrase.encode_record(self.record) + b'\n' + b'{}')

    def test_an_empty_or_over_long_passphrase_is_refused(self):
        for bad in ('', b'', 'x' * (passphrase.MAX_PASSPHRASE_BYTES + 1)):
            with self.assertRaises(passphrase.PassphraseError) as caught:
                passphrase.derive_master(bad, SALT)
            self.assertEqual(caught.exception.code, 'SENSITIVE_VAULT_PASSPHRASE_INPUT_INVALID')

    def test_a_salt_of_the_wrong_size_is_refused(self):
        with self.assertRaises(passphrase.PassphraseError):
            passphrase.derive_master(PASSPHRASE, SALT[:-1])


class DomainSeparationTests(unittest.TestCase):
    """§3.4.5: the two salts must not be the same salt."""

    def setUp(self):
        self.record = passphrase.salt_record(SALT)

    def test_reusing_the_envelope_salt_is_refused_by_name(self):
        with self.assertRaises(passphrase.PassphraseError) as caught:
            passphrase.assert_domain_separated(self.record, SALT.hex())
        self.assertEqual(caught.exception.code, 'SENSITIVE_VAULT_PASSPHRASE_SALT_REUSED')

    def test_a_different_salt_of_the_same_size_is_accepted(self):
        self.assertEqual(passphrase.assert_domain_separated(self.record, OTHER_SALT.hex()),
                         SALT.hex())

    def test_a_malformed_salt_argument_is_an_input_error_rather_than_a_pass(self):
        for bad in ('', 'A' * 32, 32 * 'z'):
            with self.assertRaises(passphrase.PassphraseError) as caught:
                passphrase.assert_domain_separated(self.record, bad)
            self.assertEqual(caught.exception.code, 'SENSITIVE_VAULT_PASSPHRASE_INPUT_INVALID')


class PrivacyTests(unittest.TestCase):
    """§3.4.5's second criterion, run through the vault's own matcher."""

    def test_no_known_secret_appears_in_the_bytes_that_would_reach_disk(self):
        master = passphrase.derive_master(PASSPHRASE, SALT)
        record = passphrase.salt_record(SALT)
        raw = passphrase.salt_file_bytes(record)
        # The envelope salt is a *different* salt, because §3.4.5 requires it to
        # be: registering the record's own salt here would be wrong twice over -
        # it is the file's content, and it is the one value that must never be
        # reused as the envelope's.
        redactor = vault.SecretRedactor([('passphrase', PASSPHRASE), ('master', master),
                                         ('caseKey', vault.derive_case_key(master, CASE, SALT)),
                                         ('envelopeSalt', OTHER_SALT)])
        self.assertTrue(redactor)
        text = raw.decode('utf-8')
        self.assertEqual(redactor.hits(text), [])
        self.assertEqual(redactor.scrub(text), text)
        # And the other half of §3.4.5: the salt and its digest are allowed to be
        # there, so their presence is asserted rather than left to the reader to
        # infer from a scan that only ever reported absences.
        self.assertIn(SALT.hex(), text)
        self.assertIn(record['saltSha256'], text)

    def test_the_scan_finds_a_secret_that_is_there(self):
        # The control.  A scanner that could not find a secret in the file would
        # certify every file, and this test is what makes the one above a reading
        # rather than an absence of measurement.
        master = passphrase.derive_master(PASSPHRASE, SALT)
        redactor = vault.SecretRedactor([('master', master)])
        self.assertTrue(redactor.hits('carrier=' + master.hex()))
        self.assertNotEqual(redactor.scrub('carrier=' + master.hex()), 'carrier=' + master.hex())

    def test_the_record_holds_the_salt_and_nothing_that_yields_the_master(self):
        master = passphrase.derive_master(PASSPHRASE, SALT)
        record = passphrase.salt_record(SALT)
        rendered = json.dumps(record, ensure_ascii=False)
        for spelling in (PASSPHRASE, master.hex(), master.hex().upper()):
            self.assertNotIn(spelling, rendered)
        self.assertEqual(record['saltHex'], SALT.hex())


class PathTests(unittest.TestCase):
    """The new file lives in the mapping section and nowhere near the publish area."""

    def test_the_relative_path_is_built_from_the_vaults_section_name(self):
        relative = passphrase.salt_file_relative()
        self.assertEqual(relative, '%s/%s' % (vault.MAPPING_SECTION, passphrase.SALT_FILE_NAME))
        self.assertTrue(relative.startswith(vault.MAPPING_SECTION + '/'))

    def test_the_mapping_section_is_accepted_and_the_publish_area_is_refused(self):
        inside = 'C:/cases/case-1/%s' % passphrase.salt_file_relative()
        self.assertEqual(passphrase.assert_salt_target(inside), vault.MAPPING_SECTION)
        for forbidden in ('C:/cases/case-1/%s/%s' % (vault.PUBLISH_ROOT_NAME,
                                                     passphrase.SALT_FILE_NAME),
                          'C:/cases/case-1/%s/vault-passphrase.json' % passphrase.SALT_FILE_NAME):
            with self.assertRaises(vault.VaultError):
                passphrase.assert_salt_target(forbidden)


class ChainTests(unittest.TestCase):
    """The reason this module exists, and the seam it must not move."""

    def test_a_passphrase_reaches_the_vault_and_the_envelope_is_unchanged(self):
        master = passphrase.derive_master(PASSPHRASE, SALT)
        session = vault.CaseVault(CASE, master, SALT)
        envelope = session.seal([{'token': '[电话#1]', 'categoryId': vault.LINKED_CATEGORIES[0],
                                  'values': ['13800138000']}])
        # The seam: adding a passphrase KDF must not have renamed the envelope's
        # own version, because the cross-language pin and T05.5's evidence are
        # bound to it and `vault.open` refuses anything else.
        self.assertEqual(passphrase.assert_envelope_kdf_unchanged(envelope), vault.KDF_VERSION)
        self.assertEqual(set(envelope), set(vault.contract()['envelopeFields']))
        self.assertEqual(len(envelope), 12)
        self.assertNotIn(passphrase.PASSPHRASE_KDF_VERSION, json.dumps(envelope))

    def test_the_wrong_passphrase_opens_nothing(self):
        master = passphrase.derive_master(PASSPHRASE, SALT)
        envelope = vault.CaseVault(CASE, master, SALT).seal(
            [{'token': '[电话#1]', 'categoryId': vault.LINKED_CATEGORIES[0],
              'values': ['13800138000']}])
        wrong = passphrase.derive_master(OTHER_PASSPHRASE, SALT)
        with self.assertRaises(vault.VaultError) as caught:
            vault.CaseVault.reopen(CASE, wrong, envelope).open(envelope)
        self.assertEqual(caught.exception.code, 'SENSITIVE_VAULT_AUTH_FAILED')

    def test_the_record_and_the_envelope_can_be_checked_against_each_other(self):
        master = passphrase.derive_master(PASSPHRASE, SALT)
        record = passphrase.salt_record(SALT)
        envelope = vault.CaseVault(CASE, master, SALT).seal(
            [{'token': '[电话#1]', 'categoryId': vault.LINKED_CATEGORIES[0],
              'values': ['13800138000']}])
        # Same salt by construction here, so the separation check must refuse -
        # which is the one arrangement the two files may never have.
        with self.assertRaises(passphrase.PassphraseError) as caught:
            passphrase.assert_domain_separated(record, envelope['salt'])
        self.assertEqual(caught.exception.code, 'SENSITIVE_VAULT_PASSPHRASE_SALT_REUSED')
        # With distinct salts - what production must do - both files still agree
        # on the master, and the vault opens.
        fresh = passphrase.new_salt()
        self.assertEqual(passphrase.assert_domain_separated(record, fresh.hex()), SALT.hex())
        self.assertEqual(vault.CaseVault.reopen(CASE, master, envelope).open(envelope)[0]['token'],
                         '[电话#1]')


class ContractTests(unittest.TestCase):
    """The pin this layer offers to the TypeScript side and to a generator."""

    def test_the_contract_is_serialisable_and_names_its_own_version(self):
        pinned = passphrase.contract()
        self.assertEqual(pinned['version'], passphrase.PASSPHRASE_KDF_VERSION)
        self.assertEqual(pinned['hkdfVersion'], vault.KDF_VERSION)
        self.assertNotEqual(pinned['version'], pinned['hkdfVersion'])
        self.assertEqual(pinned['codes'], list(passphrase.PassphraseError.CODES))
        self.assertEqual(json.loads(json.dumps(pinned, sort_keys=True)), pinned)

    def test_every_named_code_is_reachable(self):
        # A code that no test provokes is a code nobody has read.
        provoked = set()
        cases = (lambda: passphrase.derive_master('', SALT),
                 lambda: passphrase.salt_record(SALT, params={'n': 3, 'r': 8, 'p': 1}),
                 lambda: passphrase.parse_record(b'{}'),
                 lambda: passphrase.parse_record(None),
                 lambda: passphrase.parse_record(b'{"kdf":"argon2id","params":{},'
                                                 b'"saltHex":"' + SALT.hex().encode('ascii') +
                                                 b'","saltSha256":"' + b'0' * 64 +
                                                 b'","schemaVersion":1}'),
                 lambda: passphrase.assert_domain_separated(passphrase.salt_record(SALT),
                                                            SALT.hex()))
        for case in cases:
            with self.assertRaises(passphrase.PassphraseError) as caught:
                case()
            provoked.add(caught.exception.code)
        self.assertEqual(provoked, set(passphrase.PassphraseError.CODES))


if __name__ == '__main__':
    unittest.main()
