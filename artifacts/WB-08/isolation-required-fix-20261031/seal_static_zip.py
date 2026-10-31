import json, hashlib, zipfile
from pathlib import Path
R=Path(r'E:\CodexData\Projects\2026案件脱敏软件\artifacts\WB-08\isolation-required-fix-20261031')
D=R/'static-candidate-03'
m=json.loads((D/'manifest.json').read_bytes())
files=[row['relative'] for row in m['rows']]+['manifest.json']
Z=R/'WB08-ISOLATION-静态核验包-20261031.zip'
with zipfile.ZipFile(Z,'x',compression=zipfile.ZIP_DEFLATED,compresslevel=6) as z:
    for name in files:
        z.write(D/name,name)
with zipfile.ZipFile(Z,'r') as z:
    assert len(z.namelist())==len(set(z.namelist()))==len(files)
    assert z.testzip() is None
    for name in files:
        assert z.read(name)==(D/name).read_bytes(), name
b=Z.read_bytes()
report={'schemaVersion':1,'status':'STATIC_CANDIDATE_ZIP_RAW_ROUNDTRIP_PASS','path':str(Z),'bytes':len(b),'rawSha256':hashlib.sha256(b).hexdigest(),'members':len(files),'sourceFiles':m['files'],'sourceBytes':m['bytes'],'allMembersRoundtrip':True,'sourceCommit':m['sourceCommit'],'standaloneRuntimePackage':False,'runtimeIncluded':False,'productExecuted':False,'GCount':0,'fullCount':0,'GPassed':False,'WB08':False,'WB09':False}
with (R/'static-zip-roundtrip.json').open('x',encoding='utf-8',newline='\n') as f:
    json.dump(report,f,ensure_ascii=False,indent=2);f.write('\n')
print(json.dumps({k:report[k] for k in ['status','bytes','rawSha256','members','GCount','fullCount']}))