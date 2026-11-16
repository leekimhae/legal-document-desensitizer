import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {preflightTable} from '../r4-host/planning.mjs';
const RUN='step03-chain-20261116-01',WORKSPACE='ad1f03b6-77b0-4e0e-b9db-6cb4fba95176';
const FIXED02='03a617665c8fdabbdc8e243107987910c4fed944c7b92c2a382f574014fa39b9';
const TOOL='C:\\Users\\Public\\Documents\\WB08-Acceptance\\tool-checks\\'+RUN+'\\step03-tools';
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const json=value=>Buffer.from(JSON.stringify(value,null,2)+'\n');
const q=value=>"'"+value.replaceAll("'","''")+"'";
const write=(file,bytes)=>{fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,bytes,{flag:'wx'});};
const namespace=text=>text.replaceAll('R12','R16').replaceAll('R4Ui','R16Ui').replace(/([A-Za-z]+)-R4(?=[A-Z])/gu,'$1-R16');
export function validateRecoveryFacts({bindingBytes,receiptBytes,intentBytes}){
 const binding=JSON.parse(bindingBytes),receipt=JSON.parse(receiptBytes),intent=JSON.parse(intentBytes);
 assert.equal(binding.kind,'R4_GROUP_PREPARATION_RECOVERY');assert.equal(binding.workspaceId,WORKSPACE);
 assert.equal(binding.readReceipt.path,TOOL+'\\bridge-chain-load-review.json');assert.equal(binding.readIntent.path,TOOL+'\\step03-review-data-read.intent.json');
 assert.equal(sha(receiptBytes),binding.readReceipt.sha256,'RECOVERY_RECEIPT_SHA');assert.equal(sha(intentBytes),binding.readIntent.sha256,'RECOVERY_INTENT_SHA');
 assert.equal(receipt.success,true);assert.equal(receipt.identity,'DESKTOP-NTBK127\\小李');assert.equal(receipt.elevated,false);assert.equal(receipt.session,1);assert.equal(receipt.output.length,1);
 const row=receipt.output[0];assert.equal(row.status,'BLOCKED');assert.equal(row.phase,'group-preparation');assert.equal(row.workspaceId,WORKSPACE);assert.equal(row.target,'生成初始跨文件分组');assert.equal(row.submitted,false);
 assert.equal(row.readIntent.status,'INVOKED');assert.equal(row.readIntent.submitted,true);assert.equal(row.readIntent.actionId,'step03-review-data-read');assert.equal(row.readIntent.control,'读取本案复核数据');assert.equal(row.readIntent.workspaceId,WORKSPACE);assert.deepEqual(row.readIntent.intent,intent);assert.equal(intent.workspaceId,WORKSPACE);
 return {binding,receipt,intent};
}
export function prepareGroupRecovery({repo=fileURLToPath(new URL('../../../',import.meta.url)),previousRoot,workRoot,artifactRoot,canonicalRoot}={}){
 repo=path.resolve(repo);previousRoot=path.resolve(previousRoot??path.join(repo,'.task-work/'+RUN+'-fixed02'));workRoot=path.resolve(workRoot??path.join(repo,'.task-work/'+RUN+'-fixed03'));artifactRoot=path.resolve(artifactRoot??path.join(repo,'artifacts/WB-08/step03-chain-20261116/check-01/fixed-revision-03'));canonicalRoot=path.resolve(canonicalRoot??path.join(repo,'tools/wb08/r4-step03/scripts'));
 if(fs.existsSync(workRoot)||fs.existsSync(artifactRoot))throw Error('FRESH_GROUP_RECOVERY_ROOT_REQUIRED');
 const previous=preflightTable(previousRoot),binding=JSON.parse(fs.readFileSync(path.join(previousRoot,'binding.json')));assert.equal(previous.table.run,RUN);assert.equal(previous.tableSha256,FIXED02);
 const originalFiles={binding:'step03-group-recovery-binding.json',receipt:'bridge-chain-load-review.json',intent:'step03-review-data-read.intent.json',currentScanProof:'step03-current-scan-valid.json'},original={};
 for(const [key,name]of Object.entries(originalFiles))original[key]={file:path.join(binding.base,name),bytes:fs.readFileSync(path.join(binding.base,name))};
 const facts=validateRecoveryFacts({bindingBytes:original.binding.bytes,receiptBytes:original.receipt.bytes,intentBytes:original.intent.bytes});
 const oldReadPin=previous.table.inventory.find(row=>row.file==='checked/load-review.ps1');assert.equal(facts.receipt.expectedRemoteSha256,oldReadPin.sha256);assert.equal(facts.receipt.remoteSha256,oldReadPin.sha256);
 const proof=JSON.parse(original.currentScanProof.bytes);assert.equal(proof.run,RUN);assert.equal(proof.workspaceId,WORKSPACE);assert.equal(proof.valid,true);assert.equal(proof.sourceBindings.length,1);
 const copies=new Map(),inventory=previous.table.inventory.map(row=>{if(!path.isAbsolute(row.file))copies.set(row.file,fs.readFileSync(path.join(previousRoot,row.file)));return{...row,classification:['CHECKED_ENTRYPOINT','OPERATIONAL_ENTRYPOINT'].includes(row.classification)?'FIXED02_ANCHOR_ONLY':row.classification};});
 const add=(file,bytes,classification,reason)=>{assert(!inventory.some(row=>row.file===file));copies.set(file,bytes);inventory.push({file,bytes:bytes.length,sha256:sha(bytes),classification,reason});};
 const canonical=[];for(const name of ['group-preparation.ps1','prepare-groups-only.ps1','generate-groups-once.ps1']){const file=path.join(canonicalRoot,name),bytes=fs.readFileSync(file);canonical.push({file,name,bytes:bytes.length,sha256:sha(bytes)});add('canonical/'+name+'.frozen.txt',bytes,'FROZEN_RECOVERY_SOURCE','Exact new canonical source bytes before SPECIAL R12-to-R16 namespace adaptation; not dispatchable.');}
 const helperName='special-group-preparation-recovery.ps1';const helper=Buffer.from(namespace(copies.get('canonical/group-preparation.ps1.frozen.txt').toString('utf8')));add('attachments/'+helperName,helper,'PREPARATION_ATTACHMENT','New uniquely named definitions, no read/scan/group Invoke; original fixed02 helpers remain unchanged.');
 add('attachments/step03-group-recovery-binding.json',original.binding.bytes,'PREPARATION_ATTACHMENT','Exact original BLOCKED-after-INVOKED receipt and raw199B intent path/SHA binding.');
 for(const [key,row]of Object.entries(original)){if(!inventory.some(item=>item.file===row.file))inventory.push({file:row.file,bytes:row.bytes.length,sha256:sha(row.bytes),classification:'FROZEN_RECOVERY_FACT',reason:'Original host raw '+key+' evidence; no synthesized receipt or intent.'});}
 const manifestPin=inventory.find(row=>row.file==='source/manifest.json'),checkerPin=inventory.find(row=>row.file==='source/verify-dependencies.ps1');
 const gate="$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue';function Read-SpecialRecoveryPinned([string]$Name,[int]$Size,[string]$Sha){$p=Join-Path $RunDir $Name;$i=Get-Item -LiteralPath $p -Force -ErrorAction Stop;if($i.PSIsContainer-or($i.Attributes-band[IO.FileAttributes]::ReparsePoint)){throw 'SPECIAL_RECOVERY_NOT_PLAIN'};$b=[IO.File]::ReadAllBytes($p);$h=[Security.Cryptography.SHA256]::Create();try{$a=([BitConverter]::ToString($h.ComputeHash($b))).Replace('-','').ToLowerInvariant()}finally{$h.Dispose()};if($b.Length-ne$Size-or$a-cne$Sha){throw ('SPECIAL_RECOVERY_ATTACHMENT_CHANGED '+$Name)};return ,$b};\n"+
  '$null=Read-SpecialRecoveryPinned '+q('manifest.json')+' '+manifestPin.bytes+' '+q(manifestPin.sha256)+';\n'+
  '$checker=Read-SpecialRecoveryPinned '+q('verify-dependencies.ps1')+' '+checkerPin.bytes+' '+q(checkerPin.sha256)+';\n'+
  "$checked=@(& ([scriptblock]::Create([Text.Encoding]::UTF8.GetString($checker))) -ToolRoot $RunDir -ManifestPath (Join-Path $RunDir 'manifest.json') -EntryFile 'generate-groups-once.ps1');if($checked.Count-ne1-or$checked[0].status-cne'DEPENDENCIES_PASS'){throw 'FIXED02_DEPENDENCIES_REQUIRED'};\n"+
  '$null=Read-SpecialRecoveryPinned '+q(helperName)+' '+helper.length+' '+q(sha(helper))+';\n'+
  '$null=Read-SpecialRecoveryPinned '+q('step03-group-recovery-binding.json')+' '+original.binding.bytes.length+' '+q(sha(original.binding.bytes))+';\n'+
  '$null=Read-SpecialRecoveryPinned '+q('step03-current-scan-valid.json')+' '+original.currentScanProof.bytes.length+' '+q(sha(original.currentScanProof.bytes))+';\n';
 const calls=[];
 for(const [name,id]of [['prepare-groups-only.ps1','chain-prepare-groups-recovery'],['generate-groups-once.ps1','chain-generate-groups-recovery']]){
  let leaf=namespace(copies.get('canonical/'+name+'.frozen.txt').toString('utf8'));
  assert(leaf.includes("(Join-Path $RunDir 'group-preparation.ps1')"),'RECOVERY_HELPER_LOAD_REQUIRED');leaf=leaf.replaceAll("(Join-Path $RunDir 'group-preparation.ps1')","(Join-Path $RunDir '"+helperName+"')");
  const bytes=Buffer.from(gate+'& ([scriptblock]::Create('+q(leaf)+'))\n');add('recovery/'+name,bytes,'OPERATIONAL_ENTRYPOINT',name==='prepare-groups-only.ps1'?'Only previously failed preparation; no navigation/read/scan/group submission.':'Only initial grouping once using honest recovery producer and original read proof; never old generate.');
  calls.push({id,mode:'ui',label:id,file:'recovery/'+name,extras:['attachments/'+helperName,'attachments/step03-group-recovery-binding.json']});
 }
 calls.push(...calls.map(row=>({id:'fetch-'+row.id,mode:'fetch',label:'bridge-'+row.label+'.json',extras:[]})));
 const sourceManifest={schemaVersion:1,run:RUN,phase:'FAILED_GROUP_PREPARATION_ONLY_FIXED03',originalFixed02TableSha256:previous.tableSha256,originalFixed02SourceManifestSha256:previous.table.sourceManifestSha256,canonical,originalEvidence:Object.fromEntries(Object.entries(original).map(([key,row])=>[key,{file:row.file,bytes:row.bytes.length,sha256:sha(row.bytes)}])),inventory};
 const sourceBytes=json(sourceManifest),table={schemaVersion:1,executionScope:'SPECIAL_ONE_TXT_CHAIN',run:RUN,phase:sourceManifest.phase,expectedMaterialCount:1,fullR4Allowed:false,sourceManifestSha256:sha(sourceBytes),startupAnchor:previous.table.startupAnchor,originalFixed02TableSha256:FIXED02,inventory,calls,readbacks:[]};
 const tableBytes=json(table);for(const [file,bytes]of copies)write(path.join(workRoot,file),bytes);write(path.join(workRoot,'call-table.json'),tableBytes);write(path.join(workRoot,'binding.json'),json({...binding,authorization:'HOST_ONLY',callTableSha256:sha(tableBytes),sourceManifestSha256:sha(sourceBytes)}));write(path.join(artifactRoot,'source-manifest.json'),sourceBytes);write(path.join(artifactRoot,'call-table.json'),tableBytes);
 const report=preflightTable(workRoot),result={status:'PREPARED_NOT_EXECUTED',workRoot,artifactRoot,run:RUN,phase:table.phase,files:report.files,calls:report.calls,stagedCalls:report.stagedCalls,tableSha256:report.tableSha256,sourceManifestSha256:sha(sourceBytes),originalFixed02TableSha256:FIXED02,originalReadReceiptSha256:sha(original.receipt.bytes),originalReadIntentSha256:sha(original.intent.bytes),recoveryBindingSha256:sha(original.binding.bytes),noRestart:true,noReadScanNavigationReplay:true,oldFixed02BytesUnchanged:true,vmActions:0};
 write(path.join(artifactRoot,'preparation.json'),json(result));return result;
}
if(process.argv[1]&&fs.existsSync(process.argv[1])&&fs.realpathSync(process.argv[1])===fs.realpathSync(fileURLToPath(import.meta.url))){if(process.argv.length!==2)throw Error('NO_ARGUMENTS');console.log(JSON.stringify(prepareGroupRecovery()));}
