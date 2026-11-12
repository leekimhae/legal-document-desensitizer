import hashlib,json,pathlib,sys,zipfile
sys.stdout.reconfigure(encoding='utf-8')
A=pathlib.Path(__file__).resolve().parent.parent
ws='36f12f6c-caab-43a4-afe8-70a4ab965483'
def rows(raw):
 assert raw.endswith(b'\n')
 result=[]
 for line in raw.splitlines():
  assert line.strip()
  def closed(pairs):
   d={}
   for k,v in pairs:assert k not in d;d[k]=v
   return d
  x=json.loads(line,object_pairs_hook=closed);assert isinstance(x,dict);result.append(x)
 return result
def case(p):
 with zipfile.ZipFile(p,metadata_encoding='gbk') as z:
  return {'/'.join(i.filename.split('/')[i.filename.split('/').index(ws)+1:]):z.read(i) for i in z.infolist() if not i.is_dir() and ws in i.filename.split('/')}
old=case(A/'controls/baseline-c1c30fb2/previous-return.zip');new=case(A/'original-return.zip');result=[]
for p in ['04_审计与恢复/state-v2/.idempotency.append.v2.jsonl','04_审计与恢复/state-v2/.idempotency.v2.jsonl']:
 before=old[p];after=new[p];assert after.startswith(before),'old journal bytes were rewritten'
 before_rows=rows(before);after_rows=rows(after);tail=after[len(before):];tail_rows=rows(tail)
 assert len(before_rows)+len(tail_rows)==len(after_rows)
 result.append({'path':p,'oldBytesPreservedAsExactPrefix':True,'oldRows':len(before_rows),'newRows':len(after_rows),'appendedRows':len(tail_rows),'oldBytes':len(before),'newBytes':len(after),'tailSha256':hashlib.sha256(tail).hexdigest(),'allLinesClosedJsonObjects':True})
with (A/'journal-continuity.json').open('x',encoding='utf-8') as f:json.dump({'schemaVersion':1,'journalContinuity':result,'doesNotIndependentlyProveOriginalFilesystemIdentity':True},f,ensure_ascii=False,indent=2);f.write('\n')
print(json.dumps(result,ensure_ascii=False))
