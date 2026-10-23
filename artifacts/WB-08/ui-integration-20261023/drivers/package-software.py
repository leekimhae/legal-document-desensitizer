import sys,json,pathlib,hashlib,zipfile,datetime,os,time
source=pathlib.Path(sys.argv[1]).resolve();target=pathlib.Path(sys.argv[2]).resolve();receipt_path=pathlib.Path(sys.argv[3]).resolve()
if target.exists() or receipt_path.exists(): raise RuntimeError('Refuse existing output')
manifest_path=source/'便携清单.json';raw=manifest_path.read_bytes();manifest=json.loads(raw)
expected=json.loads(pathlib.Path(sys.argv[4]).read_text(encoding='utf-8'))
if hashlib.sha256(raw).hexdigest()!=expected['candidateManifest']['sha256']: raise RuntimeError('Manifest identity mismatch')
entries=manifest['entries']+[{'path':'便携清单.json','bytes':len(raw),'sha256':hashlib.sha256(raw).hexdigest()}]
start=time.time();report={'task':'WB08-UI-SOFTWARE-CANDIDATE-ZIP','status':'running','source':str(source),'output':str(target),'sourceManifestSha256':hashlib.sha256(raw).hexdigest(),'sourceCommit':expected['sourceCommit'],'sourceBinding':'external build-source-binding.json','softwareOnly':True,'companionNoticesMerged':False,'pausedInflectionCompositionResumed':False,'functionalAcceptance':False,'cleanEnvironmentVerified':False,'distributionAllowed':False,'productionReady':False,'startedAt':datetime.datetime.now(datetime.timezone.utc).isoformat()}
try:
 target.parent.mkdir(parents=True,exist_ok=True)
 with zipfile.ZipFile(target,'x',compression=zipfile.ZIP_DEFLATED,compresslevel=1,allowZip64=True) as archive:
  for index,row in enumerate(sorted(entries,key=lambda x:x['path'])):
   rel=pathlib.PurePosixPath(row['path'])
   if rel.is_absolute() or '..' in rel.parts or ':' in row['path'] or '\\' in row['path']: raise RuntimeError('Unsafe member')
   path=source.joinpath(*rel.parts)
   if not path.is_relative_to(source) or path.is_symlink(): raise RuntimeError('Unsafe source')
   info=zipfile.ZipInfo(source.name+'/'+rel.as_posix(),date_time=(2026,10,23,0,0,0));info.compress_type=zipfile.ZIP_DEFLATED;info._compresslevel=1
   digest=hashlib.sha256();size=0
   with path.open('rb') as inp,archive.open(info,'w',force_zip64=row['bytes']>=2**31) as out:
    while chunk:=inp.read(1024*1024): digest.update(chunk);size+=len(chunk);out.write(chunk)
   if size!=row['bytes'] or digest.hexdigest()!=row['sha256']: raise RuntimeError('Source bytes mismatch '+row['path'])
   if index%5000==0: print(json.dumps({'stage':'writing','members':index,'total':len(entries)}),flush=True)
 with zipfile.ZipFile(target) as archive:
  names={source.name+'/'+r['path'] for r in entries}
  if set(archive.namelist())!=names or len(archive.infolist())!=len(entries): raise RuntimeError('Members mismatch')
  for index,row in enumerate(entries):
   digest=hashlib.sha256();size=0
   with archive.open(source.name+'/'+row['path']) as inp:
    while chunk:=inp.read(1024*1024): digest.update(chunk);size+=len(chunk)
   if size!=row['bytes'] or digest.hexdigest()!=row['sha256']: raise RuntimeError('ZIP bytes mismatch '+row['path'])
   if index%5000==0: print(json.dumps({'stage':'verifying','members':index,'total':len(entries)}),flush=True)
 digest=hashlib.sha256()
 with target.open('rb') as inp:
  while chunk:=inp.read(1024*1024):digest.update(chunk)
 report.update(status='passed',members=len(entries),verifiedBytes=sum(r['bytes'] for r in entries),zipBytes=target.stat().st_size,zipSha256=digest.hexdigest(),elapsedSeconds=round(time.time()-start,3),finishedAt=datetime.datetime.now(datetime.timezone.utc).isoformat())
except BaseException as error:
 report.update(status='failed',error=repr(error),partialOutputPreserved=True);raise
finally:
 receipt_path.parent.mkdir(parents=True,exist_ok=True);receipt_path.write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n',encoding='utf-8');print(json.dumps(report,ensure_ascii=False),flush=True)
