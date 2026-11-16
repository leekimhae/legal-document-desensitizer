import fs from 'node:fs';
import path from 'node:path';
import {createHash,randomUUID} from 'node:crypto';

const modes=new Set(['ui','admin','upload','fetch','init']);
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/u;
export const sha256=bytes=>createHash('sha256').update(bytes).digest('hex');
export function parseInvocation(args){
 const [mode,label,file,...extras]=args;
 if(!modes.has(mode))throw Error('MODE');
 const rule=mode==='fetch'?/^[a-z0-9-]+(?:\.(?:png|json|zip|wer|xml|dmp|txt))?$/u:/^[a-z0-9-]+$/u;
 if(typeof label!=='string'||label.length>96||!rule.test(label))throw Error('LABEL');
 if(mode==='init'&&(file!==undefined||extras.length))throw Error('ARGUMENTS_INIT');
 if(mode!=='init'&&mode!=='fetch'&&(!file||typeof file!=='string'))throw Error('FILE_REQUIRED');
 if(['fetch','upload'].includes(mode)&&extras.length)throw Error('ARGUMENTS_EXTRAS');
 if(extras.some(f=>typeof f!=='string'||!f))throw Error('EXTRA_FILE_REQUIRED');
 return {mode,label,file,extras};
}
function safeBasename(file){
 const name=path.win32.basename(file);
 if(!name||/[<>:"/\\|?*]/u.test(name)||[...name].some(char=>char.charCodeAt(0)<32)||/[. ]$/u.test(name)||/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/iu.test(name))throw Error('STAGED_NAME_INVALID '+name);
 return name;
}
export function planNames(invocation,token=randomUUID()){
 if(!uuid.test(token))throw Error('TOKEN_FORMAT');
 const {mode,label,file}=invocation;
 const actionName=['ui','admin'].includes(mode)?'action-'+label+'-'+token+'.ps1':null;
 const receiptName='bridge-'+label+'.json';
 const seen=new Set(actionName?[actionName.toLowerCase()]:[]);
 const extras=invocation.extras.map(file=>{
  const name=safeBasename(file),key=name.toLowerCase();
  // Reserve the actual UUID namespace too, so an extra cannot collide with a future token.
  const reserved=key.startsWith('action-'+label+'-')&&uuid.test(key.slice(('action-'+label+'-').length,-4))&&key.endsWith('.ps1');
  if(seen.has(key)||reserved||/^transport-[a-f0-9-]{36}-[12]\.ps1$/iu.test(name))throw Error('STAGED_NAME_COLLISION '+name);
  seen.add(key);return {file,name};
 });
 return {mode,label,file,token,actionName,receiptName,extras,transportNames:[1,2].map(n=>'transport-'+token+'-'+n+'.ps1')};
}
export function parseCli(args,defaultRoot){
 let root=defaultRoot,dryRun=false,preflight=false;const positional=[];
 for(let i=0;i<args.length;i++){
  if(args[i]==='--root'){if(!args[++i])throw Error('ROOT_REQUIRED');root=path.resolve(args[i]);}
  else if(args[i]==='--dry-run')dryRun=true;
  else if(args[i]==='--preflight')preflight=true;
  else if(args[i].startsWith('--'))throw Error('OPTION '+args[i]);
  else positional.push(args[i]);
 }
 return {root,dryRun,preflight,positional};
}
const absolute=(root,file)=>path.resolve(root,file);
function readbackRule(row){
 const tokens={'time6-or-uuid32':'(?:[0-9]{6}|[a-f0-9]{32})','utc7':'[0-9]{8}t[0-9]{13}z','uuid32':'[a-f0-9]{32}'};
 if(!row.id||!/^[-a-z0-9]+$/u.test(row.prefix)||!['.png','.json','.zip'].includes(row.suffix)||!tokens[row.tokenKind])throw Error('READBACK_TEMPLATE');
 return new RegExp('^'+row.prefix+tokens[row.tokenKind]+row.suffix.replace('.','\\.')+'$','u');
}
export function preflightTable(root){
 const bytes=fs.readFileSync(path.join(root,'call-table.json'));
 const table=JSON.parse(bytes);
 if(table.schemaVersion!==1||!Array.isArray(table.calls)||!table.calls.length||!Array.isArray(table.inventory)||!table.inventory.length)throw Error('CALL_TABLE_SCHEMA');
 const keys=new Set(),ids=new Set();
 const plans=table.calls.map(row=>{
  if(!row.id||ids.has(row.id))throw Error('CALL_ID_DUPLICATE');ids.add(row.id);
  if(!Array.isArray(row.extras))throw Error('CALL_EXTRAS');
  const invocation=parseInvocation([row.mode,row.label,...(row.file===undefined?[]:[row.file]),...row.extras]);
  const key=row.mode+'/'+row.label;if(keys.has(key))throw Error('CALL_DUPLICATE '+key);keys.add(key);
  if(row.remoteName!==undefined&&(row.mode!=='fetch'||safeBasename(row.remoteName)!==row.remoteName))throw Error('REMOTE_NAME_INVALID');
  if(row.fromReceipt&&(row.mode!=='fetch'||!['collection-zip','collection-report'].includes(row.fromReceipt.kind)))throw Error('READBACK_RECEIPT_SCHEMA');
  return {id:row.id,...planNames(invocation),...(row.remoteName?{remoteName:row.remoteName}:{}),...(row.fromReceipt?{fromReceipt:row.fromReceipt}:{})};
 });
 const inventory=new Map();
 for(const item of table.inventory){
  if(typeof item.file!=='string'||!item.classification||!item.reason)throw Error('INVENTORY_SCHEMA');
  const full=absolute(root,item.file),key=full.toLowerCase();
  if(inventory.has(key))throw Error('INVENTORY_DUPLICATE '+item.file);
  const data=fs.readFileSync(full);
  if(data.length!==item.bytes||sha256(data)!==item.sha256)throw Error('INVENTORY_SHA256 '+item.file);
  inventory.set(key,item);
 }
 for(const plan of plans){
  if(plan.fromReceipt&&!table.calls.some(row=>row.id===plan.fromReceipt.callId&&['ui','admin'].includes(row.mode)))throw Error('READBACK_RECEIPT_CALL_MISSING');
  for(const file of [...(plan.mode==='fetch'?[]:[plan.file]),...plan.extras.map(e=>e.file)].filter(Boolean)){
   const item=inventory.get(absolute(root,file).toLowerCase());
   if(!item)throw Error('CALL_FILE_NOT_IN_INVENTORY '+file);
   if(file===plan.file&&!['OPERATIONAL_ENTRYPOINT','CHECKED_ENTRYPOINT','PREPARATION_ATTACHMENT'].includes(item.classification))throw Error('CALL_FILE_NOT_EXECUTABLE '+file);
  }
 }
 const callable=new Set(plans.filter(plan=>plan.file&&plan.mode!=='fetch').map(plan=>absolute(root,plan.file).toLowerCase()));
 for(const [full,item] of inventory){
  if(['OPERATIONAL_ENTRYPOINT','CHECKED_ENTRYPOINT'].includes(item.classification)&&!callable.has(full))throw Error('CALL_TABLE_INCOMPLETE '+item.file);
 }
 const readbacks=table.readbacks??[];
 for(const row of readbacks){if(ids.has(row.id))throw Error('CALL_ID_DUPLICATE');ids.add(row.id);readbackRule(row);}
 return {status:'PREFLIGHT_PASS',tableSha256:sha256(bytes),calls:plans.length,stagedCalls:plans.filter(plan=>['ui','admin','upload'].includes(plan.mode)).length,readbackTemplates:readbacks.length,files:inventory.size,plans,table};
}
export function selectCall(report,invocation,root,token){
 const same=(a,b)=>a===undefined?b===undefined:typeof b==='string'&&[absolute(root,b),path.resolve(b)].some(file=>absolute(root,a).toLowerCase()===file.toLowerCase());
 const row=report.table.calls.find(row=>row.mode===invocation.mode&&row.label===invocation.label&&same(row.file,invocation.file)&&row.extras.length===invocation.extras.length&&row.extras.every((e,i)=>same(e,invocation.extras[i])));
 if(!row){
  const readback=invocation.mode==='fetch'&&invocation.file===undefined&&!invocation.extras.length&&(report.table.readbacks??[]).find(row=>readbackRule(row).test(invocation.label));
  if(readback)return {id:readback.id,...planNames(invocation,token)};
  throw Error('CALL_NOT_LISTED '+invocation.mode+'/'+invocation.label);
 }
 // CLI accepts the original project-relative arguments; staging uses the inventoried paths.
 const fromReceipt=row.fromReceipt?{...row.fromReceipt,label:report.table.calls.find(call=>call.id===row.fromReceipt.callId).label}:undefined;
 return {id:row.id,...planNames({mode:row.mode,label:row.label,file:row.file,extras:row.extras},token),...(row.remoteName?{remoteName:row.remoteName}:{}),...(fromReceipt?{fromReceipt}:{})};
}
export function prepare(root,args){
 const invocation=parseInvocation(args),plan=planNames(invocation);
 const report=preflightTable(root);
 const selected=selectCall(report,invocation,root,plan.token);
 return {report,plan:selected};
}
export function readLiveBinding(root,report){
 const binding=JSON.parse(fs.readFileSync(path.join(root,'binding.json'),'utf8'));
 if(binding.authorization!=='ROUND_APPROVED')throw Error('HOST_ONLY: new user approval and new round bindings required');
 const table=report?.table;
 if(!table||table.executionScope!=='ROUND_BOUND')throw Error('ROUND_TABLE_NOT_BOUND: host repair sources cannot execute');
 if(!Number.isInteger(binding.round)||binding.round<=15||binding.round!==table.round||binding.run!==table.run||!binding.run.startsWith('full'+binding.round+'-')||binding.callTableSha256!==report.tableSha256||!/^[a-f0-9]{64}$/u.test(table.sourceManifestSha256??'')||binding.sourceManifestSha256!==table.sourceManifestSha256)throw Error('ROUND_BINDING_MISMATCH');
 if(!binding.base||!binding.startOnce||!binding.session||!binding.guestRoot||!binding.install||!binding.bundle)throw Error('LIVE_BINDING_INVALID');
 return binding;
}
