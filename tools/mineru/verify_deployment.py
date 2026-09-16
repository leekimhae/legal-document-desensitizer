"""Extract the real offline release and install into a fresh Chinese-path directory."""
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import time
import uuid
import zipfile

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(Path(__file__).resolve().parent))
from integrity import load_lock, verify_tree, PathIndex


def main():
    started = time.monotonic()
    record = json.loads((ROOT / 'references/mineru/offline-bundle.json').read_text('utf-8'))
    package = ROOT / record['file']
    with package.open('rb') as stream:
        if hashlib.file_digest(stream, 'sha256').hexdigest() != record['sha256']:
            raise ValueError('Offline package changed')
    destination = ROOT / ('.t04.1-offline-' + uuid.uuid4().hex) / '离线部署'
    destination.mkdir(parents=True)
    with zipfile.ZipFile(package) as archive:
        expected = {e['path']: e for e in record['entries']}
        index = PathIndex()
        for name in archive.namelist():
            index.add(name)
        if set(archive.namelist()) != set(expected):
            raise ValueError('Offline package inventory mismatch')
        for name, entry in expected.items():
            target = destination / name
            target.parent.mkdir(parents=True, exist_ok=True)
            sha, count = hashlib.sha256(), 0
            with archive.open(name) as source, target.open('xb') as output:
                while chunk := source.read(1024**2):
                    count += len(chunk)
                    sha.update(chunk)
                    output.write(chunk)
            if count != entry['bytes'] or sha.hexdigest() != entry['sha256']:
                raise ValueError('Extracted offline member mismatch')
    print('Actual ZIP extracted and member hashes verified', flush=True)
    result = subprocess.run(['powershell.exe', '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File',
                              str(destination / 'Install.ps1')], capture_output=True,
                              timeout=600, creationflags=0x08000000)
    logs = ROOT / 'artifacts/T04.1'
    logs.mkdir(parents=True, exist_ok=True)
    (logs / 'offline-install.log').write_bytes(result.stdout + result.stderr)
    if result.returncode:
        raise ValueError('Real offline bootstrap/installation failed; see offline-install.log')
    lock = load_lock(ROOT / 'references/mineru/runtime-lock.json')
    installed = verify_tree(destination / '.runtime/mineru-3.4.5-cpu', lock['files'])
    probe = subprocess.run([str(destination / '.runtime/mineru-3.4.5-cpu/python/python.exe'),
        str(destination / 'tools/mineru/probe.py'), '--require-os-network-denied',
        '--output', str(logs / 'offline-runtime-probe.json')], capture_output=True, timeout=600, creationflags=0x08000000)
    (logs / 'offline-probe.log').write_bytes(probe.stdout + probe.stderr)
    if probe.returncode:
        raise ValueError('Relocated offline model probe failed; see offline-probe.log')
    report = {'task': 'T04.1', 'status': 'passed', 'bundleSha256': record['sha256'],
        'lockSha256': record['lockSha256'], 'installed': installed, 'bootstrapExitCode': result.returncode,
        'freshDirectory': destination.relative_to(ROOT).as_posix(), 'chinesePath': True, 'relocatedModelProbePassed': True,
        'durationSeconds': round(time.monotonic() - started, 3),
        'scope': 'Real portable package extraction + local-only PowerShell bootstrap + complete tree SHA-256'}
    (logs / 'offline-deployment.json').write_text(json.dumps(report, ensure_ascii=False, indent=2) + '\n', 'utf-8')
    print(json.dumps(report, ensure_ascii=True), flush=True)


if __name__ == '__main__':
    main()
