import importlib.util
from pathlib import Path
import unittest

ROOT = Path(__file__).resolve().parents[2]


class PolicyTests(unittest.TestCase):
    def module(self):
        path = ROOT / 'tools/mineru/model_policy.py'
        self.assertTrue(path.exists(), 'restricted maintenance model policy is missing')
        spec = importlib.util.spec_from_file_location('mineru_model_policy', path)
        mod = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(mod)
        return mod

    def test_unreviewed_advisory_or_version_is_blocked(self):
        mod = self.module()
        policy = {'scope':'restricted-maintenance-only', 'productionReady':False,
                  'packages':[{'name':'a','version':'1','advisoryIds':['KNOWN']}]}
        findings = [{'name':'a','version':'1','vulnerabilities':[{'id':'KNOWN'}]}]
        self.assertEqual(mod.review_advisories(findings,policy), 'restricted-maintenance-only')
        for altered in [[{'name':'a','version':'2','vulnerabilities':[{'id':'KNOWN'}]}],
                        [{'name':'a','version':'1','vulnerabilities':[{'id':'NEW'}]}]]:
            with self.assertRaises(ValueError):
                mod.review_advisories(altered,policy)
        with self.assertRaises(ValueError):
            mod.review_advisories(findings,{**policy,'productionReady':True})
        self.assertTrue(hasattr(mod, 'require_os_denial'))
        with self.assertRaises(ValueError):
            mod.require_os_denial(False)
        mod.require_os_denial(True)

    def test_remote_nested_configuration_and_model_substitution_are_blocked(self):
        mod = self.module()
        config = {'model_type':'qwen2_vl','architectures':['Qwen2VLForConditionalGeneration']}
        tokenizer = {'processor_class':'Qwen2VLProcessor','tokenizer_class':'Qwen2Tokenizer'}
        mod.validate_configuration(config,tokenizer)
        for key in ['auto_map','trust_remote_code','_attn_implementation_internal','_attn_implementation','attn_implementation','weight_map','custom_pipelines']:
            with self.assertRaises(ValueError):
                mod.validate_configuration({**config,'nested':[{'deep':{key:'attacker/model'}}]},tokenizer)
        with self.assertRaises(ValueError):
            mod.validate_configuration({**config,'model_type':'lightglue'},tokenizer)
        with self.assertRaises(ValueError):
            mod.validate_configuration(config,{**tokenizer,'chat_template':{'../escape':'payload'}})
        with self.assertRaises(ValueError):
            mod.validate_configuration(config,{**tokenizer,'chat_template':[{'name':'../escape','template':'payload'}]})


if __name__ == '__main__':
    unittest.main()
