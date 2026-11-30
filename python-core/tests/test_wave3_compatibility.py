"""Frozen outputs produced by e50474b9, not current outputs relabelled v4."""
import base64
from copy import deepcopy
import hashlib
import json
from pathlib import Path
import sys
import unittest
sys.dont_write_bytecode = True
ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / 'python-core'))
from desensitizer_core.sensitive import resolution, review, decisions, signature
from desensitizer_core.publish import signature_v2

PATH = ROOT / 'tests/product/fixtures/wave3-legacy-v4.json'
SHA = '9868baaead51c4c7328eecb7586769a99f64d8b3494a224c39155e2af546b3bd'

class LegacyCompatibilityTests(unittest.TestCase):
    def setUp(self):
        self.before = PATH.read_bytes()
        self.assertEqual(hashlib.sha256(self.before).hexdigest(), SHA)
        self.f = json.loads(self.before)

    def tearDown(self):
        self.assertEqual(PATH.read_bytes(), self.before)

    def test_continue_baseline_resolution_and_standing_decision_without_rescan(self):
        f = self.f
        actual = resolution.resolve([f['document']], f['policy'], scan_receipt=f['scan'])
        self.assertEqual(actual, f['resolution'])
        listing = review.findings_list(actual)
        self.assertEqual(listing, f['listing'])
        self.assertEqual(decisions.replay(f['journal'], listing, f['salt']), f['decision'])
        self.assertEqual(actual['ruleSetVersion'], 'sensitive-rules-v4')
        self.assertFalse(any(x['variant'] == 'org-declared-alias' for d in actual['documents'] for x in d['findings']))
        fresh = resolution.resolve([f['document']], f['policy'])
        self.assertEqual(fresh['ruleSetVersion'], 'sensitive-rules-v5')
        self.assertTrue(any(x['variant'] == 'org-declared-alias' for d in fresh['documents'] for x in d['findings']))

    def test_legacy_unknown_generation_or_changed_sources_fail_closed(self):
        f = self.f
        for change in ('generation', 'hash', 'span', 'new-alias'):
            receipt = deepcopy(f['scan'])
            if change == 'generation': receipt['ruleSetVersion'] = 'sensitive-rules-v99'
            elif change == 'hash': receipt['documents'][0]['textSha256'] = 'a' * 64
            elif change == 'span': receipt['documents'][0]['findings'][0]['text'] += '改'
            else: receipt['documents'][0]['findings'][0]['variant'] = 'org-declared-alias'
            with self.subTest(change=change), self.assertRaises(resolution.ResolutionError):
                resolution.resolve([f['document']], f['policy'], scan_receipt=receipt)

    def test_both_baseline_ledgers_verify_and_first_sign_uses_bound_generation(self):
        f = self.f
        for suffix, engine, check in [('V1', signature, signature._checked_record), ('V2', signature_v2, signature_v2.checked_record)]:
            old = f['signature' + suffix]
            self.assertEqual(check(old), old)
            params = f['params' + suffix]
            args = [base64.b64decode(params['manifestBase64']), params['report'], params['materialReadings'],
                    params['reviewer'], params['signedAt'], params['correlationId']]
            if suffix == 'V2': args.append(params['publicationBinding'])
            self.assertEqual(engine.record_from_snapshot(*args, recognition_version='sensitive-rules-v4')[0], old)
            current = engine.record_from_snapshot(*args)[0]
            self.assertEqual(current['ruleSetVersion'], 'sensitive-rules-v5')
            with self.assertRaises(signature.SignatureError):
                engine.record_from_snapshot(*args, recognition_version='sensitive-rules-v99')
            bad = dict(old, ruleSetVersion='sensitive-rules-v99')
            bad['recordDigest'] = signature.digest({k:v for k,v in bad.items() if k!='recordDigest'})
            with self.assertRaises(signature.SignatureError): check(bad)
            ledger = (json.dumps(old, ensure_ascii=False, sort_keys=True) + '\n').encode()
            with self.assertRaises(signature.SignatureError) as duplicate:
                engine.prepare_append([old], ledger)
            self.assertEqual(duplicate.exception.code, 'SENSITIVE_SIGN_ALREADY_SIGNED')

if __name__ == '__main__': unittest.main()
