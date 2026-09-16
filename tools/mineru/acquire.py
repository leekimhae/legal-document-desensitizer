"""Explicit maintenance-only official model/Python acquisition; never run by the app."""
import argparse
import hashlib
import json
from pathlib import Path
import urllib.request
import uuid

ROOT = Path(__file__).resolve().parents[2]
REPOSITORY = 'opendatalab/MinerU2.5-Pro-2605-1.2B'
REVISION = 'bff20d4ae2bf202df9f45284b4d43681555a97ed'
MODEL_FILES = {'.gitattributes', 'README.md', 'added_tokens.json', 'chat_template.jinja',
               'config.json', 'generation_config.json', 'merges.txt', 'model.safetensors',
               'preprocessor_config.json', 'special_tokens_map.json', 'tokenizer.json',
               'tokenizer_config.json', 'vocab.json'}


def verify_small_blob(data, record):
    identity = hashlib.sha1(b'blob ' + str(len(data)).encode() + b'\0' + data).hexdigest()
    if len(data) != record['size'] or identity != record['blobId']:
        raise ValueError('Model revision blob identity mismatch')
    return hashlib.sha256(data).hexdigest()


def digest(path):
    with path.open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def download(url, path, size, sha256=None, blob=None):
    path.parent.mkdir(parents=True, exist_ok=True)
    if path.exists():
        actual = digest(path)
        if path.stat().st_size == size and ((sha256 and actual == sha256) or
                (blob and verify_small_blob(path.read_bytes(), blob) == actual)):
            return actual
        raise ValueError('Existing artifact differs; keep it for inspection')
    partial = path.with_name(path.name + '.partial-' + uuid.uuid4().hex)
    # Each transfer owns a distinct staging name; concurrent maintenance jobs
    # must never truncate another transfer before either has verified its hash.
    with urllib.request.urlopen(url, timeout=60) as response, partial.open('wb') as target:
        count = 0
        while chunk := response.read(4 * 1024 * 1024):
            count += len(chunk)
            if count > size:
                raise ValueError('Official artifact size exceeded')
            target.write(chunk)
    if count != size:
        raise ValueError('Truncated official artifact')
    actual = digest(partial)
    if sha256 and actual != sha256:
        raise ValueError('Official SHA-256 mismatch')
    if blob:
        verify_small_blob(partial.read_bytes(), blob)
    partial.rename(path)
    return actual


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--online-maintenance', action='store_true', required=True)
    parser.parse_args()
    api = f'https://huggingface.co/api/models/{REPOSITORY}/revision/{REVISION}?blobs=true'
    with urllib.request.urlopen(api, timeout=30) as stream:
        data = json.load(stream)
    if data['sha'] != REVISION or {v['rfilename'] for v in data['siblings']} != MODEL_FILES:
        raise ValueError('Unexpected model revision or inventory')
    refs = ROOT / 'references/mineru'
    refs.mkdir(parents=True, exist_ok=True)
    records = []
    source = ROOT / '.runtime/mineru-artifacts'
    for item in sorted(data['siblings'], key=lambda v: v['size']):
        name = item['rfilename']
        url = f'https://huggingface.co/{REPOSITORY}/resolve/{REVISION}/{name}'
        print(f'Downloading model {name}: {item["size"]} bytes', flush=True)
        sha = download(url, source / 'models' / name, item['size'],
                       sha256=item.get('lfs', {}).get('sha256'), blob=None if 'lfs' in item else item)
        records.append({'path': 'models/' + name, 'kind': 'file', 'target': 'models/' + name,
                        'bytes': item['size'], 'sha256': sha, 'url': url})
    python = json.loads((ROOT / 'references/runtime/python-3.12.10-embed-amd64.json').read_text('utf-8'))
    download(python['url'], source / 'python.zip', python['bytes'], python['sha256'])
    records.append({'path': 'python.zip', 'kind': 'zip', 'target': 'python',
                    'bytes': python['bytes'], 'sha256': python['sha256'], 'url': python['url']})
    record = {'modelApi': api, 'revision': REVISION, 'artifacts': records}
    (refs / 'acquisition.json').write_text(json.dumps(record, indent=2) + '\n', 'utf-8')
    print('Model and Python artifacts verified', flush=True)


if __name__ == '__main__':
    main()
