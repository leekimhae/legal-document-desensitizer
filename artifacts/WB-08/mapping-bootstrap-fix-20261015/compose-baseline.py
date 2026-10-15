"""Read exact inherited package bytes; write exclusively below this new sibling."""
import hashlib,json,pathlib,zipfile
HERE=pathlib.Path(__file__).resolve().parent
SOURCE=pathlib.Path(r'C:\Users\29628\Desktop\2026案件脱敏软件')
DEST=HERE/'baseline'
ZIP=SOURCE/'releases/portable/wb07-fix-85314f90-19d4-473c-a70c-a9b5b8e6c0d8/legal-redactor-portable-full-0.1.0.zip'
ZIP_HASH='70604f73e9869b69c779de99c9910d1caf70c1a1a669fdca74c37e8d132661b9'
BASE_MANIFEST='1b4e0efcf0734f1506e0fcb829152494aefb7bbe9148b612b420bcebf1995985'
PATCHES=[
 ('inherited-quiet-20261013','e51b9c7b851629e024192df327c85ce16019ff7a','99b1b9a865b9ac2ebf4ae3f72f8b6667c6edf18fe7859f3eec38cbf7e058c7ad'),
 ('parsed-source-fix-20261014','8928b9db54222c7786527ba0407b16af180a3782','ef949f8daeed87a84c908c864a923f3fa51d9f6c02e112e4bd77bc86cf97a795'),
 ('mixed-region-fix-20261015','0787366bb4c89d2cff4c26b75900e63dfad5c2c2',BASE_MANIFEST),
]
APP_PATHS=['out/main/index.js','out/main/chunks/acceptance-material-DlOrjlWm.js','out/main/chunks/acceptance-ocr-BlMgRvh2.js','out/main/chunks/window-Bsmbn-rA.js','out/preload/index.js','out/renderer/assets/styles-BOdASnnD.js','out/renderer/assets/index-CZrCQGmS.js','out/renderer/assets/styles-B28SqUai.css','out/renderer/assets/index-DYJmCpVo.css','out/renderer/index.html']
def sha(raw):return hashlib.sha256(raw).hexdigest()
def strict_pairs(rows):
 result={}
 for key,value in rows:
  assert key not in result,'DUPLICATE_JSON_KEY'
  result[key]=value
 return result
def load(raw):return json.loads(raw,object_pairs_hook=strict_pairs)
def checked(raw,pin):
 assert len(raw)==pin['bytes'] and sha(raw)==pin['sha256'],'BASELINE_BYTE_IDENTITY'
 return raw
def write_new(path,raw):
 assert path.is_relative_to(HERE)
 assert all(not parent.is_symlink() and not parent.is_junction() for parent in (path,*path.parents) if parent.exists())
 path.parent.mkdir(parents=True,exist_ok=True)
 if path.exists():assert path.read_bytes()==raw,'EXISTING_ASSET_DIFFERS'
 else:
  with path.open('xb') as stream:stream.write(raw)
def json_bytes(value):return (json.dumps(value,ensure_ascii=False,indent=2)+'\n').encode()
def main():
 with ZIP.open('rb') as stream:assert hashlib.file_digest(stream,'sha256').hexdigest()==ZIP_HASH,'FULL_ZIP_IDENTITY'
 patches=[]
 for folder,commit,digest in PATCHES:
  bundle=SOURCE/'artifacts/WB-08'/folder/'repair-bundle'
  contract=load((bundle/'repair-contract.json').read_bytes())
  assert contract['productSourceCommit']==commit and contract['baseZipSha256']==ZIP_HASH
  payload={entry['path']:checked((bundle/'payload'/entry['path']).read_bytes(),entry['next']) for entry in contract['entries']}
  assert sha(payload['便携清单.json'])==digest
  patches.append((folder,contract,payload))
 archive_root=load(patches[-1][2]['便携清单.json'])['archiveRoot']
 with zipfile.ZipFile(ZIP) as archive:
  raw_manifest=archive.read(archive_root+'/便携清单.json')
  state=load(raw_manifest);overlay={};origins={}
  for folder,contract,payload in patches:
   old_rows={entry['path']:entry for entry in state['entries']}
   for entry in contract['entries']:
    name=entry['path']
    previous=raw_manifest if name=='便携清单.json' else overlay.get(name)
    if entry['old'] is None:assert name not in old_rows
    else:
     if previous is None:previous=archive.read(archive_root+'/'+name)
     checked(previous,entry['old'])
    overlay[name]=payload[name];origins[name]=folder
   raw_manifest=payload['便携清单.json'];next_state=load(raw_manifest)
   new_rows={entry['path']:entry for entry in next_state['entries']}
   changed={entry['path'] for entry in contract['entries']}
   for name,entry in old_rows.items():
    if name not in changed:assert new_rows[name]==entry,'PRIOR_PATCH_UNDECLARED_DRIFT'
   assert set(new_rows)-set(old_rows)<=changed
   for name in changed-{'便携清单.json'}:checked(payload[name],new_rows[name])
   state=next_state
  assert sha(raw_manifest)==BASE_MANIFEST
  by_path={entry['path']:entry for entry in state['entries']}
  assert len(by_path)==len(state['entries'])
  assert state['declaredEntries']==len(state['entries'])+1
  assert state['declaredBytes']==sum(row['bytes'] for row in state['entries'])+len(raw_manifest)
  previous=patches[-1][1]
  prerequisite_names={row['path'] for row in previous['prerequisites']}
  prerequisite_names.update(row['path'] for row in previous['entries'] if row['path'].startswith(('python-core/','out/native/')))
  prerequisite_names.update(['out/native/SecretPrompt.exe','out/native/PathBroker.exe','package.json','start-portable.cmd'])
  assert len(prerequisite_names)==73 and not prerequisite_names.intersection(APP_PATHS)
  selected=[];prerequisites=[]
  for name in sorted(set(APP_PATHS)|prerequisite_names):
   assert not name.startswith('/') and '..' not in pathlib.PurePosixPath(name).parts
   row=by_path[name];raw=overlay[name] if name in overlay else archive.read(archive_root+'/'+name)
   checked(raw,row);write_new(DEST/name,raw)
   selected.append({**row,'origin':origins.get(name,'original-full-zip')})
   if name in prerequisite_names:prerequisites.append({key:row[key] for key in ['path','bytes','sha256']})
  write_new(DEST/'便携清单.json',raw_manifest)
  write_new(HERE/'repair-bundle/repair-prerequisites.json',json_bytes(prerequisites))
 write_new(HERE/'baseline-composition.json',json_bytes({'schemaVersion':1,'purpose':'WB08MappingBootstrapBaseline','baseZipSha256':ZIP_HASH,'manifestSha256':BASE_MANIFEST,'patchCommits':[row[1] for row in PATCHES],'selectedEntries':selected,'actualTargetRun':False,'functionalAcceptance':False,'distributionAllowed':False,'productionReady':False}))
 print(json.dumps({'selectedEntries':len(selected),'prerequisites':len(prerequisites),'manifestSha256':BASE_MANIFEST,'oldZipRecreated':False}))
if __name__=='__main__':main()
