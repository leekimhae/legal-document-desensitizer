"""Inspect immutable stopped-run evidence only; no VM or product access."""
import hashlib
import json
from collections import Counter
from pathlib import Path
import zipfile

root = Path(__file__).resolve().parent
with zipfile.ZipFile(root / 'r4-attempt14-evidence-20261116.zip') as archive:
    names = archive.namelist()
    after = [name for name in names if name.startswith('step03-policy-after-') and name.endswith('.json')]
    assert len(after) == 1
    raw = archive.read(after[0])
    policy = json.loads(raw.decode('utf-8-sig'))
    controls = [row for row in policy['view']['rows'] if row['type'] == 'Button' and row['name'] == '运行本案识别']
    assert len(controls) == 1 and controls[0]['enabled'] is True and controls[0]['offscreen'] is True
    assert policy['workspaceId'] == '2eb5842e-6038-4ab4-9e29-1066d6477dcc'
    assert policy['view']['errors'] == [] and len(policy['actualChoices']) == 12
    intents = [name for name in ['step03-recognition.intent.json', 'step03-initial-groups.intent.json', 'step03-review-data-read.intent.json'] if name in names]
    containers = [name for name in names if name.endswith('/container.json') and any('/state-v2/' + key + '/' in name for key in ['scan', 'resolve'])]
    assert intents == [] and containers == []
    ledgers = [{'path': name, 'bytes': archive.getinfo(name).file_size} for name in names if name.startswith('new-case-after-normal-close/') and name.endswith('.jsonl')]
    assert len(ledgers) == 2 and all(row['bytes'] == 0 for row in ledgers)
    report = {
        'status': 'TOOL_CONTROL_OFFSCREEN_CONFIRMED', 'run': 'full14-20261116-01',
        'workspaceId': policy['workspaceId'], 'policyAfterEntry': after[0],
        'policyAfterSha256': hashlib.sha256(raw).hexdigest(),
        'choiceCount': 12, 'choiceStateCounts': dict(Counter(row['state'] for row in policy['actualChoices'])),
        'runControl': controls[0], 'productErrors': [], 'sensitiveIntentEntries': intents,
        'scanOrResolveContainerEntries': containers, 'sensitiveLedgers': ledgers,
        'businessRetried': False, 'entered03': False,
        'limits': ['Saved original control state and absence of captured submissions; no sensitive business acceptance.']
    }
with (root / 'step03-control-audit.json').open('x', encoding='utf-8') as output:
    json.dump(report, output, ensure_ascii=False, indent=2)
    output.write('\n')
print(json.dumps({'status': report['status'], 'choiceCount': 12, 'choiceStateCounts': report['choiceStateCounts'], 'scanSubmissions': 0, 'entered03': False}))
