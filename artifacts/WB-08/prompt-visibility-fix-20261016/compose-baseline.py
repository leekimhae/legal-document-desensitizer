"""Read installed bootstrap payload and retained prerequisites; write only this sibling."""
import hashlib,json,os,pathlib
HERE=pathlib.Path(__file__).resolve().parent
SOURCE=pathlib.Path(r'C:\Users\29628\Desktop\2026案件脱敏软件')
PREVIOUS=SOURCE/'artifacts/WB-08/mapping-bootstrap-fix-20261015'
RETAINED=pathlib.Path(os.environ.get('WB08_BOOTSTRAP_BASELINE_ROOT',r'C:\Users\29628\.codex\worktrees\wb08-mapping-create\2026案件脱敏软件\artifacts\WB-08\mapping-bootstrap-fix-20261015\baseline'))
DEST=HERE/'baseline'
BASE_MANIFEST='686a1f080532a53bacfc08695837f4c57ebf99e3c228f65da7cbebd16eddeb57'
BASE_SOURCE='65674e672796dc18ee8d27f0a17d69cf14c3c510'
ZIP_HASH='70604f73e9869b69c779de99c9910d1caf70c1a1a669fdca74c37e8d132661b9'

def sha(raw):return hashlib.sha256(raw).hexdigest()
def pairs(rows):
 result={}
 for key,value in rows:
  assert key not in result,'DUPLICATE_JSON_KEY'
  result[key]=value
 return result
def load(raw):return json.loads(raw,object_pairs_hook=pairs)
def checked(raw,pin):
 assert len(raw)==pin['bytes'] and sha(raw)==pin['sha256'],'BASELINE_BYTE_IDENTITY'
 return raw
def write_new(path,raw):
 assert path.is_relative_to(HERE)
 assert all(not p.is_symlink() and not p.is_junction() for p in (path,*path.parents) if p.exists())
 path.parent.mkdir(parents=True,exist_ok=True)
 if path.exists():assert path.read_bytes()==raw,'EXISTING_ASSET_DIFFERS'
 else:
  with path.open('xb') as stream:stream.write(raw)
def json_bytes(value):return (json.dumps(value,ensure_ascii=False,indent=2)+'\n').encode()

def main():
 bundle=PREVIOUS/'repair-bundle'
 contract_raw=(bundle/'repair-contract.json').read_bytes();contract=load(contract_raw)
 binding=load((PREVIOUS/'contract-source-binding.json').read_bytes())
 checked(contract_raw,binding['contract'])
 assert binding['sourceFinalized'] is True and binding['sourceCommit']==BASE_SOURCE
 assert contract['finalized'] is True and contract['purpose']=='WB08MappingBootstrapRepair'
 assert contract['productSourceCommit']==BASE_SOURCE and contract['baseZipSha256']==ZIP_HASH
 assert len(contract['entries'])==11 and len(contract['prerequisites'])==73
 raw_manifest=checked((bundle/'payload/便携清单.json').read_bytes(),contract['entries'][-1]['next'])
 assert sha(raw_manifest)==BASE_MANIFEST
 manifest=load(raw_manifest);rows={row['path']:row for row in manifest['entries']}
 assert len(rows)==len(manifest['entries'])
 assert manifest['declaredEntries']==len(rows)+1
 assert manifest['declaredBytes']==len(raw_manifest)+sum(row['bytes'] for row in rows.values())
 selected=[]
 for entry in contract['entries']:
  name=entry['path'];assert not name.startswith('/') and '..' not in pathlib.PurePosixPath(name).parts
  raw=checked((bundle/'payload'/name).read_bytes(),entry['next'])
  if name!='便携清单.json':checked(raw,rows[name])
  write_new(DEST/name,raw)
  selected.append({'path':name,**entry['next'],'origin':'mapping-bootstrap-repair-payload'})
 for pin in contract['prerequisites']:
  name=pin['path'];assert name not in {row['path'] for row in contract['entries']}
  assert pin=={key:rows[name][key] for key in ['path','bytes','sha256']}
  raw=checked((RETAINED/name).read_bytes(),pin)
  write_new(DEST/name,raw)
  selected.append({**pin,'origin':'mapping-bootstrap-verified-prerequisite'})
 write_new(HERE/'repair-bundle/repair-prerequisites.json',json_bytes(contract['prerequisites']))
 write_new(HERE/'baseline-composition.json',json_bytes({'schemaVersion':1,'purpose':'WB08PromptVisibilityBaseline','baseZipSha256':ZIP_HASH,'installedBaseSourceCommit':BASE_SOURCE,'manifestSha256':BASE_MANIFEST,'priorContractSha256':sha(contract_raw),'selectedEntries':selected,'oldZipRead':False,'oldZipRecreated':False,'actualTargetRun':False,'functionalAcceptance':False,'distributionAllowed':False,'productionReady':False}))
 print(json.dumps({'selectedEntries':len(selected),'prerequisites':73,'manifestSha256':BASE_MANIFEST,'oldZipRead':False,'oldZipRecreated':False}))
if __name__=='__main__':main()
