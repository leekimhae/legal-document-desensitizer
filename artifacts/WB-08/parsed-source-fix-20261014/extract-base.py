import hashlib, json, pathlib, zipfile

HERE = pathlib.Path(__file__).resolve().parent
ROOT = HERE.parents[2]
ZIP = ROOT / 'releases/portable/wb07-fix-85314f90-19d4-473c-a70c-a9b5b8e6c0d8/legal-redactor-portable-full-0.1.0.zip'
MANIFEST = ROOT / 'artifacts/WB-08/inherited-quiet-20261013/repair-bundle/payload/便携清单.json'
raw_manifest = MANIFEST.read_bytes()
assert len(raw_manifest) == 7230776
assert hashlib.sha256(raw_manifest).hexdigest() == '99b1b9a865b9ac2ebf4ae3f72f8b6667c6edf18fe7859f3eec38cbf7e058c7ad'
m = json.loads(raw_manifest)
pins = [e for e in m['entries'] if e['path'].startswith('out/main/')]
assert len(pins) == 4
results = []
with zipfile.ZipFile(ZIP) as archive:
    for pin in pins:
        raw = archive.read(m['archiveRoot'] + '/' + pin['path'])
        assert len(raw) == pin['bytes']
        assert hashlib.sha256(raw).hexdigest() == pin['sha256']
        target = HERE / 'baseline' / pin['path']
        assert target.is_relative_to(HERE)
        target.parent.mkdir(parents=True, exist_ok=True)
        if target.exists():
            assert target.read_bytes() == raw
        else:
            target.write_bytes(raw)
        results.append(pin)
print(json.dumps({'oldManifestMatched': True, 'originalZipMainMembersMatched': results}, ensure_ascii=False))
