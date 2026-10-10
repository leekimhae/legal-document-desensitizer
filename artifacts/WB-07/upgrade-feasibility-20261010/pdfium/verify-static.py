"""Verify captured evidence without network or importing downloaded packages."""
from pathlib import Path
import hashlib
import json
import re
import tarfile
import zipfile

BASE = Path(__file__).resolve().parent
REPO = BASE.parents[3]
checks = []
def check(name, condition):
    checks.append({'name': name, 'passed': bool(condition)})
    assert condition, name

latest = json.loads((BASE / 'latest.json').read_bytes())
release = json.loads((BASE / 'release-5.14.0.json').read_bytes())
check('official_latest_is_5.14.0', latest['info']['version'] == release['info']['version'] == '5.14.0')
wheel_meta = next(x for x in release['urls'] if x['filename'].endswith('py3-none-win_amd64.whl'))
wheel_bytes = (BASE / wheel_meta['filename']).read_bytes()
check('wheel_sha_matches_pypi', hashlib.sha256(wheel_bytes).hexdigest() == wheel_meta['digests']['sha256'])
check('wheel_not_yanked', wheel_meta['yanked'] is False)
wheel = zipfile.ZipFile(BASE / wheel_meta['filename'])
version = json.loads(wheel.read('pypdfium2_raw/version.json'))
check('wheel_pdfium_is_156_0_8076_0', [version[x] for x in ['major','minor','build','patch']] == [156,0,8076,0])
check('wheel_pdfium_binaries_no_v8_flags', version['origin'] == 'pdfium-binaries' and version['flags'] == [])
builder = json.loads((BASE / 'builder-summary.json').read_bytes())
for source in builder['sources']:
    check('source_sha:' + source['path'], hashlib.sha256((BASE / source['path']).read_bytes()).hexdigest() == source['sha256'])
tag = json.loads((BASE / 'builder-tag-8076.json').read_bytes())
check('builder_source_pinned_to_tag_commit', tag['object']['sha'] == builder['builder_commit'] == 'f2e9a1c45bb17b85b540abf1af30146ef65416ac')
archive_path = BASE / 'pdfium-win-x64.tgz'
check('archive_sha_matches_official_asset_digest', 'sha256:' + hashlib.sha256(archive_path.read_bytes()).hexdigest() == builder['asset_api_digest'])
archive = tarfile.open(archive_path, 'r:gz')
wheel_dll = hashlib.sha256(wheel.read('pypdfium2_raw/pdfium.dll')).hexdigest()
release_dll = hashlib.sha256(archive.extractfile('bin/pdfium.dll').read()).hexdigest()
check('wheel_dll_exactly_matches_official_release_dll', wheel_dll == release_dll == builder['wheel_dll']['sha256'])
license_prefix = 'pypdfium2-5.14.0.dist-info/licenses/data/windows_x64/BUILD_LICENSES/'
licenses = [n for n in wheel.namelist() if n.startswith(license_prefix)]
check('wheel_contains_15_build_license_files', len(licenses) == 15)
for name in licenses:
    leaf = Path(name).name
    source = 'LICENSE' if leaf == 'pdfium-binaries.txt' else 'licenses/' + leaf
    check('wheel_license_matches_release:' + leaf, wheel.read(name) == archive.extractfile(source).read())
script = (BASE / 'builder-8076-08-licenses.sh').read_text(encoding='utf-8')
check('parser_truncates_libcxx_to_libc', re.search(r'third_party/([a-z0-9_-]*)', 'third_party/libc++/src').group(1) == 'libc')
check('libc_is_in_ignore_branch', 'nasm|googletest|test_fonts|libc|vinn)' in script)
check('no_compiler_rt_copy_branch', 'compiler_rt' not in script)
check('unknown_dependency_only_warns', 'WARNING: unknow library' in script)
check('no_added_libcxx_or_compiler_rt_license_names', not any('libc++' in n or 'compiler' in n for n in licenses))
comparison = json.loads((BASE / 'license-list-comparison.json').read_bytes())
check('no_build_license_added_vs_5_13_0', comparison['comparison']['new_names'] == [])
check('only_libtiff_license_removed_vs_5_13_0', comparison['comparison']['removed_names'] == ['libtiff.txt'])
check('all_retained_license_contents_unchanged', comparison['comparison']['changed_content'] == [])
mineru = json.loads((BASE / 'mineru-pypdfium-requirements.json').read_bytes())
markitdown = json.loads((BASE / 'markitdown-pypdfium-requirements.json').read_bytes())
check('pdftext_exact_pin_blocks_5_14_0', any(e['name']=='pdftext' and e['requirements']==['pypdfium2 (==5.10.1)'] for e in mineru['edges']))
check('mineru_range_allows_5_14_0', any(e['name']=='mineru' and e['requirements']==['pypdfium2<6.0.0,>=4.30.0'] for e in mineru['edges']))
check('pdfplumber_range_allows_5_14_0', any(e['name']=='pdfplumber' and e['requirements']==['pypdfium2>=5.9.0'] for e in markitdown['edges']))
check('project_requirements_still_pin_existing_versions', 'pypdfium2==5.10.1' in (REPO/'python-core/requirements-mineru.lock').read_text() and 'pypdfium2==5.13.0' in (REPO/'python-core/requirements-markitdown.lock').read_text())
builder['contains_explicit_libcxx_token'] = builder.pop('ignored_libcxx', False)
builder['contains_explicit_compiler_rt_token'] = builder.pop('ignored_compiler_rt', False)
(BASE / 'builder-summary.json').write_text(json.dumps(builder, indent=2), encoding='utf-8')
out = {'scope': 'static candidate evidence only; no runtime/product acceptance', 'status':'passed',
       'checks':checks, 'passed':len(checks), 'failed':0,
       'candidate_status':'upgrade-candidate-license-completeness-unverified',
       'license_problem_solved':False, 'installation_performed':False, 'distribution_allowed':False,
       'productionReady':False, 'network':False}
(BASE / 'static-verification.json').write_text(json.dumps(out, indent=2), encoding='utf-8')
print(json.dumps({k:v for k,v in out.items() if k!='checks'}, indent=2))
