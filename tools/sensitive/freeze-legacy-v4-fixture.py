import sys,json,hashlib,base64
from pathlib import Path
root=Path(sys.argv[1]).resolve()
sys.path.insert(0,str(root/'python-core'))
sys.path.insert(0,str(root/'python-core/tests'))
sys.path.insert(0,str(Path.cwd()/'tools/sensitive'))
from desensitizer_core.sensitive import scan, resolution, categories, signature
from desensitizer_core.publish import signature_v2
from test_sensitive_signature import _Base, _report
assert categories.RULE_SET_VERSION=='sensitive-rules-v4'
text='被告人张三。星澜科技有限公司（以下简称“星澜”）。星澜主张付款。'
doc={'documentId':'11111111-1111-4111-8111-111111111111','text':text}
policy={'policyVersion':categories.POLICY_VERSION,'enabled':list(categories.category_ids())}
s=scan(text,policy)
scanned={k:s[k] for k in ('ruleSetVersion','policyVersion','foldingVersion','enabled','disabled')}
scanned['documents']=[dict(documentId=doc['documentId'],textSha256=hashlib.sha256(text.encode()).hexdigest(),**{k:s[k]for k in ('textLength','findings','stats')})]
f=_Base();f.setUp()
try:
 directory,manifest,report=f.fixture(files=[('documents/11111111-1111-4111-8111-111111111111.md','# 合成脱敏正文\n'),('案件材料索引.md','# 合成索引\n'),('safety-report.json',json.dumps(_report(),ensure_ascii=False,sort_keys=True,separators=(',',':')))])
 manifest['provenance'].update(sourcePlanDigest='a'*64,indexDigest='b'*64)
 raw=json.dumps(manifest,ensure_ascii=False,sort_keys=True,separators=(',',':')).encode()
 readings=manifest['entries']
 params=dict(manifestBase64=base64.b64encode(raw).decode(),manifestSha256=hashlib.sha256(raw).hexdigest(),report=report,materialReadings=readings,reviewer='lawyer-001',signedAt='2026-11-30T00:00:00Z',correlationId='22222222-2222-4222-8222-222222222222',ledgerBase64=None)
 record1,_=signature.record_from_snapshot(raw,report,readings,params['reviewer'],params['signedAt'],params['correlationId'])
 binding=dict(workspaceId='33333333-3333-4333-8333-333333333333',epochId='44444444-4444-4444-8444-444444444444',headDigest='c'*64,sourcePlanDigest='a'*64)
 manifest.update(schemaVersion=2,releaseVersion='publication-v2',workspaceId=binding['workspaceId'],epochId=binding['epochId'])
 # Read the exact exported publication version, not a guessed display label.
 from desensitizer_core.publish import publication_v2
 manifest['releaseVersion']=publication_v2.PUBLICATION_VERSION
 raw2=publication_v2.canonical_bytes(manifest)
 record2,_=signature_v2.record_from_snapshot(raw2,report,readings,params['reviewer'],params['signedAt'],params['correlationId'],binding)
 params2=dict(params,manifestBase64=base64.b64encode(raw2).decode(),manifestSha256=hashlib.sha256(raw2).hexdigest(),publicationBinding=binding)
 resolved=resolution.resolve([doc],policy)
 from desensitizer_core.sensitive import review,decisions
 listing=review.findings_list(resolved)
 salt='synthetic-wave3-legacy-salt'
 journal=decisions.new_journal(listing['resolutionVersion'],salt)
 journal=decisions.decide(journal,listing,salt,listing['rows'][0]['rowId'],'confirm','lawyer-001','2026-11-30T00:00:00Z')
 result=dict(sourceCommit='e50474b9',document=doc,policy=policy,scan=scanned,resolution=resolved,listing=listing,salt=salt,journal=journal,decision=decisions.replay(journal,listing,salt),signatureV1=record1,signatureV2=record2,paramsV1=params,paramsV2=params2)
 Path(sys.argv[2]).write_text(json.dumps(result,ensure_ascii=False,sort_keys=True,indent=2)+'\n',encoding='utf8')
finally:f.doCleanups()
