"""Tests for the scored-decoding patch over the pinned Transformers backend."""
import ast
import importlib
import sys
import types
import unittest
from pathlib import Path

sys.dont_write_bytecode = True
REPO = Path(__file__).absolute().parents[2]
sys.path.insert(0, str(REPO / 'python-core'))
PACKAGES = REPO / '.runtime/mineru-3.4.5-cpu/packages'
MODULE = REPO / 'python-core/desensitizer_core/mineru_scored.py'


def _runtime():
    """The pinned runtime supplies the upstream types these tests exercise."""
    if str(PACKAGES) not in sys.path:
        sys.path.insert(0, str(PACKAGES))
    import torch
    from mineru_vl_utils.vlm_client.base_client import ScoredOutput, UnsupportedError, VlmClient
    from mineru_vl_utils.vlm_client.transformers_client import TransformersVlmClient
    return torch, ScoredOutput, UnsupportedError, VlmClient, TransformersVlmClient


class ScoredPatchTests(unittest.TestCase):
    def module(self):
        self.assertTrue(MODULE.is_file(), 'scored decoding patch is not implemented')
        return importlib.import_module('desensitizer_core.mineru_scored')

    def backend(self, generate=None):
        """The real pinned backend class, built without the pinned model."""
        _torch, _ScoredOutput, _Unsupported, VlmClient, TransformersVlmClient = _runtime()
        self.assertTrue(issubclass(TransformersVlmClient, VlmClient))
        instance = TransformersVlmClient.__new__(TransformersVlmClient)
        instance.model = types.SimpleNamespace(generate=generate)
        instance.processor = types.SimpleNamespace()
        return instance

    def test_enable_reports_the_reason_before_it_touches_a_real_model(self):
        m = self.module()
        self.assertEqual(m.enable(object()), 'MODEL_GENERATE_UNAVAILABLE')
        self.assertEqual(m.enable(types.SimpleNamespace(client=None)), 'MODEL_GENERATE_UNAVAILABLE')
        self.assertEqual(m.enable(types.SimpleNamespace(client=self.backend())), 'MODEL_GENERATE_UNAVAILABLE')
        self.assertFalse(m.scored_available(types.SimpleNamespace(client=self.backend())))

    def test_the_pinned_backend_overrides_both_scored_methods_only_to_raise(self):
        """An overriding `UnsupportedError` stub is not native support."""
        m = self.module()
        _torch, _ScoredOutput, UnsupportedError, _VlmClient, TransformersVlmClient = _runtime()
        self.assertTrue(m._is_unsupported_stub(TransformersVlmClient.predict_scored))
        self.assertTrue(m._is_unsupported_stub(TransformersVlmClient.batch_predict_scored))
        with self.assertRaises(UnsupportedError):
            TransformersVlmClient.predict_scored(self.backend(), None)
        self.assertFalse(m._native_scored(self.backend(), _VlmClient))

    def test_the_pinned_backend_is_actually_patched_and_reports_usable_scores(self):
        m = self.module()
        backend = self.backend(generate=lambda **kwargs: None)
        client = types.SimpleNamespace(client=backend)
        original = backend.model.generate

        self.assertIsNone(m.enable(client))

        self.assertTrue(client.scored)
        self.assertTrue(m.scored_available(client))
        self.assertIsNot(backend.model.generate, original)
        self.assertTrue(callable(backend.predict_scored))
        self.assertTrue(callable(backend.batch_predict_scored))
        # The class itself is untouched: only this instance serves scored decoding.
        self.assertNotIn('predict_scored', vars(type(backend)))

    def test_enable_is_idempotent_and_keeps_the_single_installed_patch(self):
        m = self.module()
        backend = self.backend(generate=lambda **kwargs: None)
        client = types.SimpleNamespace(client=backend)

        self.assertIsNone(m.enable(client))
        state = backend._mineru_scored_state
        patched = backend.model.generate
        self.assertIsNone(m.enable(client))

        self.assertIs(backend._mineru_scored_state, state)
        self.assertIs(backend.model.generate, patched)

    def test_a_native_implementation_is_left_untouched(self):
        m = self.module()
        _torch, _ScoredOutput, _Unsupported, VlmClient, _TransformersVlmClient = _runtime()

        class NativeBackend(VlmClient):
            def __init__(self, model):
                self.model, self.processor = model, types.SimpleNamespace()

            def predict_scored(self, image, prompt='', sampling_params=None, priority=None):
                return None

            def batch_predict_scored(self, images, prompts='', sampling_params=None, priority=None):
                return []

        backend = NativeBackend(types.SimpleNamespace(generate=lambda **kwargs: None))
        client = types.SimpleNamespace(client=backend)

        self.assertTrue(m._native_scored(backend, VlmClient))
        self.assertIsNone(m.enable(client))
        self.assertNotIn('_mineru_scored_state', vars(backend))
        self.assertTrue(m.scored_available(client))

    def test_module_imports_without_importing_torch(self):
        tree = ast.parse(MODULE.read_text('utf-8'))
        imported = [alias.name for node in tree.body if isinstance(node, (ast.Import, ast.ImportFrom))
                    for alias in node.names]
        self.assertEqual(imported, ['sys'])

    def test_capture_reads_log_softmax_of_the_sampled_token_and_releases_logits(self):
        m = self.module()
        torch, _ScoredOutput, _Unsupported, _VlmClient, _TransformersVlmClient = _runtime()
        generated, prompt = [3, 1], [9, 9, 9]
        scores = [torch.full((1, 5), 0.5) for _ in generated]
        scores[0][0, 3] = 4.0
        scores[1][0, 1] = -2.0
        output = types.SimpleNamespace(sequences=torch.tensor([prompt + generated]), scores=tuple(scores))

        record = m._capture(output, {'input_ids': torch.tensor([prompt])})

        expected = torch.log_softmax(scores[0][0].float(), dim=-1)[3].item()
        self.assertEqual(record['tokenIds'], generated)
        self.assertAlmostEqual(record['logprobs'][0], expected, places=6)
        self.assertLess(record['logprobs'][0], 0)
        self.assertIsNone(output.scores)

    def test_capture_refuses_anything_it_cannot_attribute_to_one_prompt(self):
        m = self.module()
        torch, _ScoredOutput, _Unsupported, _VlmClient, _TransformersVlmClient = _runtime()
        one = (torch.zeros(1, 5),)
        cases = [
            (types.SimpleNamespace(sequences=torch.tensor([[1, 2]]), scores=None), torch.tensor([[1, 2]])),
            (types.SimpleNamespace(sequences=torch.tensor([[1, 2]]), scores=one), torch.tensor([[1, 2]])),
            (types.SimpleNamespace(sequences=torch.tensor([[1, 2, 3]]), scores=one), None),
            (types.SimpleNamespace(sequences=torch.tensor([[1, 2, 3], [1, 2, 3]]), scores=one), torch.tensor([[1, 2]])),
            (types.SimpleNamespace(sequences=torch.tensor([[1, 2, 3]]), scores=one * 2), torch.tensor([[1, 2]])),
        ]
        for index, (output, input_ids) in enumerate(cases):
            with self.subTest(case=index):
                self.assertIsNone(m._capture(output, {'input_ids': input_ids}))

    def test_capture_rejects_a_token_outside_the_vocabulary(self):
        m = self.module()
        torch, _ScoredOutput, _Unsupported, _VlmClient, _TransformersVlmClient = _runtime()
        output = types.SimpleNamespace(sequences=torch.tensor([[1, 2, 7]]), scores=(torch.zeros(1, 5),))
        self.assertIsNone(m._capture(output, {'input_ids': torch.tensor([[1, 2]])}))

    def test_generate_wrapper_returns_only_sequences_and_keeps_the_call_arguments(self):
        m = self.module()
        torch, _ScoredOutput, _Unsupported, _VlmClient, _TransformersVlmClient = _runtime()
        seen = []
        sequences = torch.tensor([[1, 2, 3]])
        logits = torch.zeros(1, 5)
        logits[0, 3] = 2.0

        def generate(**kwargs):
            seen.append(kwargs)
            return types.SimpleNamespace(sequences=sequences, scores=(logits,))

        model = types.SimpleNamespace(generate=generate)
        state = {'records': []}
        original = m._install_generate(model, state)

        returned = model.generate(input_ids=torch.tensor([[1, 2]]), max_new_tokens=1)

        self.assertIs(returned, sequences)
        self.assertIsNot(model.generate, original)
        self.assertEqual(seen[0]['output_scores'], True)
        self.assertEqual(seen[0]['return_dict_in_generate'], True)
        self.assertEqual(seen[0]['input_ids'].tolist(), [[1, 2]])
        self.assertEqual(seen[0]['max_new_tokens'], 1)
        self.assertEqual(len(state['records']), 1)
        self.assertEqual(state['records'][0]['tokenIds'], [3])

    def test_the_wrapper_steps_aside_when_the_caller_already_asked_for_scores(self):
        m = self.module()
        seen = []
        marker = types.SimpleNamespace()

        def generate(**kwargs):
            seen.append(kwargs)
            return marker

        model = types.SimpleNamespace(generate=generate)
        state = {'records': None}
        m._install_generate(model, state)

        self.assertIs(model.generate(input_ids=None, output_scores=True), marker)
        self.assertIs(model.generate(input_ids=None, return_dict_in_generate=True), marker)
        self.assertIsNone(state['records'])
        self.assertNotIn('return_dict_in_generate', seen[0])

    def test_the_wrapper_still_returns_sequences_when_capture_fails(self):
        """An unscorable decode keeps its text: the caller only needs `sequences`."""
        m = self.module()
        torch, _ScoredOutput, _Unsupported, _VlmClient, _TransformersVlmClient = _runtime()
        sequences = torch.tensor([[1, 2, 3]])

        def generate(**kwargs):
            return types.SimpleNamespace(sequences=sequences, scores=None)

        model = types.SimpleNamespace(generate=generate)
        state = {'records': None}
        m._install_generate(model, state)

        self.assertIs(model.generate(input_ids=torch.tensor([[1, 2]])), sequences)
        self.assertIsNone(state['records'])

    def test_batch_preserves_input_order_and_marks_unscored_items(self):
        m = self.module()
        torch, ScoredOutput, _Unsupported, _VlmClient, _TransformersVlmClient = _runtime()
        state = {'records': None}

        class Owner:
            def batch_predict(self, images, prompts, sampling_params, priority):
                state['records'] = [{'tokenIds': [4], 'logprobs': [-0.5]}] if images[0] == 'scored' else []
                return ['scored-text' if images[0] == 'scored' else 'plain-text']

        values = m._batch(Owner(), state, ['scored'], '', None, None)
        self.assertIsInstance(values[0], ScoredOutput)
        self.assertEqual(values[0].text, 'scored-text')
        self.assertEqual(values[0].token_ids, [4])
        self.assertAlmostEqual(values[0].logprobs[0], -0.5, places=6)
        self.assertAlmostEqual(values[0].perplexity, torch.exp(torch.tensor(0.5)).item(), places=6)
        self.assertAlmostEqual(values[0].min_logprob, -0.5, places=6)

        values = m._batch(Owner(), state, ['plain'], '', None, None)
        self.assertEqual(values[0].text, 'plain-text')
        self.assertEqual(values[0].token_ids, [])
        self.assertEqual(values[0].logprobs, [])
        self.assertEqual(values[0].perplexity, float('inf'))
        self.assertEqual(values[0].min_logprob, float('-inf'))

    def test_batch_rejects_misaligned_arguments_before_any_decode(self):
        m = self.module()
        _torch, _ScoredOutput, _Unsupported, _VlmClient, _TransformersVlmClient = _runtime()

        class Owner:
            def batch_predict(self, *args, **kwargs):
                raise AssertionError('no decode should happen')

        for images, prompts, params, priority in [(None, '', None, None), ([], '', None, None),
                                                  (['a'], ['p', 'q'], None, None),
                                                  (['a'], '', ['x', 'y'], None), (['a'], '', None, [1, 2])]:
            with self.subTest(images=images):
                with self.assertRaises((TypeError, ValueError)):
                    m._batch(Owner(), {'records': None}, images, prompts, params, priority)

    def test_recognition_text_is_never_rebuilt_from_the_scores(self):
        """The patch owns no decoding: it hands the library back `sequences` itself."""
        m = self.module()
        torch, _ScoredOutput, _Unsupported, _VlmClient, _TransformersVlmClient = _runtime()
        sequences = torch.tensor([[1, 2, 3]])

        def generate(**kwargs):
            return types.SimpleNamespace(sequences=sequences, scores=(torch.zeros(1, 5),))

        model = types.SimpleNamespace(generate=generate)
        state = {'records': []}
        m._install_generate(model, state)
        returned = model.generate(input_ids=torch.tensor([[1, 2]]))

        self.assertIs(returned, sequences)
        self.assertEqual(len(state['records']), 1)
        self.assertEqual(sorted(state['records'][0]), ['logprobs', 'tokenIds'])
        self.assertNotIn('text', state['records'][0])

    def test_one_captured_decode_reaches_the_batch_as_its_single_record(self):
        """The shape `_one` reads back must be the list its `len(records) == 1` expects."""
        m = self.module()
        torch, ScoredOutput, _Unsupported, _VlmClient, _TransformersVlmClient = _runtime()
        logits = torch.zeros(1, 5)
        logits[0, 3] = 2.0
        model = types.SimpleNamespace()
        model.generate = lambda **kwargs: types.SimpleNamespace(
            sequences=torch.tensor([[1, 2, 3]]), scores=(logits,))
        state = {'records': None}
        m._install_generate(model, state)

        class Owner:
            def batch_predict(self, images, prompts, sampling_params, priority):
                model.generate(input_ids=torch.tensor([[1, 2]]))
                return ['text']

        values = m._batch(Owner(), state, ['image'], '', None, None)

        self.assertIsInstance(values[0], ScoredOutput)
        self.assertEqual(values[0].text, 'text')
        self.assertEqual(values[0].token_ids, [3])
        self.assertEqual(len(values[0].logprobs), 1)
        self.assertLess(values[0].logprobs[0], 0)
        self.assertNotEqual(values[0].perplexity, float('inf'))
        # `_one` clears the list between decodes so one call cannot borrow the previous record.
        self.assertEqual(state['records'], [])


if __name__ == '__main__':
    unittest.main()
