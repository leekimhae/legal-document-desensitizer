import hashlib,json,pathlib,stat,sys,unicodedata,zipfile
sys.stdout.reconfigure(encoding='utf-8')
root=pathlib.Path(__file__).resolve().parent.parent
archive=root/'original-return.zip'
raw=archive.read_bytes()
assert len(raw)==89469 and hashlib.sha256(raw).hexdigest()=='21992ce83d3010652cf33fb136c8554dbc6cf3ef56bb06200572fea39dc10a6a'
workspace='36f12f6c-caab-43a4-afe8-70a4ab965483'
rows=[];seen=set();total=0
with zipfile.ZipFile(archive) as z:
 infos=z.infolist();assert 0<len(infos)<=512
 for i in infos:
  name=i.filename
  assert '\\' not in name and not name.startswith('/') and ':' not in name
  parts=name.rstrip('/').split('/')
  assert all(p and p not in ('.','..') for p in parts)
  key=unicodedata.normalize('NFC',name.rstrip('/')).casefold();assert key not in seen;seen.add(key)
  assert not(i.flag_bits&1),'encrypted ZIP member'
  assert not stat.S_ISLNK(i.external_attr>>16),'symbolic link'
  assert i.file_size<=16*1024*1024;total+=i.file_size;assert total<=64*1024*1024
  content=z.read(i) # verifies each member CRC without extraction or execution
  assert len(content)==i.file_size
  rows.append({'name':name,'directory':i.is_dir(),'bytes':len(content),'compressedBytes':i.compress_size,'crc32':f'{i.CRC:08x}','rawSha256':hashlib.sha256(content).hexdigest()})
 assert z.testzip() is None
 files=[r for r in rows if not r['directory']]
 prefixes=set()
 for r in files:
  p=r['name'].split('/');assert p.count(workspace)==1
  at=p.index(workspace);assert at in (0,1)
  prefixes.add('/'.join(p[:at+1])+'/')
 assert len(prefixes)==1
 prefix=prefixes.pop()
 for r in rows:
  if r['name'].startswith(prefix):r['workspaceRelative']=r['name'][len(prefix):]
 result={'schemaVersion':1,'status':'ZIP_CRC_AND_SCOPED_PATHS_VERIFIED_NOT_CONTENT_ACCEPTANCE','archive':{'path':str(archive),'bytes':len(raw),'rawSha256':hashlib.sha256(raw).hexdigest()},'entries':len(rows),'files':len(files),'directories':len(rows)-len(files),'uncompressedBytes':total,'workspaceId':workspace,'workspacePrefix':prefix,'allMemberCrcsValid':True,'members':rows,'productExecuted':False}
 with (root/'zip-inventory.json').open('x',encoding='utf-8') as f:json.dump(result,f,ensure_ascii=False,indent=2);f.write('\n')
 print(json.dumps({k:v for k,v in result.items() if k!='members'},ensure_ascii=False))
 for r in files:print(json.dumps({k:r[k] for k in ('workspaceRelative','bytes','rawSha256')},ensure_ascii=False))
