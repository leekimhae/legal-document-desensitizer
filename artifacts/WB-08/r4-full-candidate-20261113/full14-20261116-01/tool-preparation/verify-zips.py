import hashlib,json,pathlib,zipfile
a=pathlib.Path(__file__).resolve().parent
p=json.loads((a/'packages-final-02.json').read_text(encoding='utf-8'))
rows=[]
for kind,folder,manifest_name,key in [('step03',a/'step03-transfer','manifest.json','files'),('helpers',a/'helper-package-02/staging','helper-libs-manifest.json','members'),('external',a.parents[4]/'.task-work/r4-full14-handoff/external-tools','tool-manifest.json','members')]:
    # Repository root is supplied by the current working directory, never inferred from a case.
    if kind=='external':folder=pathlib.Path.cwd()/'.task-work/r4-full14-handoff/external-tools'
    manifest=json.loads((folder/manifest_name).read_text(encoding='utf-8'))
    items=manifest[key]; names=[item.get('name',item.get('path')) for item in items]+[manifest_name]
    archive=a/p[kind]['archive'];data=archive.read_bytes()
    assert len(data)==p[kind]['bytes'] and hashlib.sha256(data).hexdigest()==p[kind]['sha256']
    with zipfile.ZipFile(archive) as z:
        assert len(z.namelist())==len(names) and set(z.namelist())==set(names) and z.testzip() is None
        for name in names:
            actual=z.read(name);assert actual==(folder/name).read_bytes()
            record=next((x for x in items if x.get('name',x.get('path'))==name),None)
            if record:assert len(actual)==record['bytes'] and hashlib.sha256(actual).hexdigest()==record['sha256']
    rows.append({'kind':kind,'archive':p[kind]['archive'],'entries':len(names),'bytes':len(data),'sha256':hashlib.sha256(data).hexdigest(),'crcAndAllMembersMatch':True})
report={'status':'PASS','run':p['run'],'archives':rows,'businessStarted':False,'vmActions':0}
with (a/'zip-verification.json').open('x',encoding='utf-8') as out:json.dump(report,out,ensure_ascii=False,indent=2)
print(json.dumps(report,ensure_ascii=False))
