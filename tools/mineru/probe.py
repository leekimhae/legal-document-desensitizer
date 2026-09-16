"""Maintenance acceptance: verify the real offline CPU model, never accept case input."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import socket
import sys
import time

sys.dont_write_bytecode = True
ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(Path(__file__).resolve().parent))
from integrity import load_lock, verify_tree
from model_policy import validate_configuration, review_advisories, require_os_denial


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--output', type=Path, required=True)
    parser.add_argument('--require-os-network-denied', action='store_true')
    args = parser.parse_args()
    started = time.monotonic()
    runtime = ROOT / '.runtime/mineru-3.4.5-cpu'
    if (Path(sys.executable) != runtime / 'python/python.exe' or sys.version_info[:3] != (3, 12, 10)
            or not sys.flags.isolated or sys.platform != 'win32'):
        raise ValueError('Probe requires the independently installed embedded Python')
    lock_path = ROOT / 'references/mineru/runtime-lock.json'
    lock = load_lock(lock_path)
    policy_path = ROOT / 'references/mineru/advisory-policy.json'
    snapshot_path = ROOT / 'references/mineru/vulnerability-review.json'
    if (lock['policy']['productionReady'] is not False
            or hashlib.sha256(policy_path.read_bytes()).hexdigest() != lock['policy']['advisoryReviewSha256']
            or hashlib.sha256(snapshot_path.read_bytes()).hexdigest() != lock['policy']['advisorySnapshotSha256']):
        raise ValueError('Restricted maintenance advisory binding mismatch')
    audit_snapshot = json.loads(snapshot_path.read_text('utf-8'))
    review_advisories(audit_snapshot['packages'], json.loads(policy_path.read_text('utf-8')))
    if {p['name']: p['version'] for p in audit_snapshot['packages']} != {p['name']: p['version'] for p in lock['packages']}:
        raise ValueError('Audit and locked package versions differ')
    if any(p['name'] == 'kernels' for p in lock['packages']):
        raise ValueError('Remote kernels are not part of this recipe')
    verified = verify_tree(runtime, lock['files'])
    models = runtime / 'models'
    validate_configuration(json.loads((models / 'config.json').read_text('utf-8')),
                           json.loads((models / 'tokenizer_config.json').read_text('utf-8')))
    # A real socket check is separate from the later Python audit hook. WSAEACCES
    # proves the runner/OS denies this process; timeouts alone do not prove offline.
    denied = False
    with socket.socket() as connection:
        connection.settimeout(3)
        try:
            connection.connect(('1.1.1.1', 443))
        except OSError as error:
            denied = getattr(error, 'winerror', None) == 10013 or error.errno in (13, 10013)
    require_os_denial(denied)
    network_attempts = []
    def audit(event, values):
        if event in {'socket.connect', 'socket.getaddrinfo', 'urllib.Request'}:
            network_attempts.append(event)
            raise PermissionError('Offline model probe rejects network use')
        if event in {'subprocess.Popen', 'os.system'}:
            raise PermissionError('Model probe rejects process launch')
    sys.addaudithook(audit)
    os.environ.update(MINERU_MODEL_SOURCE='local', MINERU_DEVICE_MODE='cpu',
        HF_HUB_OFFLINE='1', TRANSFORMERS_OFFLINE='1', HF_HUB_DISABLE_TELEMETRY='1',
        DO_NOT_TRACK='1', TOKENIZERS_PARALLELISM='false', CUDA_VISIBLE_DEVICES='',
        HF_HOME=str(runtime / 'disabled-cache'), MODELSCOPE_CACHE=str(runtime / 'disabled-cache'),
        PYTHONDONTWRITEBYTECODE='1')
    sys.path.insert(0, str(runtime / 'packages'))
    print('Verified tree; loading fixed CPU libraries', flush=True)
    import torch
    import transformers
    from importlib.metadata import version
    from transformers import AutoProcessor, Qwen2VLForConditionalGeneration
    from safetensors import safe_open
    from mineru.backend.vlm.vlm_analyze import ModelSingleton
    if torch.__version__ != '2.10.0+cpu' or transformers.__version__ != '4.57.6' or version('mineru') != '3.4.5':
        raise ValueError('Loaded package version mismatch')
    if torch.version.cuda is not None or (torch.tensor([2, 3]) * 4).tolist() != [8, 12]:
        raise ValueError('CPU tensor probe failed')
    with safe_open(str(models / 'model.safetensors'), framework='pt', device='cpu') as weights:
        tensors = len(weights.keys())
    print('Loading pinned local safetensors and processor', flush=True)
    processor = AutoProcessor.from_pretrained(str(models), local_files_only=True, trust_remote_code=False, use_fast=True)
    model = Qwen2VLForConditionalGeneration.from_pretrained(str(models), local_files_only=True,
        trust_remote_code=False, use_safetensors=True, dtype=torch.float32, device_map={'': 'cpu'}, attn_implementation='eager')
    parameters = sum(p.numel() for p in model.parameters())
    if next(model.parameters()).device.type != 'cpu' or network_attempts or tensors < 100:
        raise ValueError('Local model load verification failed')
    sources = ['tools/mineru/probe.py', 'tools/mineru/integrity.py', 'tools/mineru/prepare.py', 'tools/mineru/model_policy.py']
    report = {'task': 'T04.1', 'status': 'passed', 'device': 'cpu', 'cudaBuild': torch.version.cuda,
        'osNetworkDenied': denied, 'networkAttempts': len(network_attempts), 'localModelLoaded': True,
        'parameters': parameters, 'tensors': tensors, 'processorClass': type(processor).__name__,
        'mineruBackendImported': ModelSingleton.__name__, 'verified': verified,
        'durationSeconds': round(time.monotonic() - started, 3),
        'lockSha256': hashlib.sha256(lock_path.read_bytes()).hexdigest(),
        'sourceHashes': {name: hashlib.sha256((ROOT / name).read_bytes()).hexdigest() for name in sources},
        'boundary': 'Maintenance model load only; no OCR quality, production sandbox or queue integration claim'}
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(report, indent=2) + '\n', 'utf-8')
    print(json.dumps(report), flush=True)


if __name__ == '__main__':
    main()
