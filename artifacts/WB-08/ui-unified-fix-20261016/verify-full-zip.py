"""Independent streaming ZIP CRC/SHA/manifest validation for this WB08 candidate."""
import hashlib
import json
from pathlib import Path, PurePosixPath
import sys
import zipfile


def digest_file(path):
    digest = hashlib.sha256()
    with open(path, 'rb') as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b''):
            digest.update(chunk)
    return digest.hexdigest()


def verify(path):
    with zipfile.ZipFile(path) as archive:
        items = archive.infolist()
        names = [item.filename for item in items]
        assert len(names) == len(set(names)), 'duplicate members'
        for name in names:
            parsed = PurePosixPath(name)
            assert not parsed.is_absolute() and '..' not in parsed.parts and '\\' not in name
        manifest_name = '法律文书脱敏助手-便携版/便携清单.json'
        manifest_bytes = archive.read(manifest_name)
        manifest = json.loads(manifest_bytes)
        assert manifest['schemaVersion'] == 1 and manifest['profile'] == 'full'
        root = manifest['archiveRoot'] + '/'
        assert root == '法律文书脱敏助手-便携版/'
        listed = manifest['entries']
        expected = {root + item['path']: item for item in listed}
        assert len(expected) == len(listed)
        assert set(names) == set(expected) | {manifest_name}, 'member set differs'
        assert manifest['declaredEntries'] == len(items)
        assert manifest['declaredBytes'] == sum(item.file_size for item in items)
        checked = 0
        for item in items:
            digest = hashlib.sha256()
            size = 0
            # ZipExtFile checks CRC when it reaches EOF, including large models.
            with archive.open(item) as stream:
                for chunk in iter(lambda: stream.read(1024 * 1024), b''):
                    digest.update(chunk)
                    size += len(chunk)
            assert size == item.file_size, item.filename
            if item.filename != manifest_name:
                record = expected[item.filename]
                assert size == record['bytes'] and digest.hexdigest() == record['sha256'], item.filename
            checked += 1
        return {'status': 'passed', 'profile': 'full', 'archive': str(Path(path).resolve()),
                'archiveBytes': Path(path).stat().st_size, 'archiveSha256': digest_file(path),
                'manifestSha256': hashlib.sha256(manifest_bytes).hexdigest(),
                'entries': checked, 'unpackedBytes': manifest['declaredBytes'],
                'crcAndShaAllMembers': True, 'duplicateMembers': False}


if __name__ == '__main__':
    result = verify(sys.argv[1])
    Path(sys.argv[2]).write_text(json.dumps(result, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print(json.dumps(result, ensure_ascii=True))
