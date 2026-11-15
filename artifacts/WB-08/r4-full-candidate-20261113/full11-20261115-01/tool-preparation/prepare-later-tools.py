"""Host-only derivation of new R11 helper/probe/collector packages. No VM calls."""
from pathlib import Path
import hashlib
import json
import re
import subprocess
import zipfile

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[4]
BASE = ROOT / '.task-work/r4-full11'
LATER = ROOT / '.task-work/r4-full11-handoff'
OLD = ROOT / '.task-work/r4-full10-handoff/external-tools'
EVIDENCE = HERE.parent
sha = lambda data: hashlib.sha256(data).hexdigest()


def fresh(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open('xb') as target:
        target.write(data)


def encoded(value):
    return (json.dumps(value, ensure_ascii=False, indent=2) + '\n').encode('utf-8')


def rebind(text):
    for before, after in [
        ('full10-20261115-01', 'full11-20261115-01'),
        ('WB08虚拟机输出-R4-20261113-第10次', 'WB08虚拟机输出-R4-20261113-第11次'),
        (r'C:\Users\小李\WB08-R4第10次-20261115\法律文书脱敏助手-便携版', r'C:\PaddleCandidate-05\CaseRedactor-Paddle'),
        (r'C:\\Users\\小李\\WB08-R4第10次-20261115\\法律文书脱敏助手-便携版', r'C:\\PaddleCandidate-05\\CaseRedactor-Paddle'),
        ('R10', 'R11'), ('r10', 'r11'), ('round10', 'round11'),
    ]:
        text = text.replace(before, after)
    return text


def main():
    config = json.loads((BASE / 'run-config.json').read_text(encoding='utf-8-sig'))
    assert config['run'] == 'full11-20261115-01' and config['round'] == 11
    assert config['install'] == r'C:\PaddleCandidate-05\CaseRedactor-Paddle'
    archive = ROOT / '.task-work/paddle-build/paddle-20261115-05/PaddleOCR-offline-20261115.zip'
    names = ['out/main/index.js', 'out/preload/index.js', 'out/renderer/index.html',
             '便携清单.json', 'out/native/MineruHost.exe', 'out/native/SidecarHost.exe']
    with zipfile.ZipFile(archive) as bundle:
        prefixes = {name[:-len('package.json')] for name in bundle.namelist()
                    if name.count('/') == 1 and name.endswith('/package.json')}
        assert len(prefixes) == 1
        prefix = prefixes.pop()
        pins = {name: sha(bundle.read(prefix + name)) for name in names}
        identity = json.loads(bundle.read(prefix + 'package.json'))
        assert all(identity.get(key) == value for key, value in config['packageIdentity'].items())
        assert sha(bundle.read(prefix + 'package.json')) == config['packageIdentitySha256']
    assert all(config['digests'][name] == pins[name] for name in config['digests'])
    receipt = (EVIDENCE / 'preflight-binding.json').read_bytes()
    receipt_hash = sha(receipt)
    kit = LATER / 'external-tools'
    assert not kit.exists(), 'PRESERVE_EXISTING_R11_TOOL_KIT'
    client = subprocess.run(['node', str(HERE / 'derive-probe-client.mjs'),
        str(OLD / '工具/授权负例/probe-client.js')], check=True, capture_output=True).stdout
    fresh(kit / '工具/授权负例/probe-client.js', client)
    source = (OLD / '工具/授权负例/probe-main.cjs').read_text(encoding='utf-8-sig')
    source, count = re.subn(r"^const pins=\{[^\n]+?\}, clientHash='[a-f0-9]{64}';",
        lambda _: 'const pins=' + json.dumps(pins, ensure_ascii=False, separators=(',', ':'))
        + ", clientHash='" + sha(client) + "';", source, count=1, flags=re.M)
    assert count == 1
    fresh(kit / '工具/授权负例/probe-main.cjs', rebind(source).encode('utf-8'))
    for name in ['package.json', '01-启动授权诊断.cmd']:
        fresh(kit / '工具/授权负例' / name,
              rebind((OLD / '工具/授权负例' / name).read_text(encoding='utf-8-sig')).encode('utf-8'))
    collector = rebind((OLD / '工具/收集结果/collect-final-results.ps1').read_text(encoding='utf-8-sig'))
    collector, count = re.subn(r"\$expected='[^'\n]+'\|ConvertFrom-Json",
        lambda _: "$expected='" + json.dumps(pins, ensure_ascii=False, separators=(',', ':')) + "'|ConvertFrom-Json", collector, count=1)
    assert count == 1
    collector, count = re.subn(r"deploymentReceiptSha256='[a-f0-9]{64}'",
        lambda _: "deploymentReceiptSha256='" + receipt_hash + "'", collector, count=1)
    assert count == 1
    fresh(kit / '工具/收集结果/collect-final-results.ps1', collector.encode('utf-8-sig'))
    for filename, key in [('round-scope.json', 'softwarePins'), ('元数据/run-identity.json', 'expectedPins')]:
        value = json.loads(rebind((OLD / filename).read_text(encoding='utf-8-sig')))
        value[key] = pins
        value['status'] = 'FROZEN_PADDLE05_ARCHIVE_PINS_GUEST_READBACK_AT_USE'
        value['deploymentReceiptSha256'] = receipt_hash
        value['pinEvidence'] = 'preflight-binding.json: actual ordinary-user preflight plus exact frozen05 ZIP'
        if 'probeClientSha256' in value:
            value['probeClientSha256'] = sha(client)
        fresh(kit / filename, encoded(value))
    fresh(kit / '元数据/preflight-binding.json', receipt)
    fresh(kit / '元数据/material-source-catalogue.json', (OLD / '元数据/material-source-catalogue.json').read_bytes())
    members = [{'path': file.relative_to(kit).as_posix(), 'bytes': file.stat().st_size,
                'sha256': sha(file.read_bytes())} for file in sorted(kit.rglob('*')) if file.is_file()]
    manifest = {'scope': 'WB08-R4-round11-independent-tools', 'members': members,
        'probeClientChangedOnlyForRequiredNormalTtlA2': True, 'networkToolsIncluded': False,
        'pins': pins, 'businessCalls': 0, 'vmCalls': 0}
    fresh(kit / 'tool-manifest.json', encoded(manifest))
    with zipfile.ZipFile(LATER / 'external-tools-v2.zip', 'x', zipfile.ZIP_DEFLATED) as output:
        for item in members:
            output.write(kit / item['path'], item['path'])
        output.write(kit / 'tool-manifest.json', 'tool-manifest.json')
    # Keep this already-derived R11 action tied to the derived probe's real button.
    action = LATER / 'step07-probe-a2.ps1'
    text = action.read_text(encoding='utf-8-sig')
    assert text.count('A2 1毫秒自然到期') == 1
    action.write_text(text.replace('A2 1毫秒自然到期', 'A2 正常授权自然到期'), encoding='utf-8')
    helpers = [BASE / name for name in ['run-config.json', 'run-context.ps1', 'directory-identity.ps1',
        'controls.ps1', 'native-path.ps1', 'picker.ps1', 'step1-lib.ps1']]
    helpers += [ROOT / '.task-work/r4-full11-review' / name for name in
        ['review-ui.ps1', 'round-bindings.ps1', 'capture-review.ps1', 'step4-ui.ps1']]
    helpers += [ROOT / '.task-work' / name for name in ['r4-full11-preview/preview-ui.ps1',
        'r4-full11-handoff/later-ui.ps1', 'r4-full11-handoff/negative-lib.ps1',
        'r11-control/export-step2.ps1', 'r11-control/capture-render.ps1']]
    assert len({path.name.lower() for path in helpers}) == len(helpers)
    helper_manifest = {'schemaVersion': 1, 'run': config['run'], 'scope': 'definitions/config and read-only collectors only',
        'sourceConfigurationSha256': sha((BASE / 'run-config.json').read_bytes()), 'businessCalls': 0, 'vmCalls': 0,
        'members': [{'name': path.name, 'bytes': path.stat().st_size, 'sha256': sha(path.read_bytes()),
          'kind': 'read-only collector' if path.name in ['capture-review.ps1', 'export-step2.ps1', 'capture-render.ps1'] else 'definition/config'} for path in helpers]}
    helper_archive = BASE / 'helper-libs.zip'
    with zipfile.ZipFile(helper_archive, 'x', zipfile.ZIP_DEFLATED) as output:
        for path in helpers:
            output.write(path, path.name)
        output.writestr('helper-libs-manifest.json', encoded(helper_manifest))
    expected = {'run': config['run'], 'archive': 'helper-libs.zip', 'bytes': helper_archive.stat().st_size,
        'sha256': sha(helper_archive.read_bytes()), 'members': len(helpers) + 1,
        'sourceConfigurationSha256': helper_manifest['sourceConfigurationSha256']}
    fresh(BASE / 'helper-libs-manifest.json', encoded(helper_manifest))
    fresh(BASE / 'helper-libs-expected.json', encoded(expected))
    report = {'run': config['run'], 'pins': pins, 'helperArchive': expected,
        'externalArchive': {'path': str(LATER / 'external-tools-v2.zip'), 'bytes': (LATER / 'external-tools-v2.zip').stat().st_size,
                            'sha256': sha((LATER / 'external-tools-v2.zip').read_bytes())},
        'clientSha256': sha(client), 'networkOrWerTools': False, 'businessCalls': 0, 'vmCalls': 0,
        'stepOrder': 'finish all step7 A1/A2/A3 before step8; no A2 navigation/revoke/regrant/version change during TTL wait',
        'a2TtlMs': 300000, 'a2PostTtlMarginMs': 2000, 'userLocalSecretInputOnly': True}
    fresh(HERE / 'later-preparation.json', encoded(report))
    print(json.dumps(report, ensure_ascii=False))


if __name__ == '__main__':
    main()
