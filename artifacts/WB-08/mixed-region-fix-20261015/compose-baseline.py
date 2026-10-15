"""Reconstruct selected exact T bytes; never extract to or rewrite an old bundle."""
import hashlib
import json
import pathlib
import zipfile

HERE = pathlib.Path(__file__).resolve().parent
ROOT = HERE.parents[2]
DEST = HERE / 'baseline'
ZIP = ROOT / 'releases/portable/wb07-fix-85314f90-19d4-473c-a70c-a9b5b8e6c0d8/legal-redactor-portable-full-0.1.0.zip'
ZIP_HASH = '70604f73e9869b69c779de99c9910d1caf70c1a1a669fdca74c37e8d132661b9'
PATCHES = [
    ('inherited-quiet-20261013', 'e51b9c7b851629e024192df327c85ce16019ff7a',
     '99b1b9a865b9ac2ebf4ae3f72f8b6667c6edf18fe7859f3eec38cbf7e058c7ad'),
    ('parsed-source-fix-20261014', '8928b9db54222c7786527ba0407b16af180a3782',
     'ef949f8daeed87a84c908c864a923f3fa51d9f6c02e112e4bd77bc86cf97a795'),
]


def digest(raw):
    return hashlib.sha256(raw).hexdigest()


def checked(raw, pin):
    assert len(raw) == pin['bytes'] and digest(raw) == pin['sha256'], 'BYTE_IDENTITY'
    return raw


def write_owned(path, raw):
    assert path.is_relative_to(HERE)
    assert all(not parent.is_symlink() and not parent.is_junction()
               for parent in (path, *path.parents) if parent.exists())
    path.parent.mkdir(parents=True, exist_ok=True)
    if path.exists():
        assert path.read_bytes() == raw, 'EXISTING_ASSET_DIFFERS'
    else:
        with path.open('xb') as stream:
            stream.write(raw)


def main():
    with ZIP.open('rb') as stream:
        assert hashlib.file_digest(stream, 'sha256').hexdigest() == ZIP_HASH, 'FULL_ZIP_IDENTITY'
    # A prior repair is accepted only as its immutable contract and payload pair.
    patches = []
    for folder, commit, manifest_hash in PATCHES:
        bundle = ROOT / 'artifacts/WB-08' / folder / 'repair-bundle'
        contract = json.loads((bundle / 'repair-contract.json').read_bytes())
        assert contract['productSourceCommit'] == commit
        assert contract['baseZipSha256'] == ZIP_HASH
        payload = {row['path']: checked((bundle / 'payload' / row['path']).read_bytes(), row['next'])
                   for row in contract['entries']}
        assert digest(payload['便携清单.json']) == manifest_hash
        patches.append((folder, contract, payload))
    latest = json.loads(patches[-1][2]['便携清单.json'])
    archive_root = latest['archiveRoot']
    with zipfile.ZipFile(ZIP) as archive:
        full_raw = archive.read(archive_root + '/便携清单.json')
        state = json.loads(full_raw)
        overlays = {}
        provenance = {}
        manifest_raw = full_raw
        for folder, contract, payload in patches:
            old_rows = {row['path']: row for row in state['entries']}
            for entry in contract['entries']:
                name = entry['path']
                previous = manifest_raw if name == '便携清单.json' else overlays.get(name)
                if previous is None and entry['old'] is not None:
                    previous = archive.read(archive_root + '/' + name)
                if entry['old'] is None:
                    assert name not in old_rows, 'PRIOR_PATCH_EXPECTED_ABSENCE'
                else:
                    checked(previous, entry['old'])
                overlays[name] = payload[name]
                provenance[name] = folder
            manifest_raw = payload['便携清单.json']
            next_state = json.loads(manifest_raw)
            changed = {entry['path'] for entry in contract['entries']}
            next_rows = {row['path']: row for row in next_state['entries']}
            for name, row in old_rows.items():
                if name not in changed:
                    assert next_rows[name] == row, 'PRIOR_PATCH_UNDECLARED_DRIFT'
            for entry in contract['entries']:
                if entry['path'] != '便携清单.json':
                    checked(payload[entry['path']], next_rows[entry['path']])
            assert set(next_rows) - set(old_rows) <= changed
            state = next_state
        assert digest(manifest_raw) == PATCHES[-1][2]
        fixed = {
            'references/runtime/python-3.12.10-embed-amd64.files.json',
            'references/markitdown/runtime-lock.json',
            'references/mineru/runtime-lock.json', 'references/mineru/advisory-policy.json',
            'references/mineru/vulnerability-review.json', 'references/mineru/ocr-policy.json',
            'tools/mineru/integrity.py', 'tools/mineru/model_policy.py',
            'out/native/SidecarHost.exe', 'out/native/MineruHost.exe',
        }
        pins = [row for row in state['entries'] if row['path'] in fixed
                or row['path'].startswith('out/main/')
                or row['path'].startswith('python-core/desensitizer_core/') and row['path'].endswith('.py')]
        assert len([row for row in pins if row['path'].startswith('out/main/')]) == 4
        assert fixed <= {row['path'] for row in pins}
        results = []
        for pin in pins:
            name = pin['path']
            assert not name.startswith('/') and '..' not in pathlib.PurePosixPath(name).parts
            raw = overlays[name] if name in overlays else archive.read(archive_root + '/' + name)
            checked(raw, pin)
            write_owned(DEST / name, raw)
            results.append({**pin, 'origin': provenance.get(name, 'original-full-zip')})
        write_owned(DEST / '便携清单.json', manifest_raw)
    report = {'schemaVersion': 1, 'purpose': 'WB08MixedRegionBaseline',
              'baseZipSha256': ZIP_HASH, 'patchCommits': [row[1] for row in PATCHES],
              'manifestSha256': digest(manifest_raw), 'selectedEntries': results,
              'actualTargetRun': False, 'functionalAcceptance': False,
              'distributionAllowed': False, 'productionReady': False}
    write_owned(HERE / 'baseline-composition.json', (json.dumps(report, ensure_ascii=False, indent=2) + '\n').encode())
    print(json.dumps({'selectedEntries': len(results), 'manifestSha256': digest(manifest_raw),
                      'fullZipMatched': True, 'bothPriorPatchesMatched': True}))


if __name__ == '__main__':
    main()
