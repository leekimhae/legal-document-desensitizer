"""Restrictions for the fixed T04.1 maintenance probe, not a production adapter."""


def require_os_denial(denied):
    if denied is not True:
        raise ValueError('An OS network-denied environment is required before model loading')


def review_advisories(findings, policy):
    if policy.get('scope') != 'restricted-maintenance-only' or policy.get('productionReady') is not False:
        raise ValueError('Production use is not approved by this review')
    known = {(p['name'], p['version']): set(p['advisoryIds']) for p in policy['packages']}
    for finding in findings:
        ids = {v['id'] for v in finding['vulnerabilities']}
        if ids and ids != known.get((finding['name'], finding['version'])):
            raise ValueError('New, changed or unreviewed advisory requires review')
    return 'restricted-maintenance-only'


def validate_configuration(config, tokenizer):
    forbidden = {'auto_map', 'trust_remote_code', '_attn_implementation_internal',
                 '_attn_implementation', 'attn_implementation', 'weight_map', 'custom_pipelines'}
    def visit(value):
        if isinstance(value, dict):
            if forbidden & set(value):
                raise ValueError('Remote, dynamic or sharded model configuration rejected')
            if 'chat_template' in value and not isinstance(value['chat_template'], (str, type(None))):
                raise ValueError('Named chat template paths are not allowed')
            for child in value.values():
                visit(child)
        elif isinstance(value, list):
            for child in value:
                visit(child)
    visit(config)
    visit(tokenizer)
    if config.get('model_type') != 'qwen2_vl' or config.get('architectures') != ['Qwen2VLForConditionalGeneration']:
        raise ValueError('Unexpected model architecture')
    if tokenizer.get('processor_class') != 'Qwen2VLProcessor' or tokenizer.get('tokenizer_class') != 'Qwen2Tokenizer':
        raise ValueError('Unexpected processor or tokenizer')
