"""Bounded, read-only CM17 ZIP mapping audit. Outputs no mapping values/secrets.

Algorithms are independently transcribed from the pinned R2 source; this script
does not import the product, derive a key, invoke recovery, or extract ZIP data.
"""
import collections
from datetime import datetime
import hashlib
import json
from pathlib import Path
import re
import sys
import zipfile

ROOT = Path(__file__).resolve().parent.parent
CASE = '36f12f6c-caab-43a4-afe8-70a4ab965483'
SOURCE_PLAN = 'f85a8aacf17ba20ae528c0a4f84809b6bb63956f544a88101b06869e3f34b72c'
checks = []
def canonical(x):
    return json.dumps(x, ensure_ascii=False, sort_keys=True, separators=(',', ':')).encode('utf-8')
def sha(x):
    return hashlib.sha256(x).hexdigest()
def digest(x):
    return sha(canonical(x))
def check(name, ok):
    checks.append({'id': name, 'passed': bool(ok)})
def unique(pairs):
    d = {}
    for k, v in pairs:
        if k in d:
            raise ValueError('duplicate field')
        d[k] = v
    return d
def parsed(raw):
    return json.loads(raw, object_pairs_hook=unique)
def container_checks(name, raw, expected_action):
    c = parsed(raw)
    fields = {'schemaVersion', 'action', 'operationId', 'requestDigest', 'inputDigest',
              'preStateDigest', 'containerSha256', 'resultPayload', 'stableDigest', 'payload'}
    check(name + '.closed-shape', set(c) == fields and c['schemaVersion'] == 1 and c['action'] == expected_action)
    check(name + '.canonical-raw', raw == canonical(c) + b'\n')
    check(name + '.self-digest', c['containerSha256'] == digest({k: v for k, v in c.items() if k != 'containerSha256'}))
    check(name + '.stable-digest', c['stableDigest'] == digest(c['resultPayload']))
    return c

try:
    with zipfile.ZipFile(ROOT / 'original-return.zip', metadata_encoding='gbk') as z:
        names = [n for n in z.namelist() if not n.endswith('/')]
        prefix = next(n[:n.index(CASE) + len(CASE) + 1] for n in names if CASE in n)
        files = {n[len(prefix):]: z.read(n) for n in names if n.startswith(prefix)}
    def raw(pattern):
        matches = [v for k, v in files.items() if re.fullmatch(pattern, k)]
        if len(matches) != 1:
            raise ValueError('ambiguous required member')
        return matches[0]
    def obj(pattern):
        return parsed(raw(pattern))
    auditdir = '04_审计与恢复/'
    statedir = auditdir + 'state-v2/'
    recovery_raw = files[auditdir + 'recovered-mapping.json']
    mapping_raw = raw(statedir + r'mapping/objects/[^/]+/container.json')
    transport_raw = raw(r'02_解析中间产物/[^/]+/mapping.envelope.json')
    recovery = container_checks('recovery', recovery_raw, 'recovery.run')
    mapping = container_checks('mapping', mapping_raw, 'vault.seal')
    envelope = mapping['payload']
    records = recovery['payload']['records']
    check('raw.recovery-binding', len(recovery_raw) == 1204 and sha(recovery_raw) == '81937c812c867866823fc76afdc518f514b3aa859758190c2a7fabaeae2375a8')
    check('raw.mapping-binding', len(mapping_raw) == 2192 and sha(mapping_raw) == 'f9516ea29bade17aa72d1cd2133bb81d56c1331197d2815dc8d2771b00d2510d')
    check('raw.transport-binding', len(transport_raw) == 1170 and sha(transport_raw) == '66b8e77d5a9dd9473fc502d6ff236c3eafac5efa9a662496184f73da8de48705')
    check('mapping.transport-equals-envelope', transport_raw == canonical(envelope))
    envelope_fields = {'vaultVersion','kdfVersion','cipherVersion','caseId','kind','salt','nonce','ciphertext','tag','recordCount','valueCount','plaintextBytes'}
    check('mapping.envelope-shape', set(envelope) == envelope_fields and envelope['caseId'] == CASE and envelope['kind'] == 'mapping')
    check('mapping.hex-lengths', all(re.fullmatch('[0-9a-f]{%d}' % (2*n), envelope[k]) for k,n in [('salt',16),('nonce',12),('tag',16)]) and bool(re.fullmatch('(?:[0-9a-f]{2})+', envelope['ciphertext'])))
    receipt = dict(schemaVersion=1, **{k: envelope[k] for k in ['vaultVersion','kdfVersion','cipherVersion','caseId','kind','recordCount','valueCount','plaintextBytes']},
                   ciphertextBytes=len(envelope['ciphertext'])//2, saltBytes=16, nonceBytes=12, tagBytes=16,
                   saltSha256=sha(envelope['salt'].encode('ascii')), nonceSha256=sha(envelope['nonce'].encode('ascii')),
                   envelopeSha256=digest(envelope))
    check('mapping.receipt-recomputed', receipt == mapping['resultPayload'])
    check('recovery.payload-closed-shape', set(recovery['payload']) == {'caseId','recoveryVersion','records'} and recovery['payload']['caseId'] == CASE and recovery['payload']['recoveryVersion'] == 'sensitive-recovery-v1')
    check('recovery.records-shape', len(records) == 4 and len({r['token'] for r in records}) == 4 and all(set(r) == {'token','categoryId','values'} and r['token'] and len(r['values']) == len(set(r['values'])) and r['values'] and all(isinstance(v,str) and v for v in r['values']) for r in records))
    categories = sorted({r['categoryId'] for r in records})
    value_count = sum(len(r['values']) for r in records)
    result = recovery['resultPayload']
    check('recovery.result-closed-shape', set(result)=={'caseId','recoveryVersion','recordCount','valueCount','categories','warningSha256','actor','target'})
    check('recovery.result-counts-and-identity', result['caseId'] == CASE and result['recoveryVersion'] == 'sensitive-recovery-v1' and result['recordCount'] == len(records) == 4 and result['valueCount'] == value_count == 4 and result['categories'] == categories and result['actor'] == 'WB08-test-001' and result['target'] == auditdir + 'recovered-mapping.json')
    check('recovery.envelope-counts-and-plaintext-size', envelope['recordCount'] == len(records) and envelope['valueCount'] == value_count and envelope['plaintextBytes'] == len(canonical({'caseId': CASE,'vaultVersion':envelope['vaultVersion'],'kind':'mapping','records':records})) and len(envelope['ciphertext'])//2 == envelope['plaintextBytes'])
    passphrase_raw = files['03_实体与映射/vault-passphrase.json']
    salt_record = parsed(passphrase_raw)
    check('salt-record.canonical-and-fingerprint', passphrase_raw == canonical(salt_record)+b'\n' and set(salt_record)=={'kdf','params','saltHex','saltSha256','schemaVersion'} and salt_record['schemaVersion']==1 and bool(re.fullmatch('[0-9a-f]{32}',salt_record['saltHex'])) and salt_record['saltSha256']==sha(salt_record['saltHex'].encode('ascii')))
    check('salt-record.domain-separated', salt_record['saltHex'] != envelope['salt'])
    check('recovery.input-digest-recomputed', recovery['inputDigest'] == digest({'mappingSha256':sha(mapping_raw),'saltRecordSha256':sha(passphrase_raw)}))
    warning_lines = {
        'reveals-real-identities':'本次恢复会把代称还原为真实身份，明文将出现在内部工作区。',
        'identity-count':'将被还原的条目数为 %d 项，涉及 %d 个取值。' % (len(records),value_count),
        'stays-internal':'恢复结果只写入内部区「04_审计与恢复」，不会写入发布区，也不会进入 Agent 可读目录。',
        'is-recorded':'本次恢复与确认人将被记入审计。',
        'no-sharing':'恢复结果不得对外提供；确需交付，请另行重新发布。'}
    warning = {'warningVersion':'recovery-warning-v1','caseId':CASE,'facts':list(warning_lines),'lines':warning_lines,'recordCount':len(records),'valueCount':value_count}
    check('recovery.warning-digest-recomputed', result['warningSha256'] == digest(warning))
    resolve_raw = raw(statedir+r'resolve/objects/[^/]+/container.json')
    resolve = container_checks('resolve', resolve_raw, 'resolve.run')
    resolved = resolve['payload']
    entity_records = [{'token':e['token'],'categoryId':e['categoryId'],'values':e['surfaceForms']} for e in resolved['entities']]
    check('recovery.records-equal-resolved-entities', records == entity_records)
    check('mapping.input-digest-recomputed', mapping['inputDigest'] == digest({'action':'vault.seal','resolutionDigest':digest(resolved),'records':entity_records}))
    import_record = obj(r'00_任务配置/imports/[^/]+.json')
    source_raw = raw(r'01_原始材料/[^/]+/[^/]+.txt')
    source_text = source_raw.decode('utf-8')
    parsed_text = raw(r'02_解析中间产物/[^/]+/document.md')
    imported = import_record['files'][0]
    check('source.import-hash-and-parse', len(import_record['files'])==1 and imported['bytes']==len(source_raw)==212 and imported['sha256']==sha(source_raw) and imported['sourceSha256']==sha(source_raw) and parsed_text==source_raw)
    docs = resolved['documents']
    check('source.resolved-document-binding', len(docs)==1 and docs[0]['documentId']==imported['materialId'] and docs[0]['textSha256']==sha(source_text.encode('utf-8')) and docs[0]['textLength']==len(source_text))
    findings = docs[0]['findings']
    check('source.resolved-spans-and-values', len(findings)==4 and all(source_text[f['start']:f['end']]==f['text'] for f in findings) and sorted((f['categoryId'],f['suggestedToken'],f['text']) for f in findings)==sorted((r['categoryId'],r['token'],v) for r in records for v in r['values']))
    decisions = [parsed(files[k]) for k in sorted(files) if re.fullmatch(auditdir+r'decision-v2-\d+-[a-f0-9]+.json',k)]
    header = files[auditdir+'decision-v2-header.json']
    header_obj = parsed(header)
    review_salt = obj('00_任务配置/review-salt.json')
    salt_hex = review_salt['saltHex']
    check('decisions.header-and-salt', header==canonical(header_obj)+b'\n' and header_obj['saltFingerprint']==sha(salt_hex.encode('utf-8'))==review_salt['saltSha256'] and header_obj['resolutionVersion']==resolved['resolutionVersion'])
    rows = {docs[0]['documentId']+'#'+f['mentionId']: f for f in findings}
    bindings = [{k:d[k] for k in ['documentId','textLength','textSha256']} for d in docs]
    previous = None
    chain = binding_ok = contexts_ok = True
    for i,d in enumerate(decisions,1):
        chain &= d['seq']==i and d['previousDigest']==previous and d['digest']==digest({k:v for k,v in d.items() if k!='digest'})
        previous = d['digest']
        f = rows.get(d['rowId'])
        if f is None:
            binding_ok = contexts_ok = False
            continue
        vd = sha(salt_hex.encode('utf-8')+b'\x00'+canonical({'categoryId':f['categoryId'],'text':f['text']}))
        binding_ok &= d['valueDigest']==sha((vd+'\n').encode('utf-8')+canonical(bindings))
        members = [{'rowId':rid,'categoryId':rf['categoryId'],'text':rf['text']} for rid,rf in sorted(rows.items()) if rf['entityId']==f['entityId']]
        cd = digest({'groupDigest':digest(members),'substitutionDigest':digest(f['suggestedToken'])})
        contexts_ok &= d['kind']=='confirm' and d['contextDigest']==cd and d['token'] is None and d['revokes'] is None
    check('decisions.four-record-chain', len(decisions)==len(rows)==4 and len({d['rowId'] for d in decisions})==4 and chain)
    check('decisions.record-canonical-and-filename-digest', all(files[k]==canonical(parsed(files[k]))+b'\n' and k.endswith('-'+parsed(files[k])['digest'][:16]+'.json') for k in files if re.fullmatch(auditdir+r'decision-v2-\d+-[a-f0-9]+.json',k)))
    check('decisions.original-value-and-document-bindings', binding_ok)
    check('decisions.entity-context-bindings-and-confirmed', contexts_ok)
    format_raw = files['storage-format.v2.json']
    format_obj = parsed(format_raw)
    successor_raw = raw(statedir+r'mapping/successors/next-[a-f0-9]+.json')
    successor = parsed(successor_raw)
    genesis = sha(('WB05-GENESIS\n'+sha(format_raw)+'\nmapping').encode('utf-8'))
    check('mapping.successor-authority', successor_raw==canonical(successor) and successor['workspaceId']==CASE==format_obj['workspaceId'] and successor['epochId']==format_obj['epochId'] and successor['resourceKey']=='mapping' and successor['sequence']==1 and successor['predecessorDigest']==genesis and (statedir+'mapping/successors/next-'+genesis+'.json') in files)
    check('mapping.successor-object-binding', successor['object']['sha256']==sha(mapping_raw) and successor['object']['bytes']==len(mapping_raw) and successor['object']['kind']=='container' and successor['object']['containerAction']==mapping['action'] and successor['operationId']==mapping['operationId'] and successor['requestDigest']==mapping['requestDigest'] and mapping['preStateDigest'] is None)
    ledger = [parsed(line) for line in files[statedir+'.idempotency.v2.jsonl'].splitlines()]
    append = [parsed(line) for line in files[statedir+'.idempotency.append.v2.jsonl'].splitlines()]
    maprows = [r for r in ledger if r['operationId']==mapping['operationId']]
    recoverrows = [r for r in append if r['operationId']==recovery['operationId']]
    def crosslinks(rs,c,body):
        return len(rs)==2 and [r['state'] for r in rs]==['pending','committed'] and all(r['action']==c['action'] and r['workspaceId']==CASE and all(r[k]==c[k] for k in ['operationId','requestDigest','inputDigest','preStateDigest']) and r['intendedWriteDigest']==sha(body) and r['intendedWriteBytes']==len(body) for r in rs) and rs[-1]['artifactDigest']==sha(body) and rs[-1]['artifactBytes']==len(body) and rs[-1]['resultPayload']==c['resultPayload'] and rs[-1]['stableDigest']==c['stableDigest']
    check('mapping.ledger-crosslinks', crosslinks(maprows,mapping,mapping_raw) and maprows[-1]['activationDigest']==sha(successor_raw))
    check('recovery.ledger-crosslinks', crosslinks(recoverrows,recovery,recovery_raw) and recoverrows[-1]['acceptedResult']['metadata']==result)
    audit = [parsed(line) for line in files[auditdir+'audit-log.jsonl'].splitlines()]
    event = audit[0]
    check('recovery.audit-identity-and-timestamp', len(audit)==1 and event['caseId']==CASE and event['actor']==result['actor']=='WB08-test-001' and event['action']=='mapping-recovered' and event['outcome']=='succeeded' and event['recordCount']==len(records)==4 and event['occurredAt']=='2026-11-12T01:59:39.905586Z' and datetime.fromisoformat(recoverrows[-1]['startedAt']) <= datetime.fromisoformat(event['occurredAt']) <= datetime.fromisoformat(recoverrows[-1]['settledAt']))
    def field_values(node,key):
        if isinstance(node,dict):
            return ([node[key]] if key in node else []) + [v for x in node.values() for v in field_values(x,key)]
        if isinstance(node,list):
            return [v for x in node for v in field_values(x,key)]
        return []
    source_plans = set(field_values(append,'sourcePlanDigest'))
    signatures = [parsed(line) for line in files[auditdir+'release-signatures.jsonl'].splitlines()]
    check('source-plan.current-signature-provenance', len(signatures)==1 and signatures[0]['sourcePlanDigest']==SOURCE_PLAN)
    metadata = {
        'caseId':CASE,'recordCount':len(records),'valueCount':value_count,
        'categoryCounts':dict(sorted(collections.Counter(r['categoryId'] for r in records).items())),
        'recoveryRawSha256':sha(recovery_raw),'recoveryContainerSha256':recovery['containerSha256'],
        'recoveryStableDigest':recovery['stableDigest'],'recoveryInputDigest':recovery['inputDigest'],
        'mappingRawSha256':sha(mapping_raw),'mappingContainerSha256':mapping['containerSha256'],
        'envelopeSha256':digest(envelope),'mappingHeadDigest':sha(successor_raw),
        'decisionHeaderRawSha256':sha(header),'decisionChainLastDigest':previous,
        'resolutionPayloadDigest':digest(resolved),'signatureProvenanceSourcePlanDigest':signatures[0]['sourcePlanDigest'],
        'sourcePlanDigestFieldsInCurrentCaseAppendLedger':sorted(source_plans),
        'recoveryOperationId':recovery['operationId'],'mappingOperationId':mapping['operationId'],
        'recoveryStartedAt':recoverrows[-1]['startedAt'],'recoverySettledAt':recoverrows[-1]['settledAt'],
        'auditAt':event['occurredAt']}
    report = {'schemaVersion':1,'algorithmSourceCommit':'6e9975e6','algorithmMethod':'Independent formula transcription; no product import or execution. See source-binding JSON for raw R2 source provenance.',
              'status':'PASS' if all(c['passed'] for c in checks) else 'FAIL','checks':checks,
              'counts':{'passed':sum(c['passed'] for c in checks),'total':len(checks)},'metadata':metadata,
              'limitations':['No passphrase/key derivation, AES-GCM open, tag recomputation, or recovery invocation was performed.',
              'Ciphertext-to-recovered-plaintext equality is not independently proven by metadata and equal byte counts.',
              'Request digests crosslink to stored ledgers; missing original recovery grant/request prevents semantic request recomputation.',
              'The current release-signatures.jsonl sourcePlanDigest matches independent signature audit provenance. Current case append ledger contains no sourcePlanDigest field; neither mapping nor recovery container carries that field. Source-plan preimage was not reconstructed by this mapping audit.',
              'Copied identity strings and timestamps do not prove original NTFS identity, ACLs, uninterrupted process history, or a clean machine.'],
              'productInvoked':False,'decryptionInvoked':False,'plaintextValuesEmitted':False}
except Exception as error:
    report = {'schemaVersion':1,'status':'ERROR','errorType':type(error).__name__,'checks':checks,'productInvoked':False,'decryptionInvoked':False,'plaintextValuesEmitted':False}
out = ROOT/'controls'/'mapping-audit-final.json'
out.write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
print(json.dumps({'status':report['status'],'counts':report.get('counts'),'failed':[c['id'] for c in checks if not c['passed']],'errorType':report.get('errorType')},ensure_ascii=True))
sys.exit(0 if report['status']=='PASS' else 1)
