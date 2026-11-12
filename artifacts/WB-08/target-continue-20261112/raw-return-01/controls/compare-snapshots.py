import hashlib,json,pathlib,sys,zipfile
sys.stdout.reconfigure(encoding='utf-8')
A=pathlib.Path(__file__).resolve().parent.parent
ws='36f12f6c-caab-43a4-afe8-70a4ab965483'
def sha(b):return hashlib.sha256(b).hexdigest()
def obj(raw):
 def closed(pairs):
  d={}
  for k,v in pairs:
   assert k not in d,'duplicate JSON key';d[k]=v
  return d
 return json.loads(raw.decode('utf-8-sig'),object_pairs_hook=closed)
def read_case(p):
 raw=p.read_bytes();files={};outside=0
 with zipfile.ZipFile(p,metadata_encoding='gbk') as z:
  for i in z.infolist():
   if i.is_dir():continue
   parts=i.filename.split('/')
   if ws not in parts:outside+=1;continue
   assert parts.count(ws)==1
   rel='/'.join(parts[parts.index(ws)+1:]);assert rel and rel not in files
   files[rel]=z.read(i)
  assert z.testzip() is None
 return {'path':str(p),'bytes':len(raw),'rawSha256':sha(raw),'caseFiles':len(files),'outsideCaseFiles':outside},files
old_pin,old=read_case(A/'controls/baseline-c1c30fb2/previous-return.zip')
new_pin,new=read_case(A/'original-return.zip')
assert old_pin['bytes']==67679 and old_pin['rawSha256']=='4d30ea1c6f4be27f32f8200c1525764e8df5199279103e2ac6b7303226a7f387'
assert new_pin['bytes']==89469 and new_pin['rawSha256']=='21992ce83d3010652cf33fb136c8554dbc6cf3ef56bb06200572fea39dc10a6a'
old_set=set(old);new_set=set(new);common=old_set&new_set
changed=[{'path':p,'oldBytes':len(old[p]),'newBytes':len(new[p]),'oldSha256':sha(old[p]),'newSha256':sha(new[p])} for p in sorted(common) if old[p]!=new[p]]
unchanged=[{'path':p,'bytes':len(new[p]),'rawSha256':sha(new[p])} for p in sorted(common) if old[p]==new[p]]
current=obj(new['00_任务配置/current.json']);manifest_raw=new[f"00_任务配置/versions/{current['revision']:08d}.json"];manifest=obj(manifest_raw)
assert current['workspaceId']==ws==manifest['workspaceId'];assert current['manifestSha256']==sha(manifest_raw);assert manifest['caseLabel']=='WB08-CM17-RETEST-20261111'
source=[p for p in new if p.startswith('01_原始材料/')];assert len(source)==1;assert len(new[source[0]])==212 and sha(new[source[0]])=='2add9ce65f44b66be2245d8a9685d22379b7b0f45f87b1d41af138e24537a1a2'
core=['00_任务配置/current.json',f"00_任务配置/versions/{current['revision']:08d}.json",'storage-format.v2.json',*source,*[p for p in new if p.startswith('00_任务配置/imports/')],*[p for p in new if p.rsplit('/',1)[-1].startswith('decision-v2-')]]
assert all(p in old and old[p]==new[p] for p in core)
result={'schemaVersion':1,'status':'CASE_BASELINE_CONTINUITY_VERIFIED_NOT_OVERALL_ACCEPTANCE','previous':old_pin,'current':new_pin,'workspaceId':ws,'caseLabel':manifest['caseLabel'],'revision':current['revision'],'workspaceCurrentManifestBindingValid':True,'singleTxtOriginalUnchanged':True,'coreImmutableFilesUnchanged':len(core),'commonFiles':len(common),'unchangedFiles':len(unchanged),'changedFiles':changed,'newFiles':sorted(new_set-old_set),'removedFiles':sorted(old_set-new_set),'unchanged':unchanged,'productExecuted':False}
with (A/'snapshot-comparison.json').open('x',encoding='utf-8') as f:json.dump(result,f,ensure_ascii=False,indent=2);f.write('\n')
print(json.dumps({k:v for k,v in result.items() if k!='unchanged'},ensure_ascii=False))
