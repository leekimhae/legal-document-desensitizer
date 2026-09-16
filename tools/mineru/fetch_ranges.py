"""Explicit maintenance transport for a large official artifact, with final SHA-256."""
import argparse
from concurrent.futures import ThreadPoolExecutor
import hashlib
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import urllib.parse
import uuid

sys.path.insert(0, str(Path(__file__).resolve().parent))
from integrity import checked_directory, safe_relative


def workspace_target(root, destination):
    # Reject traversal before canonicalizing, and inspect links before following them.
    if '..' in Path(destination).parts:
        raise ValueError('Traversal in download target')
    destination = Path(os.path.abspath(destination))
    if root not in destination.parents or os.path.lexists(destination):
        raise ValueError('Expected new workspace artifact destination')
    safe_relative(destination.relative_to(root).as_posix())
    checked_directory(destination.parent, create=True)
    return destination


def validate_range(headers, start, end, total, length):
    ranges = re.findall(r'^content-range:\s*bytes (\d+)-(\d+)/(\d+)\s*$', headers, re.I | re.M)
    # curl appends a response header block for each retry. All returned ranges
    # must name the same requested bytes; the final complete file is also hashed.
    if not ranges or any(r != (str(start), str(end), str(total)) for r in ranges) or length != end - start + 1:
        raise ValueError('Range response identity/length mismatch')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--url', required=True)
    parser.add_argument('--bytes', type=int, required=True)
    parser.add_argument('--sha256', required=True)
    parser.add_argument('--destination', type=Path, required=True)
    parser.add_argument('--workers', type=int, default=12)
    args = parser.parse_args()
    if (urllib.parse.urlsplit(args.url).scheme != 'https' or
            urllib.parse.urlsplit(args.url).hostname not in {'huggingface.co', 'download.pytorch.org', 'download-r2.pytorch.org'}
            or re.fullmatch('[0-9a-f]{64}', args.sha256) is None or not 0 < args.bytes < 8 * 1024**3
            or not 1 <= args.workers <= 16):
        raise ValueError('Unsupported official transport request')
    root = Path(__file__).resolve().parents[2]
    destination = workspace_target(root, args.destination)
    cache = root / '.runtime/mineru-maintenance' / args.sha256
    cache.mkdir(parents=True, exist_ok=True)
    chunk_size = 8 * 1024**2
    parts = [(i, start, min(start + chunk_size, args.bytes) - 1)
             for i, start in enumerate(range(0, args.bytes, chunk_size))]
    def fetch(part):
        i, start, end = part
        data, headers = cache / f'{i:04}.bin', cache / f'{i:04}.headers'
        if data.exists() and headers.exists():
            try:
                validate_range(headers.read_text('utf-8'), start, end, args.bytes, data.stat().st_size)
                return data
            except ValueError:
                pass
        result = subprocess.run(['curl.exe', '--silent', '--show-error', '--fail', '--location',
            '--connect-timeout', '20', '--max-time', '180', '--retry', '2',
            '--max-filesize', str(end - start + 1), '--range', f'{start}-{end}',
            '--dump-header', str(headers), '--output', str(data), args.url],
            stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=600, creationflags=0x08000000)
        if result.returncode:
            raise ValueError(f'Range {i} transport failed: {result.stderr.decode(errors="replace")}')
        validate_range(headers.read_text('utf-8'), start, end, args.bytes, data.stat().st_size)
        print(f'Verified range {i + 1}/{len(parts)}', flush=True)
        return data
    with ThreadPoolExecutor(max_workers=args.workers) as pool:
        downloaded = list(pool.map(fetch, parts))
    destination.parent.mkdir(parents=True, exist_ok=True)
    partial = destination.with_name(destination.name + '.partial-' + uuid.uuid4().hex)
    with partial.open('wb') as target:
        for data in downloaded:
            with data.open('rb') as source:
                shutil.copyfileobj(source, target, 1024**2)
    with partial.open('rb') as source:
        sha = hashlib.file_digest(source, 'sha256').hexdigest()
    if partial.stat().st_size != args.bytes or sha != args.sha256:
        raise ValueError('Complete official artifact SHA-256 mismatch')
    partial.rename(destination)
    print(f'Complete SHA-256 verified: {sha}', flush=True)


if __name__ == '__main__':
    main()
