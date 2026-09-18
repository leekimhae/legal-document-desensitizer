"""The lawyer's release signature (T08.4), by contract.

T08.3 recorded *that* a release was published.  This layer records **who signed
for which version, under which rules, against which safety report, over which
bytes** - and the difference between the two is the whole of the task.  A log
line exists to be read later; a signature exists to be *relied upon*, so every
one of the four clauses below is asserted in the form that makes it a mechanism
rather than an intention.

**复核人 (the reviewer).**  `ReviewerTests` requires the field to be an
*identifier* and not a name, and requires the two policies on the same screen to
be measurably different: the reviewer is *gated* (a value the screen touches is
refused) while the correlation handle is *rewritten*.  This is the one place
where this layer deliberately diverges from T08.3, which screens and rewrites.
A signature asserts *who*, so laundering a reviewer would leave a record that
names a person the screen had to edit to make storable.

**规则版本 (the rule version).**  `RuleVersionTests` requires the version to be
read out of the engine's own catalogue, and measures the absence of a caller
parameter by introspection rather than by description - "there is no way to tell
the engine which rules you signed under" is a claim about the constructor's
signature.

**安全报告 (the safety report).**  `ReportTests` requires three *distinguishable*
refusals where two would do: absent, drift, blocked.  Collapsing them would lose
whether the caller should regenerate the report, re-plan the release, or fix the
paperwork - and the digest is **recomputed**, never compared against a stored
value, because a stored checksum attests the storage rather than the content.

**材料哈希 (the material hashes).**  `MaterialTests` requires the material root
to be derived from the bytes on disk rather than copied from the manifest.  The
manifest is the claim under test; a signature that recorded the claim would
attest the paperwork instead of the release.

`SealTests` covers what makes a ledger more than a file: one version is signed
once, and the two ways a ledger can be unusable have different names.
"""
import hashlib
import inspect
import json
import os
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch
from pathlib import Path

sys.dont_write_bytecode = True
REPO = Path(__file__).absolute().parents[2]
sys.path.insert(0, str(REPO / 'python-core'))
from desensitizer_core.sensitive import audit, categories, signature, vault  # noqa: E402

RELEASE = '94c448ee-a165-42e9-a449-268ace3c0520'
DOCUMENT = '11111111-1111-4111-8111-111111111111'
SIGNED_AT = '2026-09-16T12:00:00Z'


def _canonical(document):
    return json.dumps(document, ensure_ascii=False, sort_keys=True,
                      separators=(',', ':')).encode('utf-8')


def _report(release_id=RELEASE, converged=True, refused=0, documents=1, extra=None):
    """A safety report of the shape T07.1 produces, its own digest recomputed.

    Recomputed rather than pasted, so that the cases which mutate the report are
    mutating a *self-consistent* document: a report whose digest was stale would
    be caught by the drift rule and would never reach the blocked rule, which is
    exactly the mistake that makes three states look like two.
    """
    report = {'schemaVersion': 1, 'publishVersion': 'safe-markdown-v1',
              'releaseId': release_id, 'documents': [], 'findings': [], 'byKind': [],
              'byFamily': [], 'stats': {'sourceCharacterCount': 12,
                                        'safeCharacterCount': 10, 'removedCharacterCount': 2,
                                        'findingCount': 0, 'kindCount': 0, 'familyCount': 0,
                                        'rounds': 1, 'converged': converged,
                                        'keptReferenceCount': 0,
                                        'refusedReferenceCount': refused,
                                        'referenceCount': refused,
                                        'documentCount': documents}}
    if extra:
        report.update(extra)
    report['reportDigest'] = signature.report_digest(
        {key: value for key, value in report.items() if key != 'reportDigest'})
    return report


class _Base(unittest.TestCase):
    """A synthetic version on disk: its directory, its manifest, its report."""

    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        self.scratch = Path(self._tmp.name)

    def fixture(self, files=None, converged=True, refused=0, documents=1, counts=None,
                manifest_extra=None, report_extra=None, release_id=RELEASE, name='release'):
        directory = self.scratch / name
        directory.mkdir(parents=True, exist_ok=True)
        for relative, text in (list(files) if files is not None else self.default_files()):
            full = directory / relative
            full.parent.mkdir(parents=True, exist_ok=True)
            full.write_bytes(text.encode('utf-8'))
        entries = []
        for relative in sorted(entry['path'] for entry in self._listing(directory)):
            data = (directory / relative).read_bytes()
            entries.append({'path': relative, 'byteSize': len(data),
                            'digest': hashlib.sha256(data).hexdigest()})
        report = _report(release_id, converged, refused, documents, report_extra)
        manifest = {'schemaVersion': 1, 'releaseVersion': 'atomic-release-v1',
                    'releaseId': release_id, 'entries': entries,
                    'counts': counts if counts is not None
                    else {'entryCount': len(entries),
                          'byteCount': sum(entry['byteSize'] for entry in entries)},
                    'contentDigest': signature.content_root(entries),
                    'provenance': {'sourcePlanDigest': None, 'indexDigest': None,
                                   'reportDigest': report['reportDigest']}}
        if manifest_extra:
            manifest.update(manifest_extra)
        (directory / signature.MANIFEST_NAME).write_bytes(_canonical(manifest) + b'\n')
        return directory, manifest, report

    @staticmethod
    def default_files():
        return [('documents/%s.md' % DOCUMENT, '# 摘要\n已脱敏\n'),
                ('AGENT.md', '# 说明\n'), ('index.json', '{"schemaVersion":1}\n')]

    @staticmethod
    def _listing(directory):
        """The entries the manifest should declare: files, minus the manifest itself."""
        rows = []
        for full in directory.rglob('*'):
            if full.is_file() and full.name != signature.MANIFEST_NAME:
                rows.append({'path': full.relative_to(directory).as_posix()})
        return rows

    def build(self, **overrides):
        """`(document, receipt, its directory, its manifest)`, with overrides applied."""
        directory, manifest, report = self.fixture()
        kwargs = {'manifest': manifest, 'report': report, 'release_directory': directory,
                  'reviewer': 'lawyer-001', 'signed_at': SIGNED_AT, 'correlation_id': 'run-7'}
        kwargs.update(overrides)
        document, receipt = signature.record(**kwargs)
        return document, receipt, directory, manifest

    def document(self, **overrides):
        return self.build(**overrides)[0]

    def refuses(self, code, **overrides):
        with self.assertRaises(signature.SignatureError) as caught:
            self.build(**overrides)
        self.assertEqual(caught.exception.code, code)
        return caught.exception


class ReviewerTests(_Base):
    """The first clause: the reviewer is an identifier, and the screen gates it."""

    def test_a_name_is_refused_because_a_signature_is_not_a_signature_by_a_name(self):
        # The pattern is what makes this an *identifier*.  A Chinese personal name
        # fails it, and that is the point: an identifier is what the workbench can
        # key on, and a free-text name in a signed record is a name the layer
        # cannot vouch for.
        for name in ('张三', '刘律师', '张 三'):
            with self.subTest(name=name):
                self.refuses('SENSITIVE_SIGN_REVIEWER_INVALID', reviewer=name)

    def test_an_identifier_shaped_telephone_number_is_caught_by_the_screen(self):
        # `13800138000` satisfies the pattern, so the shape rule alone would accept
        # it.  The screen is the second gate, and this case is why both exist.
        self.refuses('SENSITIVE_SIGN_REVIEWER_INVALID', reviewer='13800138000')

    def test_an_empty_or_oversized_reviewer_is_refused(self):
        self.refuses('SENSITIVE_SIGN_REVIEWER_INVALID', reviewer='   ')
        self.refuses('SENSITIVE_SIGN_REVIEWER_INVALID', reviewer='')
        self.refuses('SENSITIVE_SIGN_REVIEWER_INVALID',
                     reviewer='x' * (signature.MAX_REVIEWER_CHARS + 1))

    def test_a_plain_identifier_is_accepted_and_recorded_unchanged(self):
        document = self.document()
        self.assertEqual(document['reviewer'], 'lawyer-001')

    def test_the_same_screen_gates_the_reviewer_and_rewrites_the_handle(self):
        # The pairing is what makes "the reviewer is a gate" a measurement rather
        # than a word.  One screen, one input shape, two policies: the identifier
        # survives because nothing was found in it, the handle is laundered because
        # its policy is `rewrite`, and a telephone number in the reviewer's place is
        # refused outright.
        document = self.document(correlation_id='13800138000')
        self.assertEqual(document['correlationId'], audit.REDACTION)
        self.assertEqual(document['reviewer'], 'lawyer-001')
        self.refuses('SENSITIVE_SIGN_REVIEWER_INVALID', reviewer='13800138000')
        self.assertEqual(dict(signature.SCREEN_POLICY),
                         {'reviewer': 'refuse', 'correlationId': 'rewrite'})

    def test_the_two_screened_fields_are_the_declared_ones(self):
        self.assertEqual(list(signature._scrubbable_fields()), ['reviewer', 'correlationId'])

    def test_classify_reviewer_answers_by_raising_rather_than_by_a_flag(self):
        # A boolean is a value a caller can forget to read, and the whole point of
        # this field being a gate is that it cannot be stepped around.
        self.assertEqual(signature.classify_reviewer('lawyer.jia_02'), 'lawyer.jia_02')
        with self.assertRaises(signature.SignatureError):
            signature.classify_reviewer('13800138000')

    def test_a_malformed_handle_is_refused_rather_than_screened(self):
        for bad in ('run 1/2', '  ', 'x' * (signature.MAX_CORRELATION_CHARS + 1)):
            with self.subTest(handle=bad):
                self.refuses('SENSITIVE_SIGN_CORRELATION_INVALID', correlation_id=bad)

    def test_a_malformed_time_is_refused_rather_than_normalised(self):
        for bad in ('2026-09-16 12:00', '2026-09-16T12:00:00', 'today', ''):
            with self.subTest(signed_at=bad):
                self.refuses('SENSITIVE_SIGN_TIME_INVALID', signed_at=bad)


class RuleVersionTests(_Base):
    """The second clause: the rules are the engine's, not the caller's."""

    def test_the_recorded_rules_are_the_engines_own_catalogue(self):
        document = self.document()
        self.assertEqual(document['ruleSetVersion'], categories.RULE_SET_VERSION)
        self.assertEqual(document['policyVersion'], categories.POLICY_VERSION)

    def test_the_constructor_has_no_parameter_for_the_rules(self):
        # "There is no way to tell the engine which rules you signed under" is a
        # claim about the constructor's signature, so it is read from the signature
        # rather than asserted in prose.  A parameter named for a version, a rule
        # set or a policy is exactly what this clause forbids.
        parameters = set(inspect.signature(signature.record).parameters)
        forbidden = {name for name in parameters
                     if any(word in name.lower() for word in ('version', 'rule', 'policy'))}
        self.assertEqual(forbidden, set())
        self.assertEqual(parameters,
                         {'manifest', 'report', 'release_directory', 'reviewer',
                          'signed_at', 'correlation_id', 'redactor'})

    def test_the_two_rule_fields_are_recorded_rather_than_referenced(self):
        # The value travels with the record, so a reader does not have to consult a
        # catalogue that may have moved on since - the record says which rules it
        # was made under, in its own bytes.
        document = self.document()
        for field in ('ruleSetVersion', 'policyVersion'):
            self.assertIsInstance(document[field], str)
            self.assertGreater(len(document[field]), 0)


class ReportTests(_Base):
    """The third clause: the report is attested, in one of three named states."""

    def test_a_release_without_a_report_cannot_be_signed(self):
        self.refuses('SENSITIVE_SIGN_REPORT_ABSENT', report=None)

    def test_a_report_that_contradicts_the_manifest_is_refused_as_drift(self):
        # Three separate ways for the paperwork to disagree with itself: the body
        # was edited after the digest was written, the digest the manifest binds is
        # not the one the report claims, and the report names another release.
        stale = _report()
        stale['reportDigest'] = '0' * 64
        self.refuses('SENSITIVE_SIGN_REPORT_DRIFT', report=stale)
        other = _report('11111111-2222-4333-8444-555555555555')
        self.refuses('SENSITIVE_SIGN_REPORT_DRIFT', report=other)

    def test_a_report_of_an_unrecognised_shape_is_refused_as_drift(self):
        self.refuses('SENSITIVE_SIGN_REPORT_DRIFT', report=_report(extra={'verdict': 'ok'}))
        _, _, report = self.fixture()
        without_stats = {key: value for key, value in report.items() if key != 'stats'}
        self.refuses('SENSITIVE_SIGN_REPORT_DRIFT', report=without_stats)

    def test_a_self_consistent_report_that_says_no_is_refused_as_blocked(self):
        # `blocked` is only reachable when the manifest *binds* the blocked report,
        # which in reality means a release was published although the report said no.
        # That is the state the clause exists to catch, and it is reachable here only
        # because `fixture` rebuilds the manifest alongside the report.
        for name, kwargs in (('refused', {'refused': 3}), ('unconverged', {'converged': False})):
            with self.subTest(state=name):
                directory, manifest, report = self.fixture(name=name, **kwargs)
                with self.assertRaises(signature.SignatureError) as caught:
                    signature.record(manifest, report, directory, 'lawyer-001', SIGNED_AT, 'run-7')
                self.assertEqual(caught.exception.code, 'SENSITIVE_SIGN_REPORT_BLOCKED')

    def test_the_three_states_are_three_different_names(self):
        # Were two of them one code, a reader could not tell whether to regenerate
        # the report, re-plan the release, or fix the document.  Asserted as a
        # property of the vocabulary because that is where the distinction lives.
        for code in ('SENSITIVE_SIGN_REPORT_ABSENT', 'SENSITIVE_SIGN_REPORT_DRIFT',
                     'SENSITIVE_SIGN_REPORT_BLOCKED'):
            self.assertIn(code, signature.SIGN_CODES)

    def test_the_report_is_attested_rather_than_attached(self):
        # What the record carries is the report's digest and two counts.  If the body
        # travelled too, the signature would be a second copy of a document that can
        # be large and that this layer has no business duplicating.
        document = self.document()
        for key in ('documents', 'findings', 'byKind', 'byFamily', 'stats', 'publishVersion'):
            self.assertNotIn(key, document)
        _, manifest, report = self.fixture()
        self.assertEqual(document['reportDigest'], signature.report_digest(
            {key: value for key, value in report.items() if key != 'reportDigest'}))
        self.assertEqual(document['reportDigest'], manifest['provenance']['reportDigest'])
        self.assertEqual(document['reportDocumentCount'], 1)
        self.assertEqual(document['reportRefusedCount'], 0)

    def test_the_digest_is_recomputed_rather_than_compared_with_a_stored_one(self):
        # A stored checksum compared instead of recomputed attests the storage, not
        # the content.  Editing the body while leaving `reportDigest` alone has to be
        # caught, and this case is what says so: the claim and the binding still
        # agree, and only the recomputation notices.
        #
        # A case that replaced the *claimed* digest instead would be caught by the
        # manifest binding as well, so it could not tell the two implementations
        # apart - which is why this one edits the body and not the digest.
        _, manifest, report = self.fixture()
        report['findings'] = ['一个在摘要之后加进去的发现']
        with self.assertRaises(signature.SignatureError) as caught:
            signature.record(manifest, report, self.scratch / 'release',
                             'lawyer-001', SIGNED_AT, 'run-7')
        self.assertEqual(caught.exception.code, 'SENSITIVE_SIGN_REPORT_DRIFT')
        # The two stored values still agree with each other: only a recomputation
        # can see the edit.
        self.assertEqual(report['reportDigest'], manifest['provenance']['reportDigest'])

    def test_a_non_document_report_is_absent_rather_than_a_crash(self):
        with self.assertRaises(signature.SignatureError) as caught:
            signature.report_digest('not a report')
        self.assertEqual(caught.exception.code, 'SENSITIVE_SIGN_REPORT_ABSENT')


class MaterialTests(_Base):
    """The fourth clause: the hashes are recomputed from the bytes, not copied."""

    def test_the_material_root_is_derived_from_the_bytes_on_disk(self):
        document, _, directory, manifest = self.build()
        rehashed = []
        for entry in sorted(manifest['entries'], key=lambda row: row['path']):
            data = (directory / entry['path']).read_bytes()
            rehashed.append({'path': entry['path'], 'byteSize': len(data),
                             'digest': hashlib.sha256(data).hexdigest()})
        self.assertEqual(document['materialRoot'], signature.content_root(rehashed))
        self.assertEqual(document['materialRoot'], manifest['contentDigest'])
        self.assertEqual(document['materialCount'], len(manifest['entries']))

    def test_a_material_whose_bytes_moved_is_refused(self):
        directory, manifest, report = self.fixture()
        (directory / 'AGENT.md').write_bytes((directory / 'AGENT.md').read_bytes() + b'X')
        with self.assertRaises(signature.SignatureError) as caught:
            signature.record(manifest, report, directory, 'lawyer-001', SIGNED_AT, 'run-7')
        self.assertEqual(caught.exception.code, 'SENSITIVE_SIGN_MATERIAL_MISMATCH')

    def test_a_material_that_is_gone_is_refused(self):
        directory, manifest, report = self.fixture()
        (directory / 'index.json').unlink()
        with self.assertRaises(signature.SignatureError) as caught:
            signature.record(manifest, report, directory, 'lawyer-001', SIGNED_AT, 'run-7')
        self.assertEqual(caught.exception.code, 'SENSITIVE_SIGN_MATERIAL_MISSING')

    def test_a_manifest_whose_own_summary_contradicts_its_entries_is_refused(self):
        # Every material present and each one's own bytes matching, while the
        # manifest's *summary* of the tree is wrong.  Without this case a layer that
        # copied `contentDigest` into the record would pass every test above: on an
        # honest release the copied value and the recomputed one are the same
        # string, which is exactly the difference between attesting the bytes and
        # attesting the paperwork.
        directory, manifest, report = self.fixture(
            manifest_extra={'contentDigest': '0' * 64})
        with self.assertRaises(signature.SignatureError) as caught:
            signature.record(manifest, report, directory, 'lawyer-001', SIGNED_AT, 'run-7')
        self.assertEqual(caught.exception.code, 'SENSITIVE_SIGN_MATERIAL_MISMATCH')

    def test_a_declared_count_that_disagrees_with_the_entries_is_refused(self):
        # The count is the manifest's own claim about itself, so it is checked
        # rather than copied: a manifest that says four and lists three is a
        # document no reader can act on.
        directory, manifest, report = self.fixture(counts={'entryCount': 4, 'byteCount': 1})
        with self.assertRaises(signature.SignatureError) as caught:
            signature.record(manifest, report, directory, 'lawyer-001', SIGNED_AT, 'run-7')
        self.assertEqual(caught.exception.code, 'SENSITIVE_SIGN_MATERIAL_MISMATCH')

    def test_a_path_that_climbs_out_of_the_release_is_refused_before_the_filesystem(self):
        # `../outside.md` is refused by the *shape* rule before the filesystem is
        # asked anything.  The declaration is a mismatch rather than a missing file
        # on purpose: answering "missing" would send a reader looking for something
        # that was never nameable.
        directory = self.scratch / 'escape'
        directory.mkdir(parents=True, exist_ok=True)
        outside = '# 外部\n'.encode('utf-8')
        (self.scratch / 'outside.md').write_bytes(outside)
        entries = [{'path': '../outside.md', 'byteSize': len(outside),
                    'digest': hashlib.sha256(outside).hexdigest()}]
        manifest = {'schemaVersion': 1, 'releaseVersion': 'atomic-release-v1',
                    'releaseId': RELEASE, 'entries': entries,
                    'counts': {'entryCount': 1, 'byteCount': len(outside)},
                    'contentDigest': signature.content_root(entries),
                    'provenance': {'sourcePlanDigest': None, 'indexDigest': None,
                                   'reportDigest': _report()['reportDigest']}}
        with self.assertRaises(signature.SignatureError) as caught:
            signature.record(manifest, _report(), directory, 'lawyer-001', SIGNED_AT, 'run-7')
        self.assertEqual(caught.exception.code, 'SENSITIVE_SIGN_MATERIAL_MISMATCH')

    def test_a_release_directory_that_is_not_there_is_missing_rather_than_a_crash(self):
        _, manifest, report = self.fixture()
        with self.assertRaises(signature.SignatureError) as caught:
            signature.record(manifest, report, self.scratch / 'nowhere',
                             'lawyer-001', SIGNED_AT, 'run-7')
        self.assertEqual(caught.exception.code, 'SENSITIVE_SIGN_MATERIAL_MISSING')

    def test_a_path_like_argument_is_accepted_as_a_directory(self):
        # A caller's natural handle on a directory is a `Path`, and the layer's
        # strictness belongs on the release rather than on the caller's choice of
        # type.  `None` and an integer are still not paths.
        _, manifest, report = self.fixture()
        for handle in (self.scratch / 'release', str(self.scratch / 'release')):
            with self.subTest(handle=type(handle).__name__):
                produced, _ = signature.record(manifest, report, handle, 'lawyer-001',
                                               SIGNED_AT, 'run-7')
                self.assertEqual(produced['materialCount'], len(manifest['entries']))
        for bad in (None, 7):
            with self.subTest(bad=bad):
                with self.assertRaises(signature.SignatureError) as caught:
                    signature.record(manifest, report, bad, 'lawyer-001', SIGNED_AT, 'run-7')
                self.assertEqual(caught.exception.code, 'SENSITIVE_SIGN_MATERIAL_MISSING')

    def test_the_manifest_digest_is_the_digest_of_the_file_on_disk(self):
        # Raw bytes rather than canonical JSON, because that is the quantity T07.4's
        # pointer records as `manifestDigest` - a signature whose two digests were
        # different quantities could not be compared with the pointer at all.
        document, _, directory, _ = self.build()
        expected = hashlib.sha256(
            (directory / signature.MANIFEST_NAME).read_bytes()).hexdigest()
        self.assertEqual(document['manifestDigest'], expected)
        self.assertEqual(signature.manifest_digest(directory), expected)

    def test_a_manifest_of_an_unrecognised_shape_is_refused(self):
        _, manifest, report = self.fixture()
        for name, broken in (('extra key', {**manifest, 'surprise': 1}),
                             ('bad release id', {**manifest, 'releaseId': 'not-a-uuid'}),
                             ('provenance missing', {key: value for key, value in manifest.items()
                                                     if key != 'provenance'})):
            with self.subTest(broken=name):
                with self.assertRaises(signature.SignatureError) as caught:
                    signature.record(broken, report, self.scratch / 'release',
                                     'lawyer-001', SIGNED_AT, 'run-7')
                self.assertEqual(caught.exception.code, 'SENSITIVE_SIGN_MANIFEST_INVALID')

    def test_disk_manifest_drift_and_invalid_json_are_refused(self):
        directory, manifest, report = self.fixture()
        variants = [b'{', b'\xff', b'[]',
                    _canonical({**manifest, 'releaseId': DOCUMENT}),
                    _canonical({**manifest, 'schemaVersion': True}),
                    _canonical({**manifest, 'counts': {'entryCount': 999, 'byteCount': 0}}),
                    _canonical({**manifest, 'provenance': {**manifest['provenance'],
                                                         'reportDigest': '0' * 64}}),
                    b'{"releaseId":"duplicate",' + _canonical(manifest)[1:]]
        for raw in variants:
            with self.subTest(raw=raw[:32]):
                (directory / signature.MANIFEST_NAME).write_bytes(raw)
                with self.assertRaises(signature.SignatureError) as caught:
                    signature.record(manifest, report, directory, 'lawyer-001', SIGNED_AT, 'run-7')
                self.assertEqual(caught.exception.code, 'SENSITIVE_SIGN_MANIFEST_INVALID')
        (directory / signature.MANIFEST_NAME).unlink()
        with self.assertRaises(signature.SignatureError) as caught:
            signature.record(manifest, report, directory, 'lawyer-001', SIGNED_AT, 'run-7')
        self.assertEqual(caught.exception.code, 'SENSITIVE_SIGN_MANIFEST_INVALID')

    def test_manifest_snapshot_accepts_formatting_and_hashes_only_validated_bytes(self):
        directory, manifest, report = self.fixture()
        path = directory / signature.MANIFEST_NAME
        raw = json.dumps(manifest, ensure_ascii=False, indent=2).encode('utf-8') + b'\n'
        path.write_bytes(raw)
        original_read = signature._read_bytes
        reads = []

        def replace_after_read(candidate):
            data = original_read(candidate)
            if Path(candidate) == path:
                reads.append(data)
                path.write_bytes(b'{"changedAfterRead":true}')
            return data

        with patch.object(signature, '_read_bytes', side_effect=replace_after_read):
            document, _ = signature.record(manifest, report, directory,
                                           'lawyer-001', SIGNED_AT, 'run-7')
        self.assertEqual(reads, [raw])
        self.assertEqual(document['manifestDigest'], hashlib.sha256(raw).hexdigest())


class FieldTests(_Base):
    """The record itself: a closed field table, and a digest over all of it."""

    def test_a_record_carries_exactly_the_declared_fields(self):
        document = self.document()
        declared = {name for name, _ in signature.RECORD_FIELDS}
        # `recordDigest` is added by the builder rather than declared as data: it is
        # a function of the other fields, so listing it as an input would invite a
        # caller to supply one.
        self.assertEqual(set(document) - {'recordDigest'}, declared)

    def test_every_field_declares_one_of_the_seven_kinds(self):
        self.assertEqual({kind for _, kind in signature.RECORD_FIELDS},
                         set(signature.FIELD_KINDS))

    def test_each_of_the_four_clauses_is_answered_by_a_field_of_its_own_kind(self):
        # "All four were recorded" is checkable only if each clause has a field that
        # answers for it.  The pairing is asserted here so that dropping a clause's
        # field is a named absence rather than a silence.
        self.assertEqual(len(signature.STEP_KINDS), 4)
        kinds = {kind for _, kind in signature.RECORD_FIELDS}
        for step, kind in signature.STEP_KINDS:
            with self.subTest(step=step):
                self.assertIn(kind, kinds)
        self.assertEqual([kind for _, kind in signature.STEP_KINDS],
                         ['signer', 'rules', 'report', 'materials'])

    def test_a_field_the_layer_does_not_know_is_refused_by_name(self):
        document = self.document()
        with self.assertRaises(signature.SignatureError) as caught:
            signature.assert_known_fields({**document, 'documentText': '整篇原文'})
        self.assertEqual(caught.exception.code, 'SENSITIVE_SIGN_FIELD_UNKNOWN')

    def test_the_record_digest_covers_the_record_and_excludes_itself(self):
        first = self.document()
        second = self.document(reviewer='lawyer-002')
        self.assertNotEqual(first['recordDigest'], second['recordDigest'])
        self.assertEqual(signature.digest({key: value for key, value in first.items()
                                           if key != 'recordDigest'}),
                         first['recordDigest'])

    def test_every_recorded_value_is_a_scalar_and_carries_no_document_text(self):
        # A record is thirteen values and a digest, so no field may hold a list, an
        # object or anything else that could carry a document.  The bound is not
        # decoration: it is what keeps "the signature is a claim about the release"
        # from quietly becoming "the signature contains the release".
        document = self.document()
        for key, value in document.items():
            with self.subTest(field=key):
                self.assertIn(type(value), (str, int))
                self.assertLess(len(str(value)), 128)

    def test_no_absolute_path_and_no_key_material_reaches_the_record(self):
        serialized = json.dumps(self.document(), ensure_ascii=False)
        self.assertNotIn(str(self.scratch), serialized)
        self.assertNotIn('13800138000', serialized)


class TargetTests(_Base):
    """Where the ledger may land, and what happens when it may not."""

    def setUp(self):
        super().setUp()
        self.section = self.scratch / signature.SIGNATURE_SECTION
        self.section.mkdir(parents=True, exist_ok=True)

    def test_the_internal_section_is_accepted(self):
        self.assertEqual(signature.classify_target(self.section / signature.SIGNATURE_NAME),
                         signature.SIGNATURE_SECTION)

    def test_the_publish_area_is_refused_even_with_the_right_section(self):
        # The dangerous path is not the one that is obviously wrong - a ledger under
        # some other section would be refused by the section rule anyway - but the
        # one that is right about everything except whose folder it is in.
        publish = self.scratch / vault.PUBLISH_ROOT_NAME / signature.SIGNATURE_SECTION
        publish.mkdir(parents=True, exist_ok=True)
        with self.assertRaises(signature.SignatureError) as caught:
            signature.classify_target(publish / signature.SIGNATURE_NAME)
        self.assertEqual(caught.exception.code, 'SENSITIVE_SIGN_TARGET_FORBIDDEN')

    def test_one_name_in_one_place(self):
        with self.assertRaises(signature.SignatureError):
            signature.classify_target(self.section / 'signatures.json')

    def test_another_internal_section_is_refused(self):
        other = self.scratch / '02_解析中间产物'
        other.mkdir(parents=True, exist_ok=True)
        with self.assertRaises(signature.SignatureError) as caught:
            signature.classify_target(other / signature.SIGNATURE_NAME)
        self.assertEqual(caught.exception.code, 'SENSITIVE_SIGN_TARGET_FORBIDDEN')

    def test_the_directory_the_ledger_lands_in_may_be_deeper_than_one_level(self):
        # The rule is about the *name* and the *section*, not about the depth: the
        # workspace nests a case under the internal root.
        deeper = self.scratch / 'case-a' / signature.SIGNATURE_SECTION
        deeper.mkdir(parents=True, exist_ok=True)
        self.assertEqual(signature.classify_target(deeper / signature.SIGNATURE_NAME),
                         signature.SIGNATURE_SECTION)


class SealTests(_Base):
    def test_seal_rejects_every_missing_field_and_non_record_without_writing(self):
        document = self.document()
        candidates = [None, [], 'record', 7]
        candidates += [{key: value for key, value in document.items() if key != field}
                       for field in document]
        for candidate in candidates:
            with self.subTest(candidate=candidate):
                with self.assertRaises(signature.SignatureError):
                    signature.seal([candidate], self.ledger)
                self.assertFalse(self.ledger.exists())

    def test_seal_rejects_changed_fields_even_with_a_recomputed_digest(self):
        document = self.document()
        invalid = {
            'recordVersion': ['other'], 'releaseId': ['bad', RELEASE + '\n'],
            'manifestDigest': ['z' * 64, '0' * 64 + '\n'],
            'reviewer': ['private@example.test', '13800138000', 'lawyer-001\n'],
            'ruleSetVersion': ['other'], 'policyVersion': ['other'],
            'reportDigest': ['bad'], 'reportDocumentCount': [-1, True, 1.5, '1'],
            'reportRefusedCount': [1, False], 'materialCount': [0, True, 4097],
            'materialRoot': ['bad'], 'signedAt': ['today', SIGNED_AT + '\n'],
            'correlationId': ['private@example.test', '13800138000', 'run-7\n', 'x' * 65],
        }
        for field, values in invalid.items():
            for value in values:
                with self.subTest(field=field, value=value):
                    candidate = {**document, field: value}
                    candidate['recordDigest'] = signature.digest(
                        {key: item for key, item in candidate.items() if key != 'recordDigest'})
                    with self.assertRaises(signature.SignatureError):
                        signature.seal([candidate], self.ledger)
                    self.assertFalse(self.ledger.exists())

    def test_seal_rejects_stale_digest_and_mixed_batch_without_appending(self):
        document = self.document()
        signature.seal([document], self.ledger)
        before = self.ledger.read_bytes()
        next_record = {**document, 'releaseId': DOCUMENT}
        next_record['recordDigest'] = signature.digest(
            {key: value for key, value in next_record.items() if key != 'recordDigest'})
        for changed in ({**next_record, 'reviewer': 'lawyer-002'},
                        {**next_record, 'recordDigest': '0' * 32}):
            with self.assertRaises(signature.SignatureError):
                signature.seal([changed], self.ledger)
            self.assertEqual(self.ledger.read_bytes(), before)
        with self.assertRaises(signature.SignatureError):
            signature.seal([next_record, {'releaseId': '33333333-3333-4333-8333-333333333333'}],
                           self.ledger)
        self.assertEqual(self.ledger.read_bytes(), before)

    def test_seal_writes_the_validated_snapshot_even_if_caller_changes_the_record(self):
        document = self.document()
        expected = dict(document)
        original = signature.classify_target

        def mutate_at_io_boundary(*args):
            document['reviewer'] = 'private@example.test'
            return original(*args)

        with patch.object(signature, 'classify_target', side_effect=mutate_at_io_boundary):
            self.assertEqual(signature.seal([document], self.ledger), 1)
        self.assertEqual(signature.read_records(self.ledger), [expected])

    def test_seal_accepts_constructor_scrubbed_correlation(self):
        document = self.document(correlation_id='run-13800138000')
        self.assertIn(audit.REDACTION, document['correlationId'])
        self.assertEqual(signature.seal([document], self.ledger), 1)
        self.assertEqual(signature.read_records(self.ledger), [document])

    """The write: one version signed once, and two unusable ledgers named apart."""

    def setUp(self):
        super().setUp()
        self.section = self.scratch / signature.SIGNATURE_SECTION
        self.section.mkdir(parents=True, exist_ok=True)
        self.ledger = self.section / signature.SIGNATURE_NAME

    def test_one_signature_is_one_line_and_reads_back(self):
        document, _, _, _ = self.build()
        self.assertEqual(signature.seal([document], self.ledger), 1)
        self.assertEqual(len([line for line in
                              self.ledger.read_text(encoding='utf-8').split('\n') if line]), 1)
        self.assertEqual(signature.read_records(self.ledger)[0]['recordDigest'],
                         document['recordDigest'])

    def test_a_version_that_already_has_a_signature_cannot_be_signed_again(self):
        # A second record for a release that already has one is not another
        # signature, it is an amendment - and a ledger that quietly accepted it
        # would let the newest record silently re-attribute an older release.
        first, _, _, _ = self.build()
        signature.seal([first], self.ledger)
        second = self.document(reviewer='lawyer-002')
        self.assertNotEqual(second['recordDigest'], first['recordDigest'])
        with self.assertRaises(signature.SignatureError) as caught:
            signature.seal([second], self.ledger)
        self.assertEqual(caught.exception.code, 'SENSITIVE_SIGN_ALREADY_SIGNED')
        self.assertEqual(len(signature.read_records(self.ledger)), 1)

    def test_a_batch_carrying_one_release_twice_is_refused_before_anything_is_written(self):
        document, _, _, _ = self.build()
        with self.assertRaises(signature.SignatureError) as caught:
            signature.seal([document, document], self.ledger)
        self.assertEqual(caught.exception.code, 'SENSITIVE_SIGN_ALREADY_SIGNED')
        self.assertFalse(self.ledger.exists())

    def test_a_ledger_that_cannot_be_read_is_not_the_same_as_one_that_cannot_be_written(self):
        # Two states that look alike and must not share a name.  A file that was
        # read and could not be parsed means "this version's status is unknowable";
        # a directory wearing the ledger's own name means "nothing was read at
        # all", and claiming the ledger held something unreadable would be a
        # fiction about a file that does not exist.
        #
        # Both targets keep the *right* name and the *right* section, so that what
        # separates them is the state of the destination rather than the name rule -
        # a refusal earned by the wrong file name would measure the wrong clause.
        self.ledger.write_text('not json at all\n', encoding='utf-8')
        document, _, _, _ = self.build()
        with self.assertRaises(signature.SignatureError) as caught:
            signature.seal([document], self.ledger)
        self.assertEqual(caught.exception.code, 'SENSITIVE_SIGN_LEDGER_INVALID')
        self.ledger.unlink()
        self.ledger.mkdir()
        with self.assertRaises(signature.SignatureError) as caught:
            signature.seal([document], self.ledger)
        self.assertEqual(caught.exception.code, 'SENSITIVE_SIGN_WRITE_FAILED')
        self.assertEqual(sorted(item.name for item in self.section.iterdir()),
                         [signature.SIGNATURE_NAME])

    def test_a_forbidden_destination_is_refused_before_anything_is_opened(self):
        document, _, _, _ = self.build()
        publish = self.scratch / vault.PUBLISH_ROOT_NAME / signature.SIGNATURE_SECTION
        publish.mkdir(parents=True, exist_ok=True)
        with self.assertRaises(signature.SignatureError) as caught:
            signature.seal([document], publish / signature.SIGNATURE_NAME)
        self.assertEqual(caught.exception.code, 'SENSITIVE_SIGN_TARGET_FORBIDDEN')
        self.assertEqual(sorted(item.name for item in publish.iterdir()), [])

    def test_an_empty_batch_is_refused_rather_than_creating_an_empty_file(self):
        with self.assertRaises(signature.SignatureError) as caught:
            signature.seal([], self.ledger)
        self.assertEqual(caught.exception.code, 'SENSITIVE_SIGN_INPUT_INVALID')
        self.assertFalse(self.ledger.exists())

    def test_a_record_with_an_unknown_field_is_refused_at_the_write(self):
        document, _, _, _ = self.build()
        with self.assertRaises(signature.SignatureError) as caught:
            signature.seal([{**document, 'documentText': '整篇原文'}], self.ledger)
        self.assertEqual(caught.exception.code, 'SENSITIVE_SIGN_FIELD_UNKNOWN')
        self.assertFalse(self.ledger.exists())

    def test_the_writer_does_not_echo_what_it_wrote(self):
        # A writer that returned the text would leave a second copy of the ledger in
        # the caller's log, which is the one thing an accumulating record must not do.
        document, _, _, _ = self.build()
        self.assertEqual(signature.seal([document], self.ledger), 1)

    def test_the_ledger_is_written_with_lf_endings_and_one_object_per_line(self):
        document, _, _, _ = self.build()
        signature.seal([document], self.ledger)
        raw = self.ledger.read_bytes()
        self.assertNotIn(b'\r\n', raw)
        self.assertEqual(len(signature.read_records(self.ledger)), 1)


@unittest.skipUnless(os.name == 'nt', 'real Windows junction boundary')
class JunctionSealTests(_Base):
    def junction(self, link, destination):
        made = subprocess.run(['cmd.exe', '/d', '/c', 'mklink', '/J',
                               str(link), str(destination)], capture_output=True)
        self.assertEqual(made.returncode, 0, 'junction setup failed: ' + repr(made.stderr))
        self.addCleanup(os.rmdir, link)
        self.assertEqual(link.resolve(), destination.resolve())

    def test_section_junction_is_refused_before_creating_a_published_ledger(self):
        publish = self.scratch / vault.PUBLISH_ROOT_NAME
        publish.mkdir()
        section = self.scratch / signature.SIGNATURE_SECTION
        self.junction(section, publish)
        with self.assertRaises(signature.SignatureError) as caught:
            signature.seal([self.document()], section / signature.SIGNATURE_NAME)
        self.assertEqual(caught.exception.code, 'SENSITIVE_SIGN_TARGET_FORBIDDEN')
        self.assertEqual(list(publish.iterdir()), [])

    def test_nested_junction_is_refused_before_reading_or_appending_existing_ledger(self):
        publish = self.scratch / vault.PUBLISH_ROOT_NAME
        publish.mkdir()
        stored = publish / signature.SIGNATURE_NAME
        stored.write_bytes(b'protected sentinel\n')
        section = self.scratch / signature.SIGNATURE_SECTION
        section.mkdir()
        link = section / 'nested'
        self.junction(link, publish)
        with patch.object(signature, 'read_records', side_effect=AssertionError('must not read')):
            with self.assertRaises(signature.SignatureError) as caught:
                signature.seal([self.document()], link / signature.SIGNATURE_NAME)
        self.assertEqual(caught.exception.code, 'SENSITIVE_SIGN_TARGET_FORBIDDEN')
        self.assertEqual(stored.read_bytes(), b'protected sentinel\n')

    def test_ancestor_junction_to_non_publish_directory_is_also_refused(self):
        outside = self.scratch / 'outside'
        (outside / signature.SIGNATURE_SECTION).mkdir(parents=True)
        link = self.scratch / 'case-alias'
        self.junction(link, outside)
        with self.assertRaises(signature.SignatureError) as caught:
            signature.seal([self.document()], link / signature.SIGNATURE_SECTION / signature.SIGNATURE_NAME)
        self.assertEqual(caught.exception.code, 'SENSITIVE_SIGN_TARGET_FORBIDDEN')
        self.assertEqual(list((outside / signature.SIGNATURE_SECTION).iterdir()), [])

    def test_hardlinked_ledger_is_refused_without_touching_other_name(self):
        section = self.scratch / signature.SIGNATURE_SECTION
        section.mkdir()
        publish = self.scratch / vault.PUBLISH_ROOT_NAME
        publish.mkdir()
        other = publish / 'shared.jsonl'
        other.write_bytes(b'')
        target = section / signature.SIGNATURE_NAME
        os.link(other, target)
        self.assertGreater(target.stat().st_nlink, 1)
        with self.assertRaises(signature.SignatureError) as caught:
            signature.seal([self.document()], target)
        self.assertEqual(caught.exception.code, 'SENSITIVE_SIGN_TARGET_FORBIDDEN')
        self.assertEqual(other.read_bytes(), b'')

    def test_ordinary_nested_directory_still_supports_new_and_existing_ledger(self):
        section = self.scratch / signature.SIGNATURE_SECTION / 'nested'
        section.mkdir(parents=True)
        target = section / signature.SIGNATURE_NAME
        first = self.document()
        second = {**first, 'releaseId': DOCUMENT}
        second['recordDigest'] = signature.digest(
            {key: value for key, value in second.items() if key != 'recordDigest'})
        self.assertEqual(signature.seal([first], target), 1)
        self.assertEqual(signature.seal([second], target), 1)
        self.assertEqual(signature.read_records(target), [first, second])

    def test_directory_redirected_after_ledger_read_is_rechecked_before_append(self):
        section = self.scratch / signature.SIGNATURE_SECTION
        section.mkdir()
        target = section / signature.SIGNATURE_NAME
        target.write_bytes(b'')
        publish = self.scratch / vault.PUBLISH_ROOT_NAME
        publish.mkdir()
        saved = self.scratch / 'original-audit-directory'
        original_read = signature.read_records

        def redirect_after_read(path):
            records = original_read(path)
            section.rename(saved)
            self.junction(section, publish)
            return records

        with patch.object(signature, 'read_records', side_effect=redirect_after_read):
            with self.assertRaises(signature.SignatureError) as caught:
                signature.seal([self.document()], target)
        self.assertEqual(caught.exception.code, 'SENSITIVE_SIGN_TARGET_FORBIDDEN')
        self.assertEqual(list(publish.iterdir()), [])
        self.assertEqual((saved / signature.SIGNATURE_NAME).read_bytes(), b'')


class ContractTests(unittest.TestCase):
    """The pin: a document about the product, derivable from the engine alone."""

    def test_the_contract_names_the_four_clauses_as_four_steps(self):
        self.assertEqual(list(signature.SIGN_STEPS),
                         ['reviewer-recorded', 'rules-version-recorded',
                          'report-attested', 'materials-rehashed'])
        self.assertEqual(len(signature.contract()['steps']), 4)

    def test_the_pin_carries_the_field_table_it_is_a_claim_about(self):
        contract = signature.contract()
        self.assertEqual([field['name'] for field in contract['fields']],
                         [name for name, _ in signature.RECORD_FIELDS])
        self.assertEqual({field['kind'] for field in contract['fields']},
                         set(signature.FIELD_KINDS))
        self.assertEqual(contract['fieldKinds'], list(signature.FIELD_KINDS))

    def test_the_pin_declares_the_screen_policy_rather_than_only_the_field_list(self):
        # The field list says *which* fields are touched; the policy says what
        # happens to them.  Two fields, two answers, and the divergence from T08.3's
        # single `rewrite` is the point of the clause.
        self.assertEqual([(row['field'], row['policy'])
                          for row in signature.contract()['screenPolicy']],
                         [('reviewer', 'refuse'), ('correlationId', 'rewrite')])

    def test_the_pin_declares_the_section_and_the_name_it_will_use(self):
        contract = signature.contract()
        self.assertEqual(contract['signatureSection'], signature.SIGNATURE_SECTION)
        self.assertEqual(contract['signatureName'], signature.SIGNATURE_NAME)
        self.assertNotEqual(contract['signatureSection'], vault.PUBLISH_ROOT_NAME)

    def test_the_pin_reuses_the_audit_layers_handle_pattern_rather_than_restating_it(self):
        # A handle that passed here but failed in the audit layer would break the
        # correlation the two records exist for, so the pattern is referenced.
        self.assertEqual(signature.contract()['correlationPattern'],
                         audit.CORRELATION_PATTERN.pattern)

    def test_every_code_has_an_entry_in_the_vocabulary_and_no_duplicates(self):
        self.assertEqual(len(set(signature.SIGN_CODES)), len(signature.SIGN_CODES))
        self.assertEqual(list(signature.SignatureError.CODES), list(signature.SIGN_CODES))

    def test_the_layer_that_records_a_signature_does_not_reach_into_the_publisher(self):
        # This package deliberately does not depend on `publish`: a signature layer
        # that imported the publisher's digests could not be built before it.  The
        # two rules are therefore repeated, and a product test asserts that the two
        # copies agree - which is what keeps the repetition from becoming a second
        # answer.
        source = (REPO / 'python-core/desensitizer_core/sensitive').glob('*.py')
        for path in source:
            text = path.read_text(encoding='utf-8')
            for line in text.split('\n'):
                if line.strip().startswith(('import ', 'from ')) and 'publish' in line:
                    self.fail('%s imports the publisher: %s' % (path.name, line.strip()))

    def test_the_digest_widths_the_pin_declares_are_the_ones_the_engine_enforces(self):
        limits = signature.contract()['limits']
        self.assertEqual(limits['reviewerChars'], signature.MAX_REVIEWER_CHARS)
        self.assertEqual(limits['correlationChars'], signature.MAX_CORRELATION_CHARS)
        self.assertEqual(limits['materials'], signature.MAX_MATERIALS)
        self.assertEqual(limits['materialBytes'], signature.MAX_MATERIAL_BYTES)
        self.assertEqual(limits['digestChars'], signature.DIGEST_LENGTH)
        self.assertEqual(len(signature.digest({})), signature.DIGEST_LENGTH // 2)


if __name__ == '__main__':
    unittest.main()
