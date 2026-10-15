import hashlib
import io
import json
import pathlib
import stat
import sys
import zipfile

sys.stdout.reconfigure(encoding='utf-8')
base = pathlib.Path(__file__).resolve().parent
archives = [
    (pathlib.Path('C:/Users/29628/Desktop/02_解析中间产物.zip'), 'parsed-source.zip', '02_解析中间产物', 'parsed'),
    (pathlib.Path('C:/Users/29628/Desktop/resolve.zip'), 'resolve.zip', 'resolve', 'resolved'),
]
result = []
for original, archive_name, expected_prefix, extracted_name in archives:
    destination = base / archive_name
    extracted = base / extracted_name
    assert not destination.exists() and not extracted.exists()
    source_bytes = original.read_bytes()
    entries, total, seen = [], 0, set()
    with zipfile.ZipFile(io.BytesIO(source_bytes)) as archive:
        assert len(archive.infolist()) <= 2000
        for entry in archive.infolist():
            assert entry.orig_filename == entry.filename
            name = entry.filename if entry.flag_bits & 0x800 else entry.filename.encode('cp437').decode('cp936')
            normalized = name.replace('\\', '/')
            parts = normalized.rstrip('/').split('/')
            assert parts[0] == expected_prefix and len(parts) > 1
            assert not normalized.startswith('/') and ':' not in normalized
            assert all(part not in ('', '.', '..') for part in parts)
            assert normalized.casefold() not in seen
            seen.add(normalized.casefold())
            mode = entry.external_attr >> 16
            assert not stat.S_ISLNK(mode)
            assert stat.S_IFMT(mode) in (0, stat.S_IFREG, stat.S_IFDIR)
            assert not entry.flag_bits & 1 and entry.file_size <= 64 * 1024 * 1024
            total += entry.file_size
            assert total <= 256 * 1024 * 1024
            payload = b'' if entry.is_dir() else archive.read(entry)
            assert len(payload) == entry.file_size
            relative = pathlib.Path(*parts[1:])
            target = (extracted / relative).resolve()
            assert target.is_relative_to(extracted.resolve())
            entries.append((entry, name, relative, payload))
    destination.write_bytes(source_bytes)
    assert destination.read_bytes() == source_bytes
    extracted.mkdir()
    members = []
    for entry, name, relative, payload in entries:
        target = extracted / relative
        if entry.is_dir():
            target.mkdir(parents=True, exist_ok=True)
        else:
            target.parent.mkdir(parents=True, exist_ok=True)
            assert not target.exists()
            target.write_bytes(payload)
        members.append({'originalMember': name, 'path': f'{extracted_name}/{relative.as_posix()}',
                        'directory': entry.is_dir(), 'bytes': len(payload),
                        'sha256': None if entry.is_dir() else hashlib.sha256(payload).hexdigest(),
                        'crc32': f'{entry.CRC:08x}'})
    result.append({'sourcePath': str(original), 'path': archive_name, 'bytes': len(source_bytes),
                   'sha256': hashlib.sha256(source_bytes).hexdigest(), 'memberCount': len(entries),
                   'uncompressedBytes': total, 'sourceAndCopyByteEqual': True,
                   'crcAllRead': True, 'members': members})
(base / 'archive-manifest.json').write_text(json.dumps({'schemaVersion': 1,
    'scope': 'safe-path-type-limit-crc-checked-original-zips-and-byte-faithful-members',
    'assets': result}, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
print(json.dumps([{'path': item['path'], 'bytes': item['bytes'], 'sha256': item['sha256'],
                   'members': item['memberCount']} for item in result], ensure_ascii=False))
