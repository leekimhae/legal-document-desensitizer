"""Exclusive new ZIP only after explicit source finalization; never recreate old ZIP."""
import hashlib,json,pathlib,zipfile
HERE=pathlib.Path(__file__).resolve().parent
BUNDLE=HERE/'repair-bundle'
def sha(raw):return hashlib.sha256(raw).hexdigest()
def main():
 contract_raw=(BUNDLE/'repair-contract.json').read_bytes();contract=json.loads(contract_raw)
 assert contract['purpose']=='WB08MappingBootstrapRepair' and contract['finalized'] is True
 assert len(contract['entries'])==11 and len(contract['prerequisites'])==73
 assert all(contract[field] is False for field in ['functionalAcceptance','distributionAllowed','productionReady'])
 members=['apply-repair.cmd','apply-repair.ps1','README.txt','repair-contract.json']+['payload/'+row['path'] for row in contract['entries']]
 assert len(members)==15 and len(set(members))==15
 for row in contract['entries']:
  raw=(BUNDLE/'payload'/row['path']).read_bytes()
  assert len(raw)==row['next']['bytes'] and sha(raw)==row['next']['sha256']
 output=HERE/('WB08-mapping-bootstrap-repair-'+contract['productSourceCommit'][:8]+'.zip')
 assert not output.exists(),'REFUSE_OVERWRITE'
 with zipfile.ZipFile(output,'x',compression=zipfile.ZIP_DEFLATED,compresslevel=9) as archive:
  for member in members:
   path=BUNDLE/member
   assert path.is_relative_to(BUNDLE)
   assert all(not p.is_symlink() and not p.is_junction() for p in (path,*path.parents) if p.exists())
   info=zipfile.ZipInfo('WB08-mapping-bootstrap-repair/'+member,(2026,10,15,0,0,0));info.compress_type=zipfile.ZIP_DEFLATED;info.external_attr=0o100644<<16
   archive.writestr(info,path.read_bytes(),compress_type=zipfile.ZIP_DEFLATED,compresslevel=9)
 with zipfile.ZipFile(output) as archive:
  assert archive.testzip() is None
  assert archive.namelist()==['WB08-mapping-bootstrap-repair/'+m for m in members]
  for member in members:assert archive.read('WB08-mapping-bootstrap-repair/'+member)==(BUNDLE/member).read_bytes()
 raw=output.read_bytes()
 report={'schemaVersion':1,'productSourceCommit':contract['productSourceCommit'],'sourceFinalized':True,'zip':{'name':output.name,'bytes':len(raw),'sha256':sha(raw),'members':len(members)},'contractSha256':sha(contract_raw),'memberByteEqualityVerified':True,'crcVerified':True,'pythonOrNativeChanged':False,'actualTargetRun':False,'functionalAcceptance':False,'distributionAllowed':False,'productionReady':False}
 with (HERE/'package-verification.json').open('x',encoding='utf8',newline='\n') as stream:json.dump(report,stream,ensure_ascii=False,indent=2);stream.write('\n')
 print(json.dumps(report))
if __name__=='__main__':main()
