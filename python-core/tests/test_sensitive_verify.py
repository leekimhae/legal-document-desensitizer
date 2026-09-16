"""Mapping integrity verification (T08.1), by contract.

Two halves of this product are claims on disk: T05.4 minted a token per entity and
T05.5 sealed the table that turns a token back into a value.  Neither claim is
readable - a file does not say "my token is unique" or "my tag matches my bytes" -
so the only way to know is to recompute, and this layer is the recomputation.
That makes its tests different in shape from the layers before it: the interesting
cases are all *broken* documents, and each one has to be refused for its own
reason rather than merely refused.

**uniqueness is two questions, not one.**  `TokenTests` checks the entity table -
a duplicate, a mislabelled token, an ordinal that belongs to nobody - and
`FindingTests` checks the occurrences, because a release whose table is perfect
and whose finding prints someone else's token is redacted wrongly and passes a
table-only check.  Both directions are exercised, and each refusal is asserted by
code so "it failed" cannot stand in for "it failed for the stated reason".

**the checksum is recomputed, not compared.**  `EnvelopeTests` flips one bit of
the ciphertext, of the tag and of the nonce, and requires
`SENSITIVE_VAULT_AUTH_FAILED` each time; it also re-seals the recovered plaintext
and requires the bytes back, which is what makes the tag a measurement rather than
a stored value taken on trust.

**case binding is asked twice.**  `BindingTests` transplants an envelope into
another case and requires the refusal, then checks the associated data against the
parts the *contract declares* - separately, because the wrong key refuses first
and would otherwise make the associated data's contribution unobservable.

**a missing key is not a finding about the envelope.**  `CallerErrorTests` pins
that distinction: a short master raises `IntegrityError` rather than being reported
as a bad envelope, so an acceptance cannot mistake its own provisioning failure
for a product defect.
"""
from pathlib import Path
import json
import sys
import unittest

sys.dont_write_bytecode = True
REPO = Path(__file__).absolute().parents[2]
sys.path.insert(0, str(REPO / 'python-core'))
from desensitizer_core.sensitive import verify, vault  # noqa: E402

# Synthetic key material, derived rather than written down: a run of the bytes
# 0..31 would be a substring of more files than one would like, and this file is
# not exempt from the rule it tests.
MASTER = __import__('hashlib').sha256(b't08.1-unit-master').digest()
OTHER = __import__('hashlib').sha256(b't08.1-unit-other').digest()
CASE = 'case-integrity'
NONCE = bytes(vault.NONCE_BYTES)
RECORDS = [{'token': '【姓名1】', 'categoryId': 'name', 'values': ['张三']},
           {'token': '【身份证1】', 'categoryId': 'id_card', 'values': ['110101198503050039']}]


def entities():
    return [{'entityId': 'name-1', 'categoryId': 'name', 'ordinal': 1, 'token': '【姓名1】',
             'basis': 'anchor', 'mentionIds': ['d1:0'], 'documentIds': ['d1']},
            {'entityId': 'id_card-1', 'categoryId': 'id_card', 'ordinal': 1, 'token': '【身份证1】',
             'basis': 'identity', 'mentionIds': ['d1:1'], 'documentIds': ['d1']}]


def documents():
    """The matching occurrences, plus one abstention the layer must not report."""
    return [{'documentId': 'd1', 'textLength': 64, 'findings': [
        {'categoryId': 'name', 'entityId': 'name-1', 'suggestedToken': '【姓名1】'},
        {'categoryId': 'id_card', 'entityId': 'id_card-1', 'suggestedToken': '【身份证1】'},
        {'categoryId': 'name', 'entityId': None, 'suggestedToken': None}]}]


def flip(value, index=0):
    raw = bytearray.fromhex(value)
    raw[index] ^= 0x01
    return bytes(raw).hex()


def sealed(**overrides):
    envelope = vault.CaseVault(CASE, MASTER).seal(RECORDS, nonce=NONCE)
    return {**envelope, **overrides}


class TokenPartsTests(unittest.TestCase):
    """The token grammar itself, including the one character class it excludes."""

    def test_a_well_formed_token_splits_into_its_label_and_ordinal(self):
        self.assertEqual(verify._token_parts('【姓名1】'), ('姓名', 1))
        self.assertEqual(verify._token_parts('【信用代码12】'), ('信用代码', 12))

    def test_full_width_digits_are_not_digits(self):
        # `str.isdigit()` says `１` is a digit, and a verifier that used it would
        # accept a token no other implementation recognises.
        self.assertEqual(verify._token_parts('【姓名\uff11】'), None)
        self.assertEqual(verify._token_parts('【姓名１】'), None)

    def test_ordinal_zero_and_oversized_ordinals_are_refused(self):
        self.assertEqual(verify._token_parts('【姓名0】'), None)
        self.assertEqual(verify._token_parts('【姓名1234567】'), None)

    def test_a_token_without_a_digit_or_without_a_label_is_refused(self):
        for text in ('【姓名】', '【1】', '姓名1', '【姓名1', '姓名1】', '【姓【名1】', '【姓名1】x'):
            with self.subTest(text=text):
                self.assertEqual(verify._token_parts(text), None)

    def test_a_non_string_is_refused_rather_than_coerced(self):
        for value in (None, 1, ['【姓名1】'], {'token': '【姓名1】'}):
            with self.subTest(value=value):
                self.assertEqual(verify._token_parts(value), None)


class TokenTableTests(unittest.TestCase):
    """Uniqueness and consistency over the entity table."""

    def test_a_well_formed_table_verifies(self):
        ok, issues = verify.verify_tokens(entities())
        self.assertTrue(ok)
        self.assertEqual(issues, [])

    def test_the_empty_table_verifies(self):
        # Vacuously true, and deliberately so: "no entities" is not a fault, and a
        # verifier that called it one would refuse every case where nothing was
        # found.
        self.assertEqual(verify.verify_tokens([]), (True, []))

    def test_two_entities_sharing_a_token_are_refused_by_name(self):
        ok, issues = verify.verify_tokens(entities() + [
            {'entityId': 'name-2', 'categoryId': 'name', 'ordinal': 2, 'token': '【姓名1】'}])
        self.assertFalse(ok)
        self.assertEqual([code for code, _ in issues], ['SENSITIVE_INTEGRITY_TOKEN_DUPLICATE'])

    def test_a_token_labelling_another_category_is_refused_by_name(self):
        ok, issues = verify.verify_tokens([dict(entities()[0], categoryId='organization')])
        self.assertFalse(ok)
        self.assertEqual([code for code, _ in issues],
                         ['SENSITIVE_INTEGRITY_TOKEN_LABEL_MISMATCH'])

    def test_a_unique_token_with_a_skipped_ordinal_is_refused_by_name(self):
        # The token is unique and well-formed, so a uniqueness-only check passes
        # it; it is still a lie about how many entities the category has.
        ok, issues = verify.verify_tokens([dict(entities()[0], token='【姓名5】', ordinal=5)])
        self.assertFalse(ok)
        self.assertEqual([code for code, _ in issues],
                         ['SENSITIVE_INTEGRITY_TOKEN_ORDINAL_MISMATCH'])

    def test_a_token_and_entity_that_disagree_about_the_ordinal_are_refused(self):
        ok, issues = verify.verify_tokens([dict(entities()[0], ordinal=2, token='【姓名1】')])
        self.assertFalse(ok)
        self.assertEqual([code for code, _ in issues],
                         ['SENSITIVE_INTEGRITY_TOKEN_ORDINAL_MISMATCH'])

    def test_a_malformed_token_is_refused_by_name(self):
        ok, issues = verify.verify_tokens([dict(entities()[0], token='姓名1')])
        self.assertFalse(ok)
        self.assertEqual([code for code, _ in issues], ['SENSITIVE_INTEGRITY_TOKEN_MALFORMED'])

    def test_a_category_outside_the_catalogue_is_refused_by_name(self):
        ok, issues = verify.verify_tokens([dict(entities()[0], categoryId='passport')])
        self.assertFalse(ok)
        self.assertEqual([code for code, _ in issues], ['SENSITIVE_INTEGRITY_ENTITY_INVALID'])

    def test_a_non_object_entity_is_refused_by_name(self):
        ok, issues = verify.verify_tokens(['【姓名1】'])
        self.assertFalse(ok)
        self.assertEqual([code for code, _ in issues], ['SENSITIVE_INTEGRITY_ENTITY_INVALID'])

    def test_ordinals_are_per_category_not_global(self):
        # Two categories each starting at 1 is correct; a global counter would
        # call the second one a duplicate ordinal.
        ok, _ = verify.verify_tokens(entities())
        self.assertTrue(ok)

    def test_a_non_sequence_is_a_caller_error(self):
        for value in (None, 'entities', {'entities': []}):
            with self.subTest(value=value):
                with self.assertRaises(verify.IntegrityError):
                    verify.verify_tokens(value)


class FindingTests(unittest.TestCase):
    """The occurrence side of the token claim."""

    def test_matching_occurrences_verify(self):
        ok, issues = verify.verify_finding_tokens(documents(), entities())
        self.assertTrue(ok)
        self.assertEqual(issues, [])

    def test_an_abstention_is_not_a_fault(self):
        # The third finding has no entity and no token because the engine declined
        # to place it.  Reporting that as a defect would punish the layer for the
        # behaviour the product requires.
        ok, _ = verify.verify_finding_tokens(documents(), entities())
        self.assertTrue(ok)

    def test_a_finding_printing_another_entity_token_is_refused_by_name(self):
        ok, issues = verify.verify_finding_tokens(
            [{'documentId': 'd1', 'findings': [
                {'categoryId': 'id_card', 'entityId': 'id_card-1', 'suggestedToken': '【姓名1】'}]}],
            entities())
        self.assertFalse(ok)
        self.assertEqual([code for code, _ in issues],
                         ['SENSITIVE_INTEGRITY_FINDING_TOKEN_MISMATCH'])

    def test_a_finding_naming_an_absent_entity_is_refused_by_name(self):
        ok, issues = verify.verify_finding_tokens(
            [{'documentId': 'd1', 'findings': [
                {'categoryId': 'name', 'entityId': 'name-9', 'suggestedToken': '【姓名1】'}]}],
            entities())
        self.assertFalse(ok)
        self.assertEqual([code for code, _ in issues], ['SENSITIVE_INTEGRITY_FINDING_ORPHANED'])

    def test_a_finding_paired_with_only_one_half_is_refused_by_name(self):
        for finding in ({'categoryId': 'name', 'entityId': 'name-1', 'suggestedToken': None},
                        {'categoryId': 'name', 'entityId': None, 'suggestedToken': '【姓名1】'}):
            with self.subTest(finding=finding):
                ok, issues = verify.verify_finding_tokens(
                    [{'documentId': 'd1', 'findings': [finding]}], entities())
                self.assertFalse(ok)
                self.assertEqual([code for code, _ in issues],
                                 ['SENSITIVE_INTEGRITY_FINDING_UNPAIRED'])

    def test_a_finding_disagreeing_with_its_entity_about_the_category_is_refused(self):
        ok, issues = verify.verify_finding_tokens(
            [{'documentId': 'd1', 'findings': [
                {'categoryId': 'organization', 'entityId': 'name-1', 'suggestedToken': '【姓名1】'}]}],
            entities())
        self.assertFalse(ok)
        self.assertEqual([code for code, _ in issues],
                         ['SENSITIVE_INTEGRITY_FINDING_TOKEN_MISMATCH'])


class EnvelopeTests(unittest.TestCase):
    """The ciphertext checksum: recomputed, not compared."""

    def test_an_honest_envelope_verifies_and_the_bytes_come_back(self):
        measurement = verify.verify_envelope(sealed(), MASTER)
        self.assertTrue(measurement['opened'])
        self.assertTrue(measurement['resealed'])
        self.assertTrue(measurement['digestMatches'])
        self.assertEqual(measurement['recordCount'], len(RECORDS))
        self.assertEqual(measurement['payloadCaseId'], CASE)
        # GCM is a stream cipher, so the ciphertext is exactly as long as the
        # plaintext; a reseal that inflated it would show here.
        self.assertEqual(measurement['ciphertextBytes'], measurement['plaintextBytes'])

    def test_one_flipped_ciphertext_byte_is_refused(self):
        with self.assertRaises(vault.VaultError) as caught:
            verify.verify_envelope(sealed(ciphertext=flip(sealed()['ciphertext'])), MASTER)
        self.assertEqual(caught.exception.code, 'SENSITIVE_VAULT_AUTH_FAILED')

    def test_one_flipped_tag_byte_is_refused(self):
        with self.assertRaises(vault.VaultError) as caught:
            verify.verify_envelope(sealed(tag=flip(sealed()['tag'])), MASTER)
        self.assertEqual(caught.exception.code, 'SENSITIVE_VAULT_AUTH_FAILED')

    def test_one_flipped_nonce_byte_is_refused(self):
        with self.assertRaises(vault.VaultError) as caught:
            verify.verify_envelope(sealed(nonce=flip(sealed()['nonce'])), MASTER)
        self.assertEqual(caught.exception.code, 'SENSITIVE_VAULT_AUTH_FAILED')

    def test_every_byte_position_of_the_tag_matters(self):
        # A single-byte spot check could pass by luck on a construction that only
        # authenticated part of the tag.
        envelope, original = sealed(), sealed()['tag']
        for index in range(len(bytes.fromhex(original))):
            with self.subTest(index=index):
                with self.assertRaises(vault.VaultError):
                    verify.verify_envelope({**envelope, 'tag': flip(original, index)}, MASTER)

    def test_a_wrong_master_of_sufficient_length_does_not_verify(self):
        with self.assertRaises(vault.VaultError) as caught:
            verify.verify_envelope(sealed(), OTHER)
        self.assertEqual(caught.exception.code, 'SENSITIVE_VAULT_AUTH_FAILED')

    def test_an_envelope_missing_a_field_is_refused_before_the_cipher(self):
        envelope = sealed()
        del envelope['tag']
        with self.assertRaises(vault.VaultError) as caught:
            verify.verify_envelope(envelope, MASTER)
        self.assertEqual(caught.exception.code, 'SENSITIVE_VAULT_INPUT_INVALID')

    def test_a_non_object_envelope_is_a_caller_error(self):
        for value in (None, 'envelope', []):
            with self.subTest(value=value):
                with self.assertRaises(verify.IntegrityError):
                    verify.verify_envelope(value, MASTER)


class BindingTests(unittest.TestCase):
    """Case binding, measured through both of its mechanisms."""

    def test_the_associated_data_agrees_with_what_the_contract_declares(self):
        binding = verify.verify_case_binding(sealed(), MASTER, CASE)
        self.assertTrue(binding['associatedDataAgrees'])
        self.assertTrue(binding['engineMatchesDeclaration'])
        self.assertTrue(binding['opened'])
        self.assertEqual(binding['keyBytes'], vault.KEY_BYTES)
        self.assertEqual(binding['declaredParts'], list(vault.contract()['associatedDataParts']))

    def test_an_envelope_relabelled_into_another_case_is_refused(self):
        with self.assertRaises(vault.VaultError) as caught:
            verify.verify_case_binding(sealed(caseId=CASE + '-other'), MASTER, CASE)
        self.assertEqual(caught.exception.code, 'SENSITIVE_VAULT_REALM_MISMATCH')

    def test_an_envelope_relabelled_and_verified_as_that_case_is_also_refused(self):
        # The sharp end: the caller accepts the new name too, so the only thing
        # left to refuse it is the cipher - the key is bound to the case id, so
        # the relabelled envelope does not open.
        other = sealed(caseId=CASE + '-other')
        with self.assertRaises(vault.VaultError) as caught:
            verify.verify_case_binding(other, MASTER, CASE + '-other')
        self.assertEqual(caught.exception.code, 'SENSITIVE_VAULT_AUTH_FAILED')

    def test_an_envelope_carrying_another_cases_salt_is_refused(self):
        with self.assertRaises(vault.VaultError) as caught:
            verify.verify_case_binding(sealed(salt=vault.CaseVault(CASE, MASTER).salt.hex()),
                                       MASTER, CASE)
        self.assertEqual(caught.exception.code, 'SENSITIVE_VAULT_AUTH_FAILED')

    def test_the_right_key_for_the_right_case_opens_it(self):
        # The control for every refusal above: the same call with the honest
        # envelope succeeds, so the refusals are about the mutations rather than
        # about the function refusing everything.
        self.assertTrue(verify.verify_case_binding(sealed(), MASTER, CASE)['opened'])


class AggregateTests(unittest.TestCase):
    """All three claims over one mapping, with the aggregation's own rules."""

    def test_an_honest_mapping_passes_all_three_claims(self):
        answer = verify.verify_mapping(CASE, MASTER, sealed(), entities(), documents())
        self.assertTrue(answer['ok'])
        self.assertEqual(answer['claims'],
                         {'tokens': True, 'envelope': True, 'binding': True})
        self.assertEqual(answer['issues'], [])

    def test_a_token_fault_does_not_hide_a_sound_envelope(self):
        # The claims are independent, so one wrong table must not make the other
        # two unanswerable - a lawyer needs to know which part is wrong.
        answer = verify.verify_mapping(CASE, MASTER, sealed(), entities() + [
            {'entityId': 'name-2', 'categoryId': 'name', 'ordinal': 2, 'token': '【姓名1】'}],
            documents())
        self.assertFalse(answer['ok'])
        self.assertEqual(answer['claims']['envelope'], True)
        self.assertEqual(answer['claims']['binding'], True)
        self.assertEqual(answer['claims']['tokens'], False)

    def test_a_tampered_ciphertext_is_reported_against_the_right_claim(self):
        answer = verify.verify_mapping(CASE, MASTER, sealed(ciphertext=flip(sealed()['ciphertext'])),
                                       entities(), documents())
        self.assertFalse(answer['ok'])
        self.assertEqual(answer['claims']['tokens'], True)
        self.assertEqual(answer['claims']['envelope'], False)
        self.assertEqual(answer['claims']['binding'], False)
        self.assertIn('SENSITIVE_VAULT_AUTH_FAILED', [code for code, _ in answer['issues']])

    def test_a_null_claim_means_the_check_did_not_run(self):
        # `None` rather than `True`: "we did not look" and "we looked and it was
        # fine" are different statements, and merging them would let the
        # aggregate report a clean bill of health for a check that never ran.
        answer = verify.verify_mapping(CASE, MASTER, sealed())
        self.assertIsNone(answer['claims']['tokens'])
        self.assertTrue(answer['claims']['envelope'])
        self.assertTrue(answer['claims']['binding'])
        self.assertTrue(answer['ok'])

    def test_an_envelope_only_audit_is_a_real_request(self):
        # "Is this file still the file it was" needs no entity table.
        answer = verify.verify_mapping(CASE, MASTER, sealed(ciphertext=flip(sealed()['ciphertext'])))
        self.assertFalse(answer['ok'])
        self.assertIsNone(answer['claims']['tokens'])

    def test_every_issue_code_the_layer_mints_is_in_its_own_vocabulary(self):
        for code in verify.ISSUE_CODES:
            with self.subTest(code=code):
                self.assertIsInstance(code, str)
                self.assertTrue(code.startswith('SENSITIVE_'))

    def test_the_contract_lists_the_codes_and_labels_the_engine_uses(self):
        contract = verify.contract()
        self.assertEqual(contract['integrityVersion'], verify.INTEGRITY_VERSION)
        self.assertEqual(contract['claims'], list(verify.CLAIMS))
        self.assertEqual(contract['issueCodes'], list(verify.ISSUE_CODES))
        self.assertEqual(contract['vaultCodes'], list(vault.VaultError.CODES))
        self.assertEqual(contract['tokenIssueCodes'], list(verify.TOKEN_ISSUE_CODES))
        self.assertEqual(len(contract['tokenLabels']),
                         len(__import__('desensitizer_core.sensitive.categories',
                                        fromlist=['CATEGORIES']).CATEGORIES))


class CallerErrorTests(unittest.TestCase):
    """A request the layer cannot perform is not a finding about the document."""

    def test_a_short_master_is_a_caller_error_not_a_bad_envelope(self):
        with self.assertRaises(verify.IntegrityError) as caught:
            verify.verify_envelope(sealed(), b'x' * (vault.MASTER_MIN_BYTES - 1))
        self.assertEqual(caught.exception.code, 'SENSITIVE_INTEGRITY_KEY_MISSING')

    def test_an_unknown_code_is_refused_rather_than_accepted(self):
        with self.assertRaises(ValueError):
            verify.IntegrityError('SENSITIVE_VAULT_AUTH_FAILED')

    def test_every_declared_integrity_code_can_be_constructed(self):
        for code in verify.IntegrityError.CODES:
            with self.subTest(code=code):
                self.assertEqual(verify.IntegrityError(code).code, code)


if __name__ == '__main__':
    unittest.main()
