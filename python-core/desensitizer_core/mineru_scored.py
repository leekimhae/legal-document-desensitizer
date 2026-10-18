"""Scored decoding for the pinned Transformers backend (`ScoredOutput` semantics).

`mineru_vl_utils` 1.2.1 already defines scored decoding — `ScoredOutput`,
`compute_confidence_metrics` and the `scored` switch on `two_step_extract` —
but its `transformers` backend, which is the only backend this product pins,
never implements `predict_scored`.  This module adds that method to the
already-loaded client instead of touching the SHA-256-verified runtime tree.

Two deliberate properties:

* **The recognised text cannot change.**  Decoding still goes through the
  library's own `batch_predict` / `_predict_one_batch`, so no chat template,
  batching or sampling logic is re-implemented here.  The only difference is
  that `model.generate` is wrapped to additionally ask for `output_scores`,
  and the wrapper hands the library back exactly the `sequences` tensor it
  expects.  Text, token filtering and stopping rules stay the library's own.
* **Only active scored decodes retain logits.**  `output_scores` materialises
  one vocabulary sized tensor per generated step.  After generation, each is
  converted to a single float and released in the same loop iteration.
* **An overriding stub is not native support.**  `VlmClient` declares both scored
  methods and `TransformersVlmClient` overrides them with `raise
  UnsupportedError`, so the patch decides by inspecting the resolved method
  rather than by asking whether the subclass overrides anything.

Failure never changes the recognised text: a decode that cannot be scored
still yields its text, and only the confidence block degrades.  No torch
import happens at module import time, so this module stays importable (and
unit-testable) without the fixed runtime.
"""
import sys

sys.dont_write_bytecode = True

REASONS = ('MODEL_GENERATE_UNAVAILABLE', 'SCORED_OUTPUT_UNAVAILABLE', 'SCORED_PATCH_FAILED')
MAX_GENERATED_TOKENS = 4096


def _scored_types():
    from mineru_vl_utils.vlm_client.base_client import ScoredOutput, VlmClient, compute_confidence_metrics
    return ScoredOutput, VlmClient, compute_confidence_metrics


def _empty_scored(ScoredOutput, text):
    return ScoredOutput(text=text, token_ids=[], logprobs=[], perplexity=float('inf'),
                        min_logprob=float('-inf'), logprob_std=0.0)


def _release_scores(output):
    # HF ModelOutput keeps both an attribute and an OrderedDict entry. Assigning
    # None to the attribute alone does not clear the mapping in Transformers 4.57.6.
    try:
        if isinstance(output, dict) and 'scores' in output:
            output['scores'] = None
        output.scores = None
    except (AttributeError, TypeError):
        pass


def _capture(output, kwargs):
    """Read generated token ids and their log-probabilities out of one generate call.

    The result is one record for one item; the caller appends it to the
    per-`batch_predict` record list that `_one` consumes.
    """
    scores = getattr(output, 'scores', None)
    sequences = getattr(output, 'sequences', None)
    input_ids = kwargs.get('input_ids')
    if not scores or sequences is None or input_ids is None:
        return None
    try:
        if input_ids.dim() != 2 or input_ids.shape[0] != 1 or sequences.shape[0] != 1:
            return None
    except (AttributeError, IndexError, TypeError):
        return None
    prompt = int(input_ids.shape[1])
    if sequences.shape[1] <= prompt:
        return None
    tokens = [int(value) for value in sequences[0][prompt:].tolist()]
    if not 0 < len(tokens) <= MAX_GENERATED_TOKENS or len(scores) != len(tokens):
        return None
    import torch
    work = list(scores)
    # Drop the library's own reference first; each tensor is released below as
    # soon as its single float has been read.
    _release_scores(output)
    del scores
    logprobs = []
    for index, token in enumerate(tokens):
        logits = work[index]
        work[index] = None
        if logits is None or logits.shape[0] != 1 or not 0 <= token < logits.shape[-1]:
            return None
        distribution = torch.log_softmax(logits[0].float(), dim=-1)
        logprobs.append(float(distribution[token].item()))
        del distribution, logits
    return {'tokenIds': tokens, 'logprobs': logprobs}


def _install_generate(model, state):
    """Request token log-probabilities only inside a scored decode's capture scope."""
    original = model.generate

    def generate(*args, **kwargs):
        records = state.get('records')
        if (not isinstance(records, list) or kwargs.get('output_scores')
                or kwargs.get('return_dict_in_generate')):
            return original(*args, **kwargs)
        kwargs['output_scores'] = True
        kwargs['return_dict_in_generate'] = True
        output = original(*args, **kwargs)
        try:
            record = _capture(output, kwargs)
            # `_one` installs one empty list per `batch_predict` call and reads it
            # back afterwards, so a captured decode has to append to that list.
            # Storing the mapping itself leaves `len(records) == 1` false, and the
            # library then answers with `_empty_scored` - a confident-looking zero
            # that the acceptance run reported as an unavailable confidence.
            if record is not None:
                records.append(record)
        finally:
            _release_scores(output)
        return output.sequences

    model.generate = generate
    return original


def _one(self, state, image, prompt, sampling_params, priority):
    """Decode one image through the library's own batch path."""
    previous = state.get('records')
    state['records'] = []
    try:
        texts = self.batch_predict([image], [prompt], [sampling_params], priority)
        records = state['records'] or []
        if len(texts) != 1:
            raise RuntimeError('Scored decoding returned an unexpected batch size')
        return texts[0], (records[0] if len(records) == 1 else None)
    finally:
        state['records'] = previous


def without_layout_confidence(client):
    """Temporarily omit unused whole-page scores through the pinned public API.

    The library still owns layout detection and the complete two-step pipeline.
    Content extraction retains the client's scored setting and sampling parameters.
    The fixed client is serialized; no other call shares this temporary override.
    """
    from contextlib import contextmanager

    @contextmanager
    def scoped():
        original = client.layout_detect
        if getattr(original, '_mineru_unscored_layout_client', None) is client:
            yield
            return
        owned = 'layout_detect' in vars(client)
        prior = vars(client).get('layout_detect')

        def layout_detect(image, priority=None, scored=None):
            return original(image, priority, False)

        layout_detect._mineru_unscored_layout_client = client
        client.layout_detect = layout_detect
        try:
            yield
        finally:
            if owned:
                client.layout_detect = prior
            else:
                del client.layout_detect

    return scoped()


def _batch(self, state, images, prompts='', sampling_params=None, priority=None):
    ScoredOutput, _VlmClient, compute_confidence_metrics = _scored_types()
    if not isinstance(images, (list, tuple)) or not images:
        raise TypeError('images must be a non-empty sequence')
    if isinstance(prompts, str):
        prompts = [prompts] * len(images)
    if len(prompts) != len(images):
        raise ValueError('Length of prompts and images must match.')
    if sampling_params is None or not isinstance(sampling_params, (list, tuple)):
        sampling_params = [sampling_params] * len(images)
    if len(sampling_params) != len(images):
        raise ValueError('Length of sampling_params and images must match.')
    if priority is None or not isinstance(priority, (list, tuple)):
        priority = [priority] * len(images)
    if len(priority) != len(images):
        raise ValueError('Length of priority and images must match.')
    # One decode per item keeps the returned order identical to the input order
    # even when the library groups calls by sampling parameters.
    results = []
    for image, prompt, params, item_priority in zip(images, prompts, sampling_params, priority):
        text, record = _one(self, state, image, prompt, params, item_priority)
        if not record:
            results.append(_empty_scored(ScoredOutput, text))
            continue
        perplexity, min_logprob, logprob_std = compute_confidence_metrics(record['logprobs'])
        results.append(ScoredOutput(text=text, token_ids=record['tokenIds'], logprobs=record['logprobs'],
                                    perplexity=perplexity, min_logprob=min_logprob, logprob_std=logprob_std))
    return results


def _predict(self, state, image, prompt='', sampling_params=None, priority=None):
    ScoredOutput, _VlmClient, _metrics = _scored_types()
    values = _batch(self, state, [image], [prompt], [sampling_params], [priority])
    return values[0] if len(values) == 1 else _empty_scored(ScoredOutput, '')


def _is_unsupported_stub(method):
    """True when the backend carries the scored method only as its `UnsupportedError` stub.

    `mineru_vl_utils` 1.2.1 declares `predict_scored` / `batch_predict_scored` on
    the abstract `VlmClient` and its `transformers` subclass overriding both with
    a bare `raise UnsupportedError`.  An overriding stub therefore proves nothing
    about native support, which is exactly the case this module exists for.
    """
    code = getattr(method, '__code__', None)
    return code is not None and 'UnsupportedError' in code.co_names


def _native_scored(backend, VlmClient):
    """True only when this backend really implements scored decoding itself."""
    names = ('batch_predict_scored', 'predict_scored')
    versions = [getattr(type(backend), name, None) for name in names]
    base = [getattr(VlmClient, name, None) for name in names]
    return (all(callable(item) for item in versions) and not any(_is_unsupported_stub(item) for item in versions)
            and versions != base)


def enable(client):
    """Enable scored decoding on the pinned client. Returns None, or a reason code."""
    backend = getattr(client, 'client', None)
    model = getattr(backend, 'model', None)
    processor = getattr(backend, 'processor', None)
    if backend is None or processor is None or not callable(getattr(model, 'generate', None)):
        return 'MODEL_GENERATE_UNAVAILABLE'
    try:
        _ScoredOutput, VlmClient, _metrics = _scored_types()
    except (ImportError, AttributeError):
        return 'SCORED_OUTPUT_UNAVAILABLE'
    if getattr(backend, '_mineru_scored_state', None) is not None:
        client.scored = True
        return None
    if _native_scored(backend, VlmClient):
        # A future pinned release may implement it natively; then nothing is added.
        client.scored = True
        return None
    state = {'records': None}
    original = model.generate
    try:
        _install_generate(model, state)
        backend._mineru_scored_state = state
        backend.batch_predict_scored = lambda images, prompts='', sampling_params=None, priority=None: _batch(
            backend, state, images, prompts, sampling_params, priority)
        backend.predict_scored = lambda image, prompt='', sampling_params=None, priority=None: _predict(
            backend, state, image, prompt, sampling_params, priority)
        if not callable(getattr(backend, 'batch_predict_scored', None)) or not callable(getattr(backend, 'predict_scored', None)):
            raise TypeError('scored methods were not installed')
    except (AttributeError, TypeError, RuntimeError, ValueError):
        model.generate = original
        return 'SCORED_PATCH_FAILED'
    client.scored = True
    return None


def scored_available(client):
    """Postcondition read-back: only a real, usable scored path counts as enabled."""
    backend = getattr(client, 'client', None)
    if getattr(client, 'scored', None) is not True or backend is None:
        return False
    if getattr(backend, '_mineru_scored_state', None) is not None:
        return (callable(getattr(backend, 'predict_scored', None))
                and callable(getattr(backend, 'batch_predict_scored', None)))
    try:
        _ScoredOutput, VlmClient, _metrics = _scored_types()
    except (ImportError, AttributeError):
        return False
    return _native_scored(backend, VlmClient)
