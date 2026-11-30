"""Candidate 11 P2: production sidecar entry, review lifecycle and decoys.
All names, organisations, addresses and number strings below are synthetic.
"""
import sys
from pathlib import Path
import unittest
from unittest.mock import patch
sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).absolute().parents[2] / 'python-core'))
from desensitizer_core.sensitive import scan, resolve, review, decisions
from desensitizer_core import sidecar_worker

POLICY = {'enabled': ['name', 'organization', 'address', 'id_card']}
FULL = '星澜科技有限公司'
DECLARED = FULL + '（以下简称“星澜”）。'
DOCS = [{'documentId': 'd1', 'text': DECLARED}, {'documentId': 'd2', 'text': '星澜主张付款。'}]
SALT = 'synthetic-wave3-case-salt'

def sidecar_docs(documents):
    with patch.object(sidecar_worker, '_case_inputs'):
        return sidecar_worker.case_scan({'params': {'input': {'policy': POLICY, 'documents': documents}}}, '.')['receipt']

class NarrowTests(unittest.TestCase):
    def test_strong_role_rare_names_and_codepoint_spans(self):
        for name in ('王𠮷喆', '欧阳㐀玥', '张龘'):
            text = '合成😀证人：' + name + '。'
            found = [f for f in scan(text, POLICY)['findings'] if f['categoryId'] == 'name']
            self.assertEqual([f['text'] for f in found], [name])
            self.assertEqual(text[found[0]['start']:found[0]['end']], name)
        for text in ('𠮷喆产品说明。', '原告：星澜科技有限公司。', '被告公司承担责任。', '证人：法律规定。'):
            self.assertFalse([f for f in scan(text, POLICY)['findings'] if f['categoryId'] == 'name'], text)

    def test_building_door_tail_requires_real_address_anchor(self):
        for address in ('北京市朝阳区建国路88号3栋2单元1201室', '建国路88号A座1201室',
                        '北京市朝阳区建国路88号院3号楼2单元1201室'):
            hits = scan('送达地址：' + address + '，金额1201元。', POLICY)['findings']
            self.assertEqual([f['text'] for f in hits if f['categoryId'] == 'address'], [address])
        for decoy in ('第3栋2单元1201室产品编号', '合同88号3栋', '数量1201室', '建国路产品说明'):
            self.assertFalse([f for f in scan(decoy, POLICY)['findings'] if f['categoryId'] == 'address'], decoy)

    def test_ocr_id_is_low_confidence_not_identity_anchor(self):
        raw = '11O1O11985O3O5OO39'
        row = next(f for f in scan('身份证：' + raw + '。', POLICY)['findings'] if f['categoryId'] == 'id_card')
        self.assertEqual(row['text'], raw)
        self.assertFalse(row['verified'])
        self.assertLess(row['confidencePermille'], 500)
        self.assertEqual(row['evidence']['fold'], 'ocr')
        self.assertEqual(row['variant'], 'id18-unverified')
        self.assertTrue(next(f for f in scan('身份证：110101198503050039。', POLICY)['findings'] if f['categoryId'] == 'id_card')['verified'])
        for text in ('流水号：' + raw, '身份证：11O1O119999999OO39', 'A' + raw + 'B'):
            self.assertFalse([f for f in scan(text, POLICY)['findings'] if f['categoryId'] == 'id_card'], text)

    def test_sidecar_scan_and_resolution_share_case_local_declarations(self):
        receipt = sidecar_docs(DOCS)
        alias = receipt['documents'][1]['findings'][0]
        self.assertEqual((alias['text'], alias['variant']), ('星澜', 'org-declared-alias'))
        resolved = resolve(DOCS, POLICY)
        orgs = [e for e in resolved['entities'] if e['categoryId'] == 'organization']
        self.assertEqual(len(orgs), 1)
        self.assertEqual(set(orgs[0]['surfaceForms']), {FULL, '星澜'})
        for scanned, grouped in zip(receipt['documents'], resolved['documents']):
            self.assertEqual([(f['start'], f['end'], f['variant']) for f in scanned['findings']],
                             [(f['start'], f['end'], f['variant']) for f in grouped['findings']])
        listing = review.findings_list(resolved)
        trail = decisions.new_journal(listing['resolutionVersion'], SALT)
        state = decisions.replay(trail, listing, SALT)
        self.assertTrue(all(e['state'] == 'undecided' for e in state['entries']))
        self.assertFalse(state['stats']['readyToPublish'])

    def test_ambiguous_undeclared_and_other_case_do_not_inherit(self):
        ambiguous = DOCS + [{'documentId': 'd3', 'text': '云岫商贸有限公司（简称“星澜”）。'}]
        self.assertFalse(sidecar_docs(ambiguous)['documents'][1]['findings'])
        self.assertFalse(sidecar_docs([DOCS[1]])['documents'][0]['findings'])
        for text in (FULL + '。星澜主张付款。', FULL + '（简称“公司”）。公司主张付款。'):
            self.assertFalse([f for f in scan(text, POLICY)['findings'] if f['variant'] == 'org-declared-alias'])
        inside_longer = scan(DECLARED + '新星澜制造有限公司。', POLICY)['findings']
        self.assertFalse([f for f in inside_longer if f['variant'] == 'org-declared-alias' and f['start'] >= len(DECLARED)])

    def test_confirmation_never_spreads_without_explicit_review_and_rebinds_on_ambiguity(self):
        listing = review.findings_list(resolve(DOCS, POLICY))
        full_row = next(r for r in listing['rows'] if r['text'] == FULL)
        alias_rows = [r for r in listing['rows'] if r['text'] == '星澜']
        trail = decisions.new_journal(listing['resolutionVersion'], SALT)
        trail = decisions.decide(trail, listing, SALT, full_row['rowId'], 'confirm', '合成律师', '2026-11-30T12:00:00Z')
        view = decisions.replay(trail, listing, SALT)
        self.assertTrue(all(e['state'] == 'undecided' for e in view['entries'] if e['rowId'] in {r['rowId'] for r in alias_rows}))
        # Existing explicit per-entity review can confirm all suggestions. No
        # hidden confirmation state is introduced by abbreviation detection.
        for row in alias_rows:
            trail = decisions.decide(trail, listing, SALT, row['rowId'], 'confirm', '合成律师', '2026-11-30T12:00:01Z')
        self.assertTrue(decisions.replay(trail, listing, SALT)['stats']['readyToPublish'])
        for row in listing['rows']:
            seq = next(r['seq'] for r in reversed(trail['records']) if r['rowId'] == row['rowId'])
            trail = decisions.decide(trail, listing, SALT, row['rowId'], 'revoke', '合成律师', '2026-11-30T12:00:02Z', revokes=seq)
        self.assertFalse(decisions.replay(trail, listing, SALT)['stats']['readyToPublish'])
        changed = review.findings_list(resolve(DOCS + [{'documentId': 'd3', 'text': '云岫商贸有限公司（简称“星澜”）。'}], POLICY))
        # Changed finding membership/value refuses stale trails rather than
        # silently applying the old full-name/alias confirmations.
        with self.assertRaises(decisions.DecisionError):
            decisions.replay(trail, changed, SALT)

if __name__ == '__main__':
    unittest.main()
