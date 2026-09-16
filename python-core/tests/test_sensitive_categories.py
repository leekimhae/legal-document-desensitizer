"""Unit tests for the selectable category catalogue and the lawyer's policy.

The refusals matter more than the successes here: every one of them replaces a
silent pass with a named error, so each is asserted by code, not by message.
"""
import importlib
from pathlib import Path
import sys
import unittest

sys.dont_write_bytecode = True
REPO = Path(__file__).absolute().parents[2]
sys.path.insert(0, str(REPO / 'python-core'))
MODULE = REPO / 'python-core/desensitizer_core/sensitive/categories.py'


class CategoryTests(unittest.TestCase):
    def setUp(self):
        self.assertTrue(MODULE.is_file(), 'category catalogue is not implemented')
        self.c = importlib.import_module('desensitizer_core.sensitive.categories')

    def test_every_catalogue_entry_is_implemented_and_ordered(self):
        c = self.c
        # The two versions are not written out here: the policy version is pinned
        # by `contracts/sensitive/category-catalog-v1.json` (asserted in
        # `test_a_policy_is_normalised_to_catalogue_order_regardless_of_click_order`)
        # and the rule set version by the same export, so a version bump updates
        # one contract instead of every test that mentions it.
        #
        # T05.3 makes the whole catalogue selectable, so "the six structured
        # ones" is no longer the assertion: what matters now is that no entry is
        # declared and then left behind, which is the state T05.1 shipped in.
        self.assertEqual([entry['id'] for entry in c.CATEGORIES if not entry['implemented']], [])
        self.assertEqual(c.IMPLEMENTED_IDS, c.category_ids())
        self.assertEqual(len(c.CATEGORIES), 12)
        # Catalogue order is the scan order, so it must be priority order.
        self.assertEqual(list(c.category_ids()),
                         [entry['id'] for entry in sorted(c.CATEGORIES, key=lambda e: e['priority'])])
        self.assertEqual(len({entry['id'] for entry in c.CATEGORIES}), len(c.CATEGORIES))
        self.assertEqual(len({entry['priority'] for entry in c.CATEGORIES}), len(c.CATEGORIES))
        for entry in c.CATEGORIES:
            self.assertIn(entry['id'], c.BY_ID)
            self.assertIs(type(entry['implemented']), bool)
            self.assertTrue(entry['label'] and entry['tokenLabel'] and entry['description'])

    def test_a_declared_but_unimplemented_category_is_still_refused(self):
        c = self.c
        # T05.1 shipped with six categories declared and unimplemented, and
        # asserted the named refusal for them here.  T05.3 implements all twelve,
        # so the refusal is now driven through an injected catalogue: the rule it
        # protects - a lawyer must never receive a clean-looking scan for a
        # category nobody examined - is still live, and it has to stay testable
        # at a time when every declared category happens to have a rule.
        entries = tuple(dict(entry, implemented=(entry['id'] != 'name')) for entry in c.CATEGORIES)
        self.assertEqual([entry['id'] for entry in entries if not entry['implemented']], ['name'])
        with self.assertRaises(c.CategoryError) as raised:
            c.resolve_policy({'enabled': ['id_card', 'name']}, entries=entries)
        self.assertEqual(raised.exception.code, 'SENSITIVE_CATEGORY_NOT_IMPLEMENTED')
        # The identical selection against the real catalogue is a valid request,
        # so the refusal above is attributable to the flag and not to the id.
        self.assertEqual(c.resolve_policy({'enabled': ['id_card', 'name']})['enabled'],
                         ('id_card', 'name'))

    def test_a_policy_is_normalised_to_catalogue_order_regardless_of_click_order(self):
        import json
        c = self.c
        resolved = c.resolve_policy({'policyVersion': c.POLICY_VERSION,
                                     'enabled': ['email', 'id_card', 'phone']})
        self.assertEqual(resolved['enabled'], ('id_card', 'phone', 'email'))
        # `disabled` is the complement over the whole catalogue, so it is derived
        # rather than listed: T05.3 took the catalogue from six to twelve and this
        # assertion did not have to change.
        self.assertEqual(resolved['disabled'],
                         tuple(cid for cid in c.IMPLEMENTED_IDS
                               if cid not in ('id_card', 'phone', 'email')))
        # A receipt must carry the version the pinned contract declares, or the
        # offline side would reject it with an unexplained refusal.
        exported = json.loads((REPO / 'contracts/sensitive/category-catalog-v1.json').read_text('utf-8'))
        self.assertEqual(resolved['ruleSetVersion'], exported['ruleSetVersion'])
        self.assertEqual(c.POLICY_VERSION, exported['policyVersion'])

    def test_unusable_policies_are_refused_with_the_shared_cross_language_code(self):
        import json
        c = self.c
        contract = json.loads((REPO / 'contracts/sensitive/policy-refusals-v1.json').read_text('utf-8'))
        self.assertTrue(contract['refused'] and contract['accepted'])
        for case in contract['refused']:
            with self.assertRaises(c.CategoryError, msg=case['note']) as raised:
                c.resolve_policy(case['input'])
            self.assertEqual(raised.exception.code, case['code'], case['note'])
        for case in contract['accepted']:
            resolved = c.resolve_policy(case['input'])
            self.assertEqual(list(resolved['enabled']), case['enabled'], case['note'])
            self.assertEqual(list(resolved['disabled']), case['disabled'], case['note'])
        # An unknown code from elsewhere must not leak through as-is.
        self.assertEqual(c.CategoryError('SOMETHING_ELSE').code, 'SENSITIVE_POLICY_INVALID')

    def test_the_catalogue_export_matches_the_checked_in_contract(self):
        import json
        c = self.c
        exported = json.loads((REPO / 'contracts/sensitive/category-catalog-v1.json').read_text('utf-8'))
        live = json.loads(json.dumps(c.catalog(), ensure_ascii=False))
        self.assertEqual(exported, live)
        self.assertEqual(live['schemaVersion'], 1)
        self.assertEqual(live['ruleSetVersion'], c.RULE_SET_VERSION)
        self.assertEqual(live['categories'][0]['id'], 'id_card')

    def test_the_variant_table_matches_the_checked_in_contract(self):
        import json
        from desensitizer_core import sensitive
        exported = json.loads((REPO / 'contracts/sensitive/rule-variants-v1.json').read_text('utf-8'))
        live = json.loads(json.dumps(sensitive.rule_variants(), ensure_ascii=False))
        self.assertEqual(exported, live)
        # `verified` is not stored in the variant: it is what the `-unverified`
        # suffix means, in both directions, and the offline contract enforces
        # the same equivalence on every finding.
        for entry in live['variants']:
            self.assertEqual(entry['variant'].endswith('-unverified'), not entry['verified'], entry)
        # Every selectable category must be able to produce a verified find.
        verified = {entry['categoryId'] for entry in live['variants'] if entry['verified']}
        self.assertEqual(verified, set(sensitive.IMPLEMENTED_IDS))


if __name__ == '__main__':
    unittest.main()
