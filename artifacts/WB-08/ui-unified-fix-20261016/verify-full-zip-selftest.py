import hashlib
import importlib.util
import json
from pathlib import Path
import tempfile
import zipfile

base = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location('checker', base / 'verify-full-zip.py')
checker = importlib.util.module_from_spec(spec)
spec.loader.exec_module(checker)
root = '法律文书脱敏助手-便携版/'
payload = b'owned synthetic payload'
checks = []
with tempfile.TemporaryDirectory(prefix='zip-checker-', dir=base) as temporary:
    for kind in ['valid', 'wrong-sha', 'extra', 'traversal']:
        manifest = {'schemaVersion': 1, 'profile': 'full', 'archiveRoot': root[:-1],
                    'declaredEntries': 2, 'declaredBytes': 0,
                    'entries': [{'path': 'sample.txt', 'role': 'app', 'bytes': len(payload),
                                 'sha256': hashlib.sha256(payload).hexdigest()}]}
        if kind == 'wrong-sha':
            manifest['entries'][0]['sha256'] = '0' * 64
        for _ in range(20):
            content = json.dumps(manifest, ensure_ascii=False).encode('utf-8')
            size = len(content) + len(payload)
            if manifest['declaredBytes'] == size:
                break
            manifest['declaredBytes'] = size
        archive = Path(temporary) / (kind + '.zip')
        with zipfile.ZipFile(archive, 'w') as output:
            output.writestr(root + '便携清单.json', content)
            output.writestr(root + 'sample.txt', payload)
            if kind == 'extra':
                output.writestr(root + 'unexpected.txt', b'no')
            if kind == 'traversal':
                output.writestr(root + '../escape.txt', b'no')
        try:
            result = checker.verify(archive)
        except AssertionError:
            assert kind != 'valid'
        else:
            assert kind == 'valid' and result['entries'] == 2
        checks.append(kind)
print(json.dumps({'status': 'passed', 'checks': checks}))
