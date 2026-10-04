"""The dedicated recovery flow (T08.2), by contract.

Every other layer in this package answers a question.  This one *produces a
plaintext*, so its tests are mostly about permission, and permission is awkward
to test because the interesting failures all look the same from outside: nothing
was written, the session is shut, and no key is left.  A caller cannot tell "it
refused before deriving" from "it derived and then refused", and a test that only
asserted "nothing was written" would pass for both.

So the tests below assert the *state that distinguishes them*:

**the warning is composed, not accepted.**  `PromptTests` reads the challenge the
engine issues and checks that it says every fact the vocabulary names and nothing
else, that the sentence for each fact is non-empty, and that the counts in it come
from the envelope.  A caller has no way to pass a smaller number than it is about
to reveal, which is the failure the composition rule exists to prevent.

**confirming means acknowledging this warning.**  `ConfirmationTests` separates
four ways to be wrong - an acknowledgement with no warning body, a body that has
been edited, a digest belonging to some other warning, and no acknowledgement at
all - because merging them would make a tampered warning indistinguishable from a
mistyped one.

**a forbidden destination costs nothing.**  `TargetTests` requires the publish
area to be refused by its own code, and `GrantTests` requires that this refusal
does *not* spend the confirmation: no key was derived, so no use occurred.  The
same tests assert the converse for a failed decryption, where the key *was*
derived and the grant therefore is spent - those two cases are the pair that gives
the fourth criterion its meaning.

**closure is observable.**  `FailSafeTests` asserts that the key is gone, the
destination was never created and the staging file was removed, and it asserts the
counters that prove the flow got as far as decrypting before it failed.  Without
the counters, "nothing was written" is satisfied by refusing at the first gate.
"""
import hashlib
import json
import os
import sys
import tempfile
import unittest
from pathlib import Path

sys.dont_write_bytecode = True
REPO = Path(__file__).absolute().parents[2]
sys.path.insert(0, str(REPO / 'python-core'))
from desensitizer_core.sensitive import recovery, vault  # noqa: E402


def _master(label='unit'):
    """Synthetic key material, derived rather than written down.

    `bytes(range(32))` would be the obvious choice and is the wrong one: an
    acceptance scans a disk for this material, and a run of the bytes 0..31 is a
    substring of more files than one would like.
    """
    return hashlib.sha256(('t08.2-unit-%s' % label).encode('utf-8')).digest()


def _records():
    return [{'token': '【姓名1】', 'categoryId': 'name', 'values': ['张三']},
            {'token': '【身份证1】', 'categoryId': 'id_card', 'values': ['110101198503050039']}]


CASE = 'case-unit'


def _recovery_commit_context():
    return {'operationId': '12345678-1234-4234-8234-123456789abc',
            'requestDigest': '1' * 64, 'inputDigest': '2' * 64, 'preStateDigest': None}


def _envelope(case_id=CASE, master=None):
    return vault.CaseVault(case_id, master or _master()).seal(
        _records(), nonce=bytes(vault.NONCE_BYTES))


class _Workspace(unittest.TestCase):
    """A scratch case root holding only the internal section recovery writes to."""

    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        self.root = Path(self._tmp.name)
        self.section = self.root / recovery.RECOVERY_SECTION
        self.section.mkdir(parents=True, exist_ok=True)
        self.target = self.section / recovery.RECOVERED_NAME
        self.master = _master()
        self.envelope = _envelope(master=self.master)

    def session(self, **kwargs):
        return recovery.open_session(kwargs.pop('case_id', CASE),
                                     kwargs.pop('envelope', self.envelope))

    def confirmed(self, actor='刘律师'):
        """A session brought to the confirmed state, with its grant."""
        session = self.session()
        challenge = session.challenge
        grant = session.confirm({'warningSha256': challenge['warningSha256'],
                                 'warning': challenge['warning']}, actor)
        return session, grant

    def staging(self):
        return self.section / ('.%s%s' % (recovery.RECOVERED_NAME, recovery.STAGING_SUFFIX))


class PromptTests(_Workspace):
    """The first criterion: the warning exists, is complete, and is the engine's."""

    def test_the_warning_states_every_fact_the_vocabulary_names(self):
        facts = self.session().challenge['facts']
        self.assertEqual(sorted(facts), sorted(recovery.WARNING_FACTS))

    def test_every_fact_has_a_non_empty_sentence(self):
        lines = self.session().challenge['warning']['lines']
        self.assertEqual(sorted(lines), sorted(recovery.WARNING_FACTS))
        for fact, line in lines.items():
            with self.subTest(fact=fact):
                self.assertTrue(isinstance(line, str) and line.strip())

    def test_a_fact_without_a_sentence_is_a_refused_start(self):
        # The import-time assertion in `__init__` is the same equality; this pins
        # the shape it is comparing, so a future edit that drops a sentence fails
        # here with a sentence about sentences rather than as an import error.
        self.assertEqual(set(recovery.warning_lines(0, 0)), set(recovery.WARNING_FACTS))

    def test_the_warning_names_the_section_it_will_write_to(self):
        lines = self.session().challenge['warning']['lines']
        self.assertIn(recovery.RECOVERY_SECTION, lines['stays-internal'])

    def test_the_warning_counts_come_from_the_envelope(self):
        line = self.session().challenge['warning']['lines']['identity-count']
        self.assertIn('%d 项' % self.envelope['recordCount'], line)
        self.assertIn('%d 个取值' % self.envelope['valueCount'], line)

    def test_a_caller_cannot_shrink_the_count_it_is_warned_about(self):
        # The counts are read off the envelope, so an envelope describing fewer
        # records carries a warning describing fewer records - which is the same
        # statement as "the caller cannot choose the number".
        small = vault.CaseVault(CASE, self.master).seal(
            _records()[:1], nonce=bytes(vault.NONCE_BYTES))
        session = recovery.open_session(CASE, small)
        self.assertIn('1 项', session.challenge['warning']['lines']['identity-count'])

    def test_the_same_case_produces_the_same_warning_in_two_sessions(self):
        self.assertEqual(self.session().warning_sha256, self.session().warning_sha256)

    def test_the_digest_covers_the_composed_content(self):
        session = self.session()
        payload = session.challenge['warning']
        self.assertEqual(session.warning_sha256, recovery._digest(payload))

    def test_the_challenge_is_a_copy_and_editing_it_does_not_move_the_session(self):
        session = self.session()
        before = json.dumps(session.challenge, ensure_ascii=False, sort_keys=True)
        challenge = session.challenge
        challenge['warning']['lines']['is-recorded'] = '（改了）'
        challenge['facts'].append('extra')
        self.assertEqual(json.dumps(session.challenge, ensure_ascii=False, sort_keys=True), before)
        self.assertNotIn('extra', session.challenge['facts'])

    def test_a_malformed_envelope_is_refused_before_a_warning_is_shown(self):
        with self.assertRaises(recovery.RecoveryError) as caught:
            recovery.open_session(CASE, {'vaultVersion': 'x'})
        self.assertEqual(caught.exception.code, 'SENSITIVE_RECOVERY_INPUT_INVALID')
        self.assertEqual(caught.exception.cause, 'SENSITIVE_VAULT_INPUT_INVALID')

    def test_an_envelope_naming_another_case_is_not_shown_a_warning(self):
        with self.assertRaises(recovery.RecoveryError) as caught:
            recovery.open_session('case-elsewhere', self.envelope)
        self.assertEqual(caught.exception.code, 'SENSITIVE_RECOVERY_REALM_MISMATCH')


class ConfirmationTests(_Workspace):
    """The second criterion: acknowledging *this* warning, once."""

    def _ack(self, session, body=None, digest=None):
        return {'warningSha256': digest if digest is not None else session.warning_sha256,
                'warning': body if body is not None else session.challenge['warning']}

    def test_no_acknowledgement_at_all_is_refused(self):
        with self.assertRaises(recovery.RecoveryError) as caught:
            self.session().confirm(None, '刘律师')
        self.assertEqual(caught.exception.code, 'SENSITIVE_RECOVERY_CONFIRMATION_REQUIRED')

    def test_an_acknowledgement_without_the_warning_is_refused(self):
        session = self.session()
        with self.assertRaises(recovery.RecoveryError) as caught:
            session.confirm({'warningSha256': session.warning_sha256}, '刘律师')
        self.assertEqual(caught.exception.code, 'SENSITIVE_RECOVERY_WARNING_ABSENT')

    def test_a_digest_without_a_body_is_not_treated_as_acknowledging_anything(self):
        # The distinction this test exists for: a digest can be copied, a body
        # cannot be produced without having been shown one.
        session = self.session()
        with self.assertRaises(recovery.RecoveryError) as caught:
            session.confirm({'warningSha256': session.warning_sha256, 'warning': None}, '刘律师')
        self.assertEqual(caught.exception.code, 'SENSITIVE_RECOVERY_WARNING_ABSENT')
        self.assertFalse(session.confirmed)

    def test_an_edited_warning_whose_digest_was_recomputed_is_some_other_warning(self):
        # Editing the text *and* recomputing the digest produces an object that is
        # internally consistent and simply is not this session's warning.  That is
        # a different statement from "the object contradicts itself", and the two
        # are kept apart on purpose: one says the text was altered in transit, the
        # other says the lawyer is acknowledging something else entirely.
        session = self.session()
        edited = json.loads(json.dumps(session.challenge['warning']))
        edited['lines']['no-sharing'] = '（去掉这一句）'
        with self.assertRaises(recovery.RecoveryError) as caught:
            session.confirm({'warningSha256': recovery._digest(edited), 'warning': edited}, '刘律师')
        self.assertEqual(caught.exception.code, 'SENSITIVE_RECOVERY_ACKNOWLEDGEMENT_MISMATCH')

    def test_an_edited_warning_is_refused_when_the_old_digest_is_kept(self):
        session = self.session()
        edited = json.loads(json.dumps(session.challenge['warning']))
        edited['recordCount'] = 0
        with self.assertRaises(recovery.RecoveryError) as caught:
            session.confirm(self._ack(session, body=edited), '刘律师')
        self.assertEqual(caught.exception.code, 'SENSITIVE_RECOVERY_WARNING_DRIFT')

    def test_another_warnings_digest_is_refused(self):
        session = self.session()
        foreign = recovery.open_session('case-other', _envelope('case-other')).challenge['warning']
        with self.assertRaises(recovery.RecoveryError) as caught:
            session.confirm({'warningSha256': recovery._digest(foreign), 'warning': foreign},
                            '刘律师')
        self.assertEqual(caught.exception.code, 'SENSITIVE_RECOVERY_ACKNOWLEDGEMENT_MISMATCH')

    def test_an_empty_actor_is_refused(self):
        session = self.session()
        with self.assertRaises(recovery.RecoveryError) as caught:
            session.confirm(self._ack(session), '   ')
        self.assertEqual(caught.exception.code, 'SENSITIVE_RECOVERY_CONFIRMATION_REQUIRED')

    def test_a_challenge_confirms_exactly_once(self):
        session, _ = self.confirmed()
        with self.assertRaises(recovery.RecoveryError) as caught:
            session.confirm(self._ack(session), '刘律师')
        self.assertEqual(caught.exception.code, 'SENSITIVE_RECOVERY_CONFIRMATION_REPLAY')

    def test_a_refused_confirmation_leaves_the_session_confirmable(self):
        # A mistyped acknowledgement is not a reason to abandon the flow: nothing
        # was authorised and nothing was produced.
        session = self.session()
        with self.assertRaises(recovery.RecoveryError):
            session.confirm({'warningSha256': 'f' * 64}, '刘律师')
        self.assertFalse(session.confirmed)
        self.assertFalse(session.closed)
        self.assertIsNotNone(session.confirm(self._ack(session), '刘律师'))

    def test_a_confirmation_carries_the_actor_it_was_given(self):
        session, grant = self.confirmed(actor='刘律师')
        self.assertEqual(grant['actor'], '刘律师')
        self.assertEqual(grant['caseId'], CASE)
        self.assertEqual(grant['warningSha256'], session.warning_sha256)
        self.assertEqual(grant['grantVersion'], recovery.GRANT_VERSION)


class GrantTests(_Workspace):
    """Authorisation tokens: single-use, bound to their case and their warning."""

    def test_a_grant_this_session_never_issued_is_refused(self):
        session, _ = self.confirmed()
        with self.assertRaises(recovery.RecoveryError) as caught:
            session.recover({'grantId': 'f' * 32, 'caseId': CASE}, self.target, self.master, commit_context=_recovery_commit_context())
        self.assertEqual(caught.exception.code, 'SENSITIVE_RECOVERY_GRANT_UNKNOWN')

    def test_a_missing_grant_is_refused(self):
        session, _ = self.confirmed()
        with self.assertRaises(recovery.RecoveryError) as caught:
            session.recover(None, self.target, self.master, commit_context=_recovery_commit_context())
        self.assertEqual(caught.exception.code, 'SENSITIVE_RECOVERY_GRANT_UNKNOWN')

    def test_a_grant_retargeted_to_another_case_is_refused(self):
        session, grant = self.confirmed()
        with self.assertRaises(recovery.RecoveryError) as caught:
            session.recover(dict(grant, caseId='case-elsewhere'), self.target, self.master, commit_context=_recovery_commit_context())
        self.assertEqual(caught.exception.code, 'SENSITIVE_RECOVERY_REALM_MISMATCH')

    def test_a_grant_retargeted_to_another_warning_is_refused(self):
        session, grant = self.confirmed()
        with self.assertRaises(recovery.RecoveryError) as caught:
            session.recover(dict(grant, warningSha256='f' * 64), self.target, self.master, commit_context=_recovery_commit_context())
        self.assertEqual(caught.exception.code, 'SENSITIVE_RECOVERY_ACKNOWLEDGEMENT_MISMATCH')

    def test_a_grant_is_not_portable_between_sessions(self):
        # Two sessions over the same case compose the same warning, so a grant
        # derived from the case and the warning alone would be identical in both
        # and an authorisation would travel.  The nonce is what stops that, and
        # this is the test that would notice its removal.
        _, grant = self.confirmed()
        bearer, _ = self.confirmed()
        with self.assertRaises(recovery.RecoveryError) as caught:
            bearer.recover(grant, self.target, self.master, commit_context=_recovery_commit_context())
        self.assertEqual(caught.exception.code, 'SENSITIVE_RECOVERY_GRANT_UNKNOWN')

    def test_two_grants_for_the_same_case_are_different(self):
        _, first = self.confirmed()
        _, second = self.confirmed()
        self.assertNotEqual(first['grantId'], second['grantId'])

    def test_a_closed_session_refuses_further_work(self):
        session, grant = self.confirmed()
        session.close()
        with self.assertRaises(recovery.RecoveryError) as caught:
            session.recover(grant, self.target, self.master, commit_context=_recovery_commit_context())
        self.assertEqual(caught.exception.code, 'SENSITIVE_RECOVERY_SESSION_CLOSED')
        self.assertFalse(session.spent)

    def test_a_closed_session_refuses_a_confirmation(self):
        session = self.session()
        session.close()
        with self.assertRaises(recovery.RecoveryError) as caught:
            session.confirm(self._ack(session), '刘律师')
        self.assertEqual(caught.exception.code, 'SENSITIVE_RECOVERY_SESSION_CLOSED')

    def _ack(self, session):
        return {'warningSha256': session.warning_sha256, 'warning': session.challenge['warning']}


class TargetTests(_Workspace):
    """The third criterion: the destination is judged before the key exists."""

    def test_the_publish_area_is_refused_by_its_own_code(self):
        session, grant = self.confirmed()
        publish = (self.root / 'publish' / vault.PUBLISH_ROOT_NAME / recovery.RECOVERY_SECTION
                   / recovery.RECOVERED_NAME)
        publish.parent.mkdir(parents=True, exist_ok=True)
        with self.assertRaises(recovery.RecoveryError) as caught:
            session.recover(grant, publish, self.master, commit_context=_recovery_commit_context())
        self.assertEqual(caught.exception.code, 'SENSITIVE_RECOVERY_PUBLISH_FORBIDDEN')
        self.assertFalse(publish.exists())

    def test_the_publish_refusal_carries_the_vault_code_as_its_cause(self):
        session, grant = self.confirmed()
        with self.assertRaises(recovery.RecoveryError) as caught:
            session.recover(grant, self.root / vault.PUBLISH_ROOT_NAME / 'x.md', self.master, commit_context=_recovery_commit_context())
        self.assertEqual(caught.exception.code, 'SENSITIVE_RECOVERY_PUBLISH_FORBIDDEN')
        self.assertEqual(caught.exception.cause, 'SENSITIVE_VAULT_PUBLISH_FORBIDDEN')

    def test_the_publish_refusal_does_not_derive_a_key(self):
        session, grant = self.confirmed()
        with self.assertRaises(recovery.RecoveryError):
            session.recover(grant, self.root / vault.PUBLISH_ROOT_NAME / 'x.md', self.master, commit_context=_recovery_commit_context())
        self.assertFalse(session.key_loaded)
        self.assertIsNone(session._vault)

    def test_a_target_outside_the_internal_section_is_refused(self):
        session, grant = self.confirmed()
        elsewhere = self.root / '02_解析中间产物'
        elsewhere.mkdir(parents=True, exist_ok=True)
        with self.assertRaises(recovery.RecoveryError) as caught:
            session.recover(grant, elsewhere / recovery.RECOVERED_NAME, self.master, commit_context=_recovery_commit_context())
        self.assertEqual(caught.exception.code, 'SENSITIVE_RECOVERY_TARGET_FORBIDDEN')

    def test_a_recovered_file_under_another_name_is_refused(self):
        session, grant = self.confirmed()
        with self.assertRaises(recovery.RecoveryError) as caught:
            session.recover(grant, self.section / 'recovered.json', self.master, commit_context=_recovery_commit_context())
        self.assertEqual(caught.exception.code, 'SENSITIVE_RECOVERY_TARGET_FORBIDDEN')

    def test_the_section_itself_is_not_a_destination(self):
        session, grant = self.confirmed()
        with self.assertRaises(recovery.RecoveryError) as caught:
            session.recover(grant, self.section, self.master, commit_context=_recovery_commit_context())
        self.assertEqual(caught.exception.code, 'SENSITIVE_RECOVERY_TARGET_FORBIDDEN')

    def test_a_traversing_target_is_refused(self):
        session, grant = self.confirmed()
        with self.assertRaises(recovery.RecoveryError) as caught:
            session.recover(grant, self.root / '..' / recovery.RECOVERED_NAME, self.master, commit_context=_recovery_commit_context())
        self.assertEqual(caught.exception.code, 'SENSITIVE_RECOVERY_TARGET_FORBIDDEN')

    def test_a_forbidden_target_does_not_spend_the_confirmation(self):
        # Nothing secret was produced, so the attempt was not a use.  This is the
        # pair that gives the fourth criterion its meaning; the failed-decryption
        # case asserts the opposite and is in `FailSafeTests`.
        session, grant = self.confirmed()
        with self.assertRaises(recovery.RecoveryError):
            session.recover(grant, self.root / vault.PUBLISH_ROOT_NAME / 'x.md', self.master, commit_context=_recovery_commit_context())
        self.assertFalse(session.spent)
        self.assertFalse(session.closed)

    def test_an_accepted_target_is_the_one_the_contract_declares(self):
        self.assertEqual(recovery.classify_target(self.target), recovery.RECOVERY_SECTION)

    def test_the_accepted_section_is_not_the_publish_area(self):
        self.assertNotEqual(recovery.RECOVERY_SECTION, vault.PUBLISH_ROOT_NAME)

    def test_the_case_id_rule_is_the_vaults_own_rule(self):
        with self.assertRaises(recovery.RecoveryError) as caught:
            recovery.open_session('bad/case', self.envelope)
        self.assertEqual(caught.exception.code, 'SENSITIVE_RECOVERY_INPUT_INVALID')


class WriteTests(_Workspace):
    """A successful write, and the atomicity that makes its failure safe."""

    def test_a_successful_recovery_writes_one_file_and_closes(self):
        session, grant = self.confirmed()
        receipt = session.recover(grant, self.target, self.master, commit_context=_recovery_commit_context())
        self.assertTrue(self.target.exists())
        self.assertEqual(sorted(item.name for item in self.section.iterdir()),
                         [recovery.RECOVERED_NAME])
        self.assertTrue(session.closed)
        self.assertFalse(session.key_loaded)
        self.assertEqual(receipt['recordCount'], len(_records()))
        self.assertEqual(receipt['section'], recovery.RECOVERY_SECTION)

    def test_the_written_plaintext_is_the_one_that_was_sealed(self):
        session, grant = self.confirmed()
        receipt = session.recover(grant, self.target, self.master, commit_context=_recovery_commit_context())
        written = json.loads(self.target.read_text(encoding='utf-8'))
        self.assertEqual(written['payload']['records'], _records())
        self.assertEqual(receipt['plaintextSha256'],
                         hashlib.sha256(self.target.read_bytes()).hexdigest())

    def test_the_receipt_describes_the_bytes_rather_than_the_intention(self):
        session, grant = self.confirmed()
        receipt = session.recover(grant, self.target, self.master, commit_context=_recovery_commit_context())
        self.assertEqual(receipt['plaintextBytes'], self.target.stat().st_size)

    def test_the_receipt_carries_no_restored_value(self):
        session, grant = self.confirmed()
        receipt = session.recover(grant, self.target, self.master, commit_context=_recovery_commit_context())
        serialized = json.dumps(receipt, ensure_ascii=False)
        for record in _records():
            for value in record['values']:
                with self.subTest(value=value):
                    self.assertNotIn(value, serialized)

    def test_the_receipt_names_the_confirmer(self):
        session, grant = self.confirmed(actor='刘律师')
        self.assertEqual(session.recover(grant, self.target, self.master, commit_context=_recovery_commit_context())['actor'], '刘律师')

    def test_a_second_recovery_with_the_same_grant_is_refused(self):
        session, grant = self.confirmed()
        session.recover(grant, self.target, self.master, commit_context=_recovery_commit_context())
        with self.assertRaises(recovery.RecoveryError) as caught:
            session.recover(grant, self.target, self.master, commit_context=_recovery_commit_context())
        self.assertEqual(caught.exception.code, 'SENSITIVE_RECOVERY_GRANT_SPENT')

    def test_an_interrupted_write_leaves_the_destination_absent_and_no_residue(self):
        session, grant = self.confirmed()

        class Interrupt(BaseException):
            pass

        def checkpoint(point):
            self.assertEqual(point, recovery.CHECKPOINTS[0])
            raise Interrupt()

        with self.assertRaises(Interrupt):
            session.recover(grant, self.target, self.master, checkpoint=checkpoint, commit_context=_recovery_commit_context())
        self.assertFalse(self.target.exists())
        self.assertEqual(sorted(item.name for item in self.section.iterdir()), [])
        self.assertTrue(session.closed)
        self.assertFalse(session.key_loaded)

    def test_an_interrupted_write_does_not_swallow_the_signal(self):
        session, grant = self.confirmed()

        class Interrupt(BaseException):
            pass

        with self.assertRaises(Interrupt):
            session.recover(grant, self.target, self.master,
                            checkpoint=lambda point: (_ for _ in ()).throw(Interrupt()), commit_context=_recovery_commit_context())
        self.assertTrue(session.closed)

    def test_a_write_that_cannot_start_is_named_and_closes(self):
        session, grant = self.confirmed()
        staging = self.staging()
        staging.mkdir()
        with self.assertRaises(recovery.RecoveryError) as caught:
            session.recover(grant, self.target, self.master, commit_context=_recovery_commit_context())
        self.assertEqual(caught.exception.code, 'SENSITIVE_RECOVERY_WRITE_FAILED')
        self.assertFalse(self.target.exists())
        self.assertTrue(session.closed)

    def test_the_staging_file_is_a_hidden_neighbour_of_the_destination(self):
        # Same directory, therefore same volume, therefore an atomic replace.
        self.assertEqual(os.path.dirname(self.staging()), os.path.dirname(str(self.target)))


class FailSafeTests(_Workspace):
    """The fourth criterion: a failure ends the flow and leaves the world as it was."""

    def test_a_failed_decryption_terminates_with_the_world_untouched(self):
        session, grant = self.confirmed()
        with self.assertRaises(recovery.RecoveryError) as caught:
            session.recover(grant, self.target, _master('wrong'), commit_context=_recovery_commit_context())
        self.assertEqual(caught.exception.code, 'SENSITIVE_RECOVERY_DECRYPT_FAILED')
        self.assertEqual(caught.exception.cause, 'SENSITIVE_VAULT_AUTH_FAILED')
        self.assertFalse(self.target.exists())
        self.assertEqual(sorted(item.name for item in self.section.iterdir()), [])
        self.assertTrue(session.closed)
        self.assertFalse(session.key_loaded)

    def test_a_failure_drops_the_key_rather_than_only_flagging_it(self):
        session, grant = self.confirmed()
        with self.assertRaises(recovery.RecoveryError):
            session.recover(grant, self.target, _master('wrong'), commit_context=_recovery_commit_context())
        self.assertTrue(session._vault.closed)
        self.assertEqual(session._vault._key, b'')

    def test_a_failed_attempt_spends_the_confirmation(self):
        session, grant = self.confirmed()
        with self.assertRaises(recovery.RecoveryError):
            session.recover(grant, self.target, _master('wrong'), commit_context=_recovery_commit_context())
        self.assertTrue(session.spent)
        # A retry with the *correct* master is still refused: the failure closed
        # the flow, so the lawyer confirms again rather than reusing an attempt.
        with self.assertRaises(recovery.RecoveryError) as caught:
            session.recover(grant, self.target, self.master, commit_context=_recovery_commit_context())
        self.assertEqual(caught.exception.code, 'SENSITIVE_RECOVERY_GRANT_SPENT')
        self.assertFalse(self.target.exists())

    def test_a_failure_leaves_no_ciphertext_fragment_behind(self):
        session, grant = self.confirmed()
        with self.assertRaises(recovery.RecoveryError):
            session.recover(grant, self.target, _master('wrong'), commit_context=_recovery_commit_context())
        self.assertEqual(sorted(self.section.rglob('*')), [])

    def test_a_short_master_is_a_caller_error_and_not_a_finding(self):
        # "The key is too short" and "the ciphertext does not verify" are different
        # statements; a caller that confused them would report its own provisioning
        # failure as a product defect.
        session, grant = self.confirmed()
        with self.assertRaises(recovery.RecoveryError) as caught:
            session.recover(grant, self.target, b'too short', commit_context=_recovery_commit_context())
        self.assertEqual(caught.exception.code, 'SENSITIVE_RECOVERY_INPUT_INVALID')
        self.assertIsNone(caught.exception.cause)
        self.assertFalse(session.spent)

    def test_a_non_callable_checkpoint_is_refused_before_anything_is_produced(self):
        session, grant = self.confirmed()
        with self.assertRaises(recovery.RecoveryError) as caught:
            session.recover(grant, self.target, self.master, checkpoint='not callable', commit_context=_recovery_commit_context())
        self.assertEqual(caught.exception.code, 'SENSITIVE_RECOVERY_INPUT_INVALID')
        self.assertFalse(session.key_loaded)
        self.assertFalse(session.spent)

    def test_a_missing_destination_directory_is_refused_rather_than_created(self):
        # Creating the destination would hide the fact that the caller pointed at
        # the wrong place, which is the one thing this check is for.
        session, grant = self.confirmed()
        absent = self.root / recovery.RECOVERY_SECTION / 'sub' / recovery.RECOVERED_NAME
        with self.assertRaises(recovery.RecoveryError) as caught:
            session.recover(grant, absent, self.master, commit_context=_recovery_commit_context())
        self.assertEqual(caught.exception.code, 'SENSITIVE_RECOVERY_TARGET_FORBIDDEN')
        self.assertFalse(absent.parent.exists())
        self.assertFalse(session.key_loaded)


class ContractTests(_Workspace):
    """The pin's contents, checked against the vocabulary they name."""

    def test_the_contract_names_the_four_steps_of_the_task(self):
        self.assertEqual(list(recovery.RECOVERY_STEPS),
                         ['warning', 'confirmation', 'internal-output', 'fail-safe-close'])
        self.assertEqual(list(recovery.contract()['steps']), list(recovery.RECOVERY_STEPS))

    def test_the_contract_carries_every_refusal_code(self):
        self.assertEqual(list(recovery.contract()['codes']), list(recovery.RecoveryError.CODES))

    def test_the_contract_carries_the_warning_vocabulary(self):
        contract = recovery.contract()
        self.assertEqual(contract['warningFacts'], list(recovery.WARNING_FACTS))
        self.assertEqual(set(contract['warningTemplates']), set(recovery.WARNING_FACTS))

    def test_the_pinned_templates_are_not_a_rendering_of_one_particular_count(self):
        # The pin holds templates, so that the numbers in the warning stay data
        # arriving from the envelope.  A pin holding a rendered sample would go
        # stale the moment a case had a different number of identities.
        contract = recovery.contract()
        self.assertEqual(contract['warningTemplates'], recovery.WARNING_TEMPLATES)
        self.assertIn('%d', contract['warningTemplates']['identity-count'])

    def test_the_contract_names_the_destination_it_will_use(self):
        contract = recovery.contract()
        self.assertEqual(contract['recoverySection'], recovery.RECOVERY_SECTION)
        self.assertEqual(contract['recoveredName'], recovery.RECOVERED_NAME)
        self.assertEqual(contract['stagingSuffix'], recovery.STAGING_SUFFIX)

    def test_the_contract_covers_every_category(self):
        from desensitizer_core.sensitive import categories
        self.assertEqual(recovery.contract()['categories'],
                         [entry['id'] for entry in categories.CATEGORIES])

    def test_an_unknown_code_falls_back_rather_than_travelling_as_itself(self):
        self.assertEqual(recovery.RecoveryError('NOT_A_CODE').code,
                         'SENSITIVE_RECOVERY_INPUT_INVALID')

    def test_a_cause_outside_the_vault_vocabulary_is_not_recorded(self):
        self.assertIsNone(recovery.RecoveryError('SENSITIVE_RECOVERY_WRITE_FAILED',
                                                 'NOT_A_VAULT_CODE').cause)


if __name__ == '__main__':
    unittest.main()
