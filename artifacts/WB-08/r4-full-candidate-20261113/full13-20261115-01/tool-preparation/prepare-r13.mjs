import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
const root=process.cwd(), artifact=path.resolve(root,'artifacts/WB-08/r4-full-candidate-20261113/full13-20261115-01/tool-preparation');
const peer=new Set(['audit-current-step03.mjs','test-audit-current-step03.mjs','step03-guard.mjs','test-step03-guard.mjs','step03-readiness.ps1']);
const sha=b=>createHash('sha256').update(b).digest('hex');
const mapped=s=>s.replaceAll('full12-20261115-01','full13-20261115-01').replaceAll('r4-full12','r4-full13').replaceAll('r12-control','r13-control').replaceAll('R12','R13').replaceAll('r12','r13').replaceAll('R4Ui','R13Ui').replaceAll('第12次','第13次').replaceAll('-第12','-第13').replaceAll('round12','round13').replaceAll('round 12','round 13').replaceAll('"round": 12','"round": 13');
const copies=[];
for(const suffix of ['','-review','-preview','-handoff','-control']){
 const oldName=suffix==='-control'?'r12-control':'r4-full12'+suffix,newName=suffix==='-control'?'r13-control':'r4-full13'+suffix;
 const from=path.join(root,'.task-work',oldName),to=path.join(root,'.task-work',newName);
 fs.mkdirSync(to,{recursive:true});
 for(const entry of fs.readdirSync(from,{withFileTypes:true})){
  if(!entry.isFile()||! /\.(?:ps1|mjs|py|json)$/u.test(entry.name)||entry.name.startsWith('test-')||peer.has(entry.name))continue;
  if(!['run-config.json'].includes(entry.name)&&entry.name.endsWith('.json'))continue;
  const dest=path.join(to,entry.name);if(fs.existsSync(dest))throw Error('NO_OVERWRITE '+dest);
  let text=mapped(fs.readFileSync(path.join(from,entry.name),'utf8'));
  // Connection service is intentionally retained; it is not the run scope.
  if(entry.name==='bridge.mjs')text=text.replaceAll('guest-connection-r4-13-20261115','guest-connection-r4-12-20261115');
  fs.writeFileSync(dest,text,{flag:'wx'});copies.push({source:path.relative(root,path.join(from,entry.name)),destination:path.relative(root,dest),sha256:sha(fs.readFileSync(dest))});
 }
}
for(const name of ['load-review.ps1','generate-groups-once.ps1']){
 const source=path.join(root,'tools/wb08/r4-step03/scripts',name),destination=path.join(root,'.task-work/r4-full13-review',name);
 // Only the just-created R13 copy is replaced by the approved corrected source.
 fs.writeFileSync(destination,mapped(fs.readFileSync(source,'utf8')));
 const row=copies.find(x=>path.resolve(root,x.destination)===destination);Object.assign(row,{source:path.relative(root,source),sha256:sha(fs.readFileSync(destination))});
}
fs.writeFileSync(path.join(artifact,'derived-files.json'),JSON.stringify({run:'full13-20261115-01',copies,peerOwnedFilesNotOverwritten:[...peer],businessStarted:false,productStarted:false},null,2)+'\n',{flag:'wx'});
console.log(JSON.stringify({roots:5,files:copies.length,businessStarted:false}));
