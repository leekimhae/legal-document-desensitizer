import json, hashlib, zipfile
from pathlib import Path
R=Path(r'E:\CodexData\Projects\2026案件脱敏软件\artifacts\WB-08\formal-g03-20261031')
C=R/'capsule'
manifest=json.loads((C/'manifest.json').read_bytes())
rows=[(C/row['member'],'capsule/'+row['member']) for row in manifest['rows']]
rows.append((C/'manifest.json','capsule/manifest.json'))
for name in ['independent-g-review.md','independent-g-review.json','reader-refusal.json']:
    rows.append((R/name,'review/'+name))
Z=R/'WB08-G03-失败原件-20261031.zip'
with zipfile.ZipFile(Z,'x',compression=zipfile.ZIP_DEFLATED,compresslevel=6) as z:
    for source,member in rows:
        z.write(source,member)
with zipfile.ZipFile(Z,'r') as z:
    assert len(z.namelist())==len(set(z.namelist()))==len(rows)
    assert z.testzip() is None
    for source,member in rows:
        assert z.read(member)==source.read_bytes(), member
raw=Z.read_bytes()
report={'schemaVersion':1,'zip':str(Z),'bytes':len(raw),'rawSha256':hashlib.sha256(raw).hexdigest(),'members':len(rows),'allMembersRawRoundtrip':True,'sourceFiles':manifest['files'],'sourceBytes':manifest['bytes'],'originalsUnchanged':True,'GPassed':False,'full':False,'WB08':False,'WB09':False}
with (R/'zip-roundtrip.json').open('x',encoding='utf-8',newline='\n') as f:
    json.dump(report,f,ensure_ascii=False,indent=2);f.write('\n')
print(json.dumps(report,ensure_ascii=False))