"""The privacy audit log (T08.3), by contract.

Every other module in this package answers a question or produces a value.  This
one *records*, and a record is the only artefact here that a later fix cannot take
back: an audit line carrying a client's name is a disclosure that happened, not a
bug to be repaired.  So the tests below are mostly about what may **not** enter a
line, and each of the three clauses of the task is asserted in the form that
makes it a mechanism rather than an intention.

**only identifiers, actions and outcomes.**  `FieldTests` requires the field list
to be closed - an entry carrying a key this layer does not know is refused by
name - and requires the three fields that carry caller text to be bounded, so
that none of them is free text wearing a schema.  This is the clause most easily
satisfied on paper and violated in practice, because "we log only identifiers"
stays true right up until the first caller attaches a document.

**scrubbed before it is written.**  `ScrubTests` puts a protected datum in each
of the three scrubbed fields and requires the *stored* entry - not a report about
it - to carry the replacement instead.  The distinction matters: a screen whose
result the caller could ignore would pass a test that read its return value and
fail the product.  The counter is asserted too, because "the screen ran" and "the
screen ran on the field whose value mattered" are different claims.

**appended internally.**  `TargetTests` requires the publish area to be refused
and the destination to be judged before anything is opened; `AppendTests` requires
a second append to add lines rather than replace them, and requires the file to be
what the reader reads back - a writer whose account of itself is the only evidence
would be no evidence at all.

The engine is clock-free and I/O-free except for `append`: the time is passed in,
so two runs of a test compare equal, and `append` is a thin writer over the entry
`entry` already screened.
"""
import hashlib
import json
import sys
import tempfile
import unittest
from pathlib import Path

sys.dont_write_bytecode = True
REPO = Path(__file__).absolute().parents[2]
sys.path.insert(0, str(REPO / 'python-core'))
from desensitizer_core.sensitive import audit, vault  # noqa: E402

CASE = 'case-audit-unit'
OCCURRED = '2026-01-01T00:00:00Z'
ID_CARD = '110101198503050039'


def _master(label='unit'):
    """Synthetic key material, derived rather than written down.

    `bytes(range(32))` would be the obvious choice and is the wrong one: an
    acceptance scans a disk for this material, and a run of the bytes 0..31 is a
    substring of more files than one would like.
    """
    return hashlib.sha256(('t08.3-unit-%s' % label).encode('utf-8')).digest()


def _redactor(label='unit'):
    return vault.SecretRedactor([(name, _master(label)) for name in vault.SECRET_LABELS])


class _Base(unittest.TestCase):

    def build(self, **overrides):
        kwargs = {'case_id': CASE, 'actor': '刘律师', 'action': 'text-scanned',
                  'outcome': 'succeeded', 'occurred_at': OCCURRED, 'correlation_id': 'corr-1',
                  'redactor': _redactor()}
        kwargs.update(overrides)
        return audit.entry(**kwargs)

    def refuses(self, code, **overrides):
        with self.assertRaises(audit.AuditError) as caught:
            self.build(**overrides)
        self.assertEqual(caught.exception.code, code)
        return caught.exception


class FieldTests(_Base):
    """The first clause: a closed field list, and no free-text field pretending."""

    def test_an_entry_carries_exactly_the_declared_fields(self):
        document, _ = self.build(object_id='材料A', category_id='id_card', record_count=3)
        declared = {name for name, _ in audit.ENTRY_FIELDS}
        # `entryDigest` is added by the builder rather than declared as data: it is
        # a function of the other fields, so listing it as an input would invite a
        # caller to supply one.
        self.assertEqual(set(document) - {'entryDigest'}, declared)

    def test_every_field_declares_one_of_the_three_kinds(self):
        self.assertEqual({kind for _, kind in audit.ENTRY_FIELDS}, set(audit.FIELD_KINDS))

    def test_a_field_the_layer_does_not_know_is_refused_by_name(self):
        document, _ = self.build()
        with self.assertRaises(audit.AuditError) as caught:
            audit.assert_known_fields({**document, 'documentText': '整篇原文'})
        self.assertEqual(caught.exception.code, 'SENSITIVE_AUDIT_FIELD_UNKNOWN')

    def test_the_engine_will_not_record_an_unknown_action(self):
        self.refuses('SENSITIVE_AUDIT_ACTION_UNKNOWN', action='read-everything')

    def test_the_engine_will_not_record_an_unknown_outcome(self):
        self.refuses('SENSITIVE_AUDIT_OUTCOME_UNKNOWN', outcome='maybe')

    def test_the_four_outcomes_are_distinct_facts(self):
        # `refused` and `failed` are different answers to the question a reader is
        # asking: whether the product declined to act or tried and did not manage
        # it.  They are only useful while they are different words.
        self.assertEqual(len(set(audit.AUDIT_OUTCOMES)), len(audit.AUDIT_OUTCOMES))
        for outcome in ('refused', 'failed', 'abstained'):
            self.assertIn(outcome, audit.AUDIT_OUTCOMES)

    def test_the_three_text_fields_are_bounded_rather_than_free(self):
        self.refuses('SENSITIVE_AUDIT_ACTOR_INVALID', actor='x' * (audit.MAX_ACTOR_CHARS + 1))
        self.refuses('SENSITIVE_AUDIT_OBJECT_ID_INVALID',
                     object_id='x' * (audit.MAX_OBJECT_CHARS + 1))
        self.refuses('SENSITIVE_AUDIT_CORRELATION_INVALID',
                     correlation_id='corr 1/2')

    def test_a_blank_text_field_is_refused_rather_than_recorded(self):
        # A blank actor is not a shorter actor: it is an entry that cannot answer
        # "who", which is the question the field exists for.
        self.refuses('SENSITIVE_AUDIT_ACTOR_INVALID', actor='   ')
        self.refuses('SENSITIVE_AUDIT_OBJECT_ID_INVALID', object_id='')

    def test_a_newline_in_a_text_field_is_refused(self):
        # A newline in a line-oriented log forges a second line.  Refusing beats
        # escaping here because the entry would still be one the layer cannot
        # describe - and one line is one record is the whole storage format.
        self.refuses('SENSITIVE_AUDIT_ACTOR_INVALID', actor='刘律师\n伪造行')
        self.refuses('SENSITIVE_AUDIT_OBJECT_ID_INVALID', object_id='材料\rA')

    def test_a_malformed_time_is_refused_rather_than_normalised(self):
        for bad in ('2026-01-01 00:00', '2026-01-01T00:00:00', 'yesterday', ''):
            self.refuses('SENSITIVE_AUDIT_TIME_INVALID', occurred_at=bad)

    def test_a_count_that_is_not_a_non_negative_integer_is_refused(self):
        for bad in (-1, '3', 1.5, True, audit.MAX_RECORD_COUNT + 1):
            with self.subTest(count=bad):
                self.refuses('SENSITIVE_AUDIT_COUNT_INVALID', record_count=bad)

    def test_an_unknown_category_is_refused(self):
        self.refuses('SENSITIVE_AUDIT_INPUT_INVALID', category_id='not-a-category')

    def test_an_invalid_case_id_is_refused(self):
        for bad in ('Case With Spaces', '', 'a/b'):
            with self.subTest(case=bad):
                self.refuses('SENSITIVE_AUDIT_INPUT_INVALID', case_id=bad)

    def test_the_entry_digest_covers_the_entry_and_excludes_itself(self):
        first, _ = self.build(object_id='材料A')
        second, _ = self.build(object_id='材料B')
        self.assertNotEqual(first['entryDigest'], second['entryDigest'])
        recomputed = audit.digest({key: value for key, value in first.items()
                                   if key != 'entryDigest'})
        self.assertEqual(recomputed, first['entryDigest'])


class ScrubTests(_Base):
    """The second clause: the screen runs on the way in, on the stored entry."""

    def test_a_telephone_in_the_actor_field_never_reaches_the_entry(self):
        document, receipt = self.build(actor='律师13800138000')
        self.assertNotIn('13800138000', document['actor'])
        self.assertIn(audit.REDACTION, document['actor'])
        self.assertEqual(receipt.labels, ['mobile'])
        self.assertEqual(receipt.count, 1)

    def test_the_screen_runs_on_every_field_that_carries_caller_text(self):
        _, receipt = self.build(object_id='材料%s' % ID_CARD)
        self.assertTrue(receipt.changed)
        self.assertIn('id-card', receipt.labels)
        # The offset is into the cleaned string, not into text the reader cannot
        # see: a position in a string nobody has is a number with no referent.
        for offset in receipt.at:
            self.assertLessEqual(offset, len(audit.scrub('材料%s' % ID_CARD).text))

    def test_key_material_in_a_caller_field_is_recognised_under_its_own_name(self):
        secret = _master().hex()
        document, receipt = self.build(object_id='密文 %s 完' % secret)
        self.assertNotIn(secret, document['objectId'])
        self.assertIn('master', receipt.labels)

    def test_the_receipt_reports_kinds_and_positions_and_never_the_values(self):
        _, receipt = self.build(actor='律师13800138000')
        serialized = json.dumps(receipt.as_receipt(), ensure_ascii=False)
        self.assertNotIn('13800138000', serialized)
        self.assertEqual(sorted(receipt.as_receipt()), ['at', 'count', 'labels'])

    def test_a_generated_field_is_not_screened_and_that_is_measurable(self):
        # `action` is drawn from a closed set, so screening it could only ever find
        # nothing - and a check that cannot fail is not evidence.  The pair is what
        # makes the claim above meaningful: the same shape of text moves the
        # counter in a scrubbed field and cannot move it in a generated one.
        scrubbed, _ = self.build(object_id='13800138000')
        self.assertGreater(scrubbed['redactedCount'], 0)
        generated, _ = self.build()
        self.assertEqual(generated['redactedCount'], 0)
        self.assertEqual(generated['redactionLabels'], [])

    def test_screening_is_idempotent(self):
        # `append` screens again, so a screen that changed its own output on the
        # second pass would make the entry on disk differ from the entry the
        # layer reported - which is the one thing `append` must not do.
        once = audit.scrub('律师13800138000')
        twice = audit.scrub(once.text)
        self.assertEqual(twice.text, once.text)
        self.assertEqual(twice.count, 0)

    def test_overlapping_hits_become_one_replacement(self):
        # A resident ID is eighteen digits and also a bank-card-length run.  Two
        # replacements sharing a character would produce text that never existed;
        # the widest slice wins and the labels are merged.
        result = audit.scrub('号码%s完' % ID_CARD)
        self.assertEqual(result.count, 1)
        self.assertIn('id-card', result.labels)
        self.assertEqual(result.text.count(audit.REDACTION), 1)

    def test_a_long_opaque_run_is_trapped_even_when_no_rule_claims_it(self):
        token = 'f' * 64
        result = audit.scrub('令牌 %s 结束' % token)
        self.assertNotIn(token, result.text)
        self.assertIn('opaque-token', result.labels)

    def test_ordinary_prose_survives_the_screen_unchanged(self):
        # An over-eager screen would make the audit log useless, and the rule that
        # an over-eager *shape* is acceptable is bounded by this case: text with no
        # protected datum in it must come back character for character.
        text = '律师于内部区复核批量决定，未导出任何材料。'
        result = audit.scrub(text)
        self.assertEqual(result.text, text)
        self.assertEqual(result.count, 0)

    def test_a_non_string_is_not_silently_turned_into_a_value(self):
        self.assertEqual(audit.scrub(None).text, '')
        self.assertEqual(audit.scrub(None).count, 0)


class TargetTests(_Base):
    """The third clause, first half: where the log may land."""

    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        self.root = Path(self._tmp.name)
        self.section = self.root / audit.AUDIT_SECTION
        self.section.mkdir(parents=True, exist_ok=True)
        self.target = self.section / audit.AUDIT_NAME

    def test_the_internal_section_is_accepted(self):
        self.assertEqual(audit.classify_target(self.target), audit.AUDIT_SECTION)

    def test_the_publish_area_is_refused(self):
        publish = self.root / vault.PUBLISH_ROOT_NAME / audit.AUDIT_SECTION
        publish.mkdir(parents=True, exist_ok=True)
        with self.assertRaises(audit.AuditError) as caught:
            audit.classify_target(publish / audit.AUDIT_NAME)
        self.assertEqual(caught.exception.code, 'SENSITIVE_AUDIT_TARGET_FORBIDDEN')

    def test_a_destination_outside_the_section_is_refused(self):
        other = self.root / '02_解析中间产物'
        other.mkdir(parents=True, exist_ok=True)
        with self.assertRaises(audit.AuditError):
            audit.classify_target(other / audit.AUDIT_NAME)

    def test_one_name_in_one_place(self):
        # Letting the caller choose the file name would let audit lines accumulate
        # under names no other part of the product knows about, and "where did the
        # log go" would become a question about history rather than about design.
        with self.assertRaises(audit.AuditError):
            audit.classify_target(self.section / 'audit.json')

    def test_a_file_that_is_not_a_dirname_is_refused(self):
        # `append` checks the parent is a directory as well: a target whose parent
        # does not exist is a typo, not a new folder to create.
        with self.assertRaises(audit.AuditError):
            audit.append([self.build()[0]], self.section / 'missing' / audit.AUDIT_NAME)


class AppendTests(_Base):
    """The third clause, second half: what actually reached the disk."""

    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        self.root = Path(self._tmp.name)
        self.section = self.root / audit.AUDIT_SECTION
        self.section.mkdir(parents=True, exist_ok=True)
        self.target = self.section / audit.AUDIT_NAME

    def test_one_entry_is_one_line(self):
        written = audit.append([self.build()[0], self.build(action='release-published')[0]],
                               self.target)
        self.assertEqual(written, 2)
        raw = self.target.read_text(encoding='utf-8')
        self.assertEqual(len([line for line in raw.split('\n') if line]), 2)
        self.assertEqual(len(audit.read_entries(self.target)), 2)

    def test_a_second_append_adds_to_the_log_rather_than_replacing_it(self):
        # An audit log that overwrote itself would look identical right up until
        # the second write, which is exactly the kind of defect that survives a
        # single-write test.
        first, _ = self.build(object_id='材料A')
        audit.append([first], self.target)
        audit.append([self.build(action='mapping-verified', object_id='材料B')[0]], self.target)
        entries = audit.read_entries(self.target)
        self.assertEqual(len(entries), 2)
        self.assertEqual(entries[0]['objectId'], '材料A')

    def test_what_the_reader_reads_back_is_what_was_screened(self):
        document, _ = self.build(actor='律师13800138000')
        audit.append([document], self.target)
        stored = audit.read_entries(self.target)[0]
        self.assertEqual(stored['actor'], document['actor'])
        self.assertNotIn('13800138000', self.target.read_text(encoding='utf-8'))

    def test_the_writer_screens_again_so_a_hand_built_entry_is_still_clean(self):
        # `append` is reachable with a document a caller assembled, so the screen
        # belongs to the write as well as to the constructor.  This is the case
        # that would fail if the screen lived only in `entry`.
        hand_built = {'entryVersion': audit.ENTRY_VERSION, 'caseId': CASE, 'actor': '刘律师',
                      'action': 'text-scanned', 'outcome': 'succeeded', 'occurredAt': OCCURRED,
                      'correlationId': 'corr-1', 'objectId': '电话13800138000',
                      'categoryId': None, 'recordCount': None, 'redactedCount': 0,
                      'redactionLabels': []}
        audit.append([hand_built], self.target)
        self.assertNotIn('13800138000', self.target.read_text(encoding='utf-8'))

    def test_an_entry_with_an_unknown_field_is_refused_at_the_write(self):
        with self.assertRaises(audit.AuditError) as caught:
            audit.append([{**self.build()[0], 'documentText': '整篇原文'}], self.target)
        self.assertEqual(caught.exception.code, 'SENSITIVE_AUDIT_FIELD_UNKNOWN')
        self.assertFalse(self.target.exists())

    def test_an_empty_batch_is_refused_rather_than_creating_an_empty_file(self):
        with self.assertRaises(audit.AuditError):
            audit.append([], self.target)
        self.assertFalse(self.target.exists())

    def test_a_destination_that_cannot_be_opened_is_named(self):
        (self.section / 'taken').mkdir()
        with self.assertRaises(audit.AuditError) as caught:
            audit.append([self.build()[0]], self.section / 'taken')
        self.assertEqual(caught.exception.code, 'SENSITIVE_AUDIT_TARGET_FORBIDDEN')


class ContractTests(unittest.TestCase):
    """The pin: a document about the product, derivable from the engine alone."""

    def test_the_contract_names_the_three_clauses_as_three_steps(self):
        self.assertEqual(list(audit.AUDIT_STEPS),
                         ['identifiers-only', 'scrub-before-write', 'append-internally'])

    def test_every_code_has_an_entry_in_the_vocabulary_and_no_duplicates(self):
        self.assertEqual(len(set(audit.AUDIT_CODES)), len(audit.AUDIT_CODES))
        self.assertEqual(list(audit.AuditError.CODES), list(audit.AUDIT_CODES))

    def test_every_class_of_field_refusal_is_reachable(self):
        # A vocabulary entry nobody can trigger is this project's recurring
        # "defined but never reached" fault, so the codes that guard the first
        # clause are each exercised here rather than merely declared.
        base = {'case_id': CASE, 'actor': '刘律师', 'action': 'text-scanned',
                'outcome': 'succeeded', 'occurred_at': OCCURRED, 'correlation_id': 'corr-1'}
        cases = [('SENSITIVE_AUDIT_ACTION_UNKNOWN', {'action': 'nope'}),
                 ('SENSITIVE_AUDIT_OUTCOME_UNKNOWN', {'outcome': 'nope'}),
                 ('SENSITIVE_AUDIT_ACTOR_INVALID', {'actor': ''}),
                 ('SENSITIVE_AUDIT_OBJECT_ID_INVALID', {'object_id': 'x' * 200}),
                 ('SENSITIVE_AUDIT_CORRELATION_INVALID', {'correlation_id': 'a b'}),
                 ('SENSITIVE_AUDIT_TIME_INVALID', {'occurred_at': 'soon'}),
                 ('SENSITIVE_AUDIT_COUNT_INVALID', {'record_count': -1}),
                 ('SENSITIVE_AUDIT_INPUT_INVALID', {'case_id': 'bad case'})]
        for code, override in cases:
            with self.subTest(code=code):
                with self.assertRaises(audit.AuditError) as caught:
                    audit.entry(**{**base, **override})
                self.assertEqual(caught.exception.code, code)

    def test_the_pin_carries_the_field_table_it_is_a_claim_about(self):
        contract = audit.contract()
        self.assertEqual([field['name'] for field in contract['fields']],
                         [name for name, _ in audit.ENTRY_FIELDS])
        self.assertEqual({field['kind'] for field in contract['fields']},
                         set(audit.FIELD_KINDS))

    def test_the_pin_declares_the_section_and_the_name_it_will_use(self):
        contract = audit.contract()
        self.assertEqual(contract['auditSection'], audit.AUDIT_SECTION)
        self.assertEqual(contract['auditName'], audit.AUDIT_NAME)
        self.assertNotEqual(contract['auditSection'], vault.PUBLISH_ROOT_NAME)

    def test_the_pin_reuses_the_vaults_secret_vocabulary_rather_than_copying_it(self):
        # The screen's exactness comes from `vault._forms_of`, so a label list of
        # this layer's own would be a second definition that could drift from the
        # one the screen actually implements.
        self.assertEqual(audit.contract()['secretLabels'], list(vault.SECRET_LABELS))


if __name__ == '__main__':
    unittest.main()
