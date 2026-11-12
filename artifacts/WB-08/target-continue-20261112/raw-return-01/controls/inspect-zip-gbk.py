import hashlib,json,pathlib,stat,sys,unicodedata,zipfile
sys.stdout.reconfigure(encoding='utf-8')
root=pathlib.Path(__file__).resolve().parent.parent
rows=[];seen=set();total=0
with zipfile.ZipFile(root/'original-return.zip',metadata_encoding='gbk') as z:
 for i in z.infolist():
  name=i.filename;parts=name.rstrip('/').split('/')
  assert '\\' not in name and ':' not in name and not name.startswith('/')
  assert all(p and p not in ('.','..') for p in parts)
  key=unicodedata.normalize('NFC',name.rstrip('/')).casefold();assert key not in seen;seen.add(key)
  assert not(i.flag_bits&1) and not stat.S_ISLNK(i.external_attr>>16)
  raw=z.read(i);assert len(raw)==i.file_size;total+=len(raw);assert total<=64*1024*1024
  encoding='utf-8' if i.flag_bits&0x800 else 'gbk'
  rows.append({'name':name,'directory':i.is_dir(),'bytes':len(raw),'rawSha256':hashlib.sha256(raw).hexdigest(),'crc32':f'{i.CRC:08x}','zipFlags':i.flag_bits,'filenameEncoding':encoding,'filenameRawHex':name.encode(encoding).hex()})
 assert z.testzip() is None
 prefix='WB08-CM17-收尾回交-20261112-01/36f12f6c-caab-43a4-afe8-70a4ab965483/'
 files=[r for r in rows if not r['directory']]
 assert all(r['name'].startswith(prefix) for r in files)
 for r in rows:
  if r['name'].startswith(prefix):r['workspaceRelative']=r['name'][len(prefix):]
 result={'schemaVersion':1,'status':'ZIP_CRC_AND_GBK_PATHS_VERIFIED_NOT_CONTENT_ACCEPTANCE','encodingNote':'Legacy names are decoded as GBK; originalZIP/raw filename bytes unchanged. Initial defaultCP437 inventory retained as historical display.','entries':len(rows),'files':len(files),'directories':len(rows)-len(files),'uncompressedBytes':total,'workspacePrefix':prefix,'allMemberCrcsValid':True,'members':rows,'productExecuted':False}
 with (root/'zip-inventory-gbk.json').open('x',encoding='utf-8') as f:json.dump(result,f,ensure_ascii=False,indent=2);f.write('\n')
 print(json.dumps({k:v for k,v in result.items() if k!='members'},ensure_ascii=False))
 wanted=['00_任务配置/current.json','00_任务配置/versions/00000001.json','storage-format.v2.json']
 for rel in wanted:
  raw=z.read(prefix+rel);x=json.loads(raw)
  safe={k:v for k,v in x.items() if k in ('schemaVersion','workspaceId','caseId','caseName','name','label','version','currentVersion','createdAt','updatedAt','format','epoch','releaseId')}
  print(json.dumps({'path':rel,'keys':list(x),'selectedIdentityFields':safe,'rawSha256':hashlib.sha256(raw).hexdigest()},ensure_ascii=False))
