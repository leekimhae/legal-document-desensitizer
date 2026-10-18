"""Tests for the scored-decoding patch over the pinned Transformers backend."""
import ast
import importlib
import sys
import types
import unittest
import weakref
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

    def test_capture_releases_each_logits_tensor_before_processing_the_next_token(self):
        from unittest.mock import patch
        m = self.module()
        torch, *_ = _runtime()
        from transformers.generation.utils import GenerateDecoderOnlyOutput
        sequences = torch.tensor([[1, 2, 3, 4]])
        output = GenerateDecoderOnlyOutput(sequences=sequences,
                                          scores=(torch.zeros(1, 5), torch.ones(1, 5)))
        references = [weakref.ref(value) for value in output.scores]
        original = torch.log_softmax
        prior_alive = []

        def measure(value, **kwargs):
            prior_alive.append(references[0]() is not None)
            return original(value, **kwargs)

        with patch.object(torch, 'log_softmax', new=measure):
            record = m._capture(output, {'input_ids': torch.tensor([[1, 2]])})

        self.assertEqual(record['tokenIds'], [3, 4])
        self.assertEqual(prior_alive, [True, False])
        self.assertTrue(all(reference() is None for reference in references))
        self.assertIsNone(output.scores)
        self.assertIsNone(output.get('scores'))
        self.assertIs(output.sequences, sequences)

    def test_idle_generate_preserves_the_original_return_value_and_options(self):
        m = self.module()
        marker, seen = types.SimpleNamespace(sequences=object(), scores=None), []

        def generate(*args, **kwargs):
            seen.append((args, kwargs))
            return marker

        model = types.SimpleNamespace(generate=generate)
        m._install_generate(model, {'records': None})
        self.assertIs(model.generate('image', max_new_tokens=17), marker)
        self.assertEqual(seen, [(('image',), {'max_new_tokens': 17})])

    def test_one_restores_capture_state_after_success_failure_and_nested_decode(self):
        m = self.module()
        for previous in (None, [{'tokenIds': [9], 'logprobs': [-0.7]}]):
            for fail in (False, True):
                with self.subTest(previous=previous, fail=fail):
                    state = {'records': previous}

                    class Backend:
                        def batch_predict(self, *args):
                            state['records'].append({'tokenIds': [3], 'logprobs': [-0.2]})
                            if fail:
                                raise RuntimeError('decode failed')
                            return ['same text']

                    if fail:
                        with self.assertRaisesRegex(RuntimeError, 'decode failed'):
                            m._one(Backend(), state, 'image', 'prompt', None, 2)
                    else:
                        text, record = m._one(Backend(), state, 'image', 'prompt', None, 2)
                        self.assertEqual((text, record['tokenIds']), ('same text', [3]))
                    self.assertIs(state['records'], previous)

    def test_layout_scoring_context_preserves_pinned_pipeline_and_content_scores(self):
        m = self.module()
        self.assertTrue(callable(getattr(m, 'without_layout_confidence', None)),
                        'unused layout scores need a scoped opt-out')
        torch, *_ = _runtime()
        from mineru_vl_utils.mineru_client import MinerUClient
        from mineru_vl_utils.structs import ContentBlock
        image, crop, layout_params, content_params = object(), object(), object(), object()
        calls = []

        def generate(**kwargs):
            calls.append(dict(kwargs))
            sequences = torch.tensor([[1, 2, 3]])
            if kwargs.get('return_dict_in_generate'):
                return types.SimpleNamespace(sequences=sequences, scores=(torch.arange(5.).reshape(1, 5),))
            return sequences

        backend = self.backend(generate=generate)

        def batch_predict(images, prompts, params, priority=None):
            for item, prompt, sampling in zip(images, prompts, params):
                backend.model.generate(input_ids=torch.tensor([[1, 2]]), image=item,
                                       prompt=prompt, sampling_params=sampling, priority=priority)
            return ['same recognized text'] * len(images)

        backend.batch_predict = batch_predict
        client = MinerUClient.__new__(MinerUClient)
        client.client = backend
        client.prompts = {'[layout]': 'layout prompt', '[default]': 'default prompt'}
        client.sampling_params = {'[layout]': layout_params}
        client.helper = types.SimpleNamespace(prepare_for_layout=lambda value: value,
            parse_layout_output=lambda text: [ContentBlock(type='text', bbox=[.1, .2, .3, .4])],
            prepare_for_extract=lambda *args: ([crop], ['content prompt'], [content_params], [0]),
            post_process=lambda blocks: blocks)
        self.assertIsNone(m.enable(client))
        baseline = client.two_step_extract(image)
        original = client.layout_detect
        baseline_calls = calls[:]
        calls.clear()

        with m.without_layout_confidence(client):
            decorated = client.layout_detect
            with m.without_layout_confidence(client):
                self.assertIs(client.layout_detect, decorated)
                optimized = client.two_step_extract(image)
            self.assertIs(client.layout_detect, decorated)
        self.assertNotIn('layout_detect', vars(client))
        self.assertEqual(client.layout_detect, original)
        self.assertIsNotNone(baseline.layout_scored)
        self.assertIsNone(optimized.layout_scored)
        self.assertEqual(optimized[0]['content'], baseline[0]['content'])
        self.assertEqual(optimized[0]['bbox'], baseline[0]['bbox'])
        self.assertEqual(optimized[0]['scored'], baseline[0]['scored'])
        self.assertTrue(client.scored)
        self.assertNotIn('output_scores', calls[0])
        self.assertNotIn('return_dict_in_generate', calls[0])
        self.assertEqual(calls[1].keys(), baseline_calls[1].keys())
        for current, prior in zip(calls, baseline_calls):
            for key in ('image', 'prompt', 'sampling_params', 'priority'):
                self.assertEqual(current[key], prior[key])
        self.assertEqual(backend._mineru_scored_state['records'], None)

    def test_layout_context_restores_an_existing_instance_override_after_exception(self):
        m = self.module()
        self.assertTrue(callable(getattr(m, 'without_layout_confidence', None)),
                        'unused layout scores need a scoped opt-out')
        calls = []

        def original(image, priority=None, scored=None):
            calls.append((image, priority, scored))
            raise RuntimeError('layout failed')

        client = types.SimpleNamespace(layout_detect=original)
        with self.assertRaisesRegex(RuntimeError, 'layout failed'):
            with m.without_layout_confidence(client):
                client.layout_detect('page', priority=4, scored=True)
        self.assertIs(client.layout_detect, original)
        self.assertEqual(calls, [('page', 4, False)])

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
        state = {'records': []}
        m._install_generate(model, state)

        self.assertIs(model.generate(input_ids=None, output_scores=True), marker)
        self.assertIs(model.generate(input_ids=None, return_dict_in_generate=True), marker)
        self.assertEqual(state['records'], [])
        self.assertNotIn('return_dict_in_generate', seen[0])

    def test_the_wrapper_still_returns_sequences_when_capture_fails(self):
        """An unscorable decode keeps its text: the caller only needs `sequences`."""
        m = self.module()
        torch, _ScoredOutput, _Unsupported, _VlmClient, _TransformersVlmClient = _runtime()
        sequences = torch.tensor([[1, 2, 3]])

        def generate(**kwargs):
            return types.SimpleNamespace(sequences=sequences, scores=None)

        model = types.SimpleNamespace(generate=generate)
        state = {'records': []}
        m._install_generate(model, state)

        self.assertIs(model.generate(input_ids=torch.tensor([[1, 2]])), sequences)
        self.assertEqual(state['records'], [])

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
        # Capture ends between decodes so ordinary calls cannot borrow the previous record.
        self.assertIsNone(state['records'])


if __name__ == '__main__':
    unittest.main()
