// Private synthetic file selection only. No Electron import, I/O or OS picker.
import {win32} from 'node:path';
const CREATE={title:'选择发布父目录（将新建 02_Agent脱敏材料）',buttonLabel:'在此创建发布区',properties:['openDirectory','dontAddToRecent']};
const FILES={title:'选择要安全导入的案件材料',buttonLabel:'安全导入',properties:['openFile','multiSelections','dontAddToRecent'],filters:[{name:'支持的案件材料',extensions:['pdf','docx','txt','html','htm']}]};
const isPlain=x=>x!==null&&typeof x==='object'&&(Object.getPrototypeOf(x)===Object.prototype||Object.getPrototypeOf(x)===null);
const exactOptions=(value,expected)=>isPlain(value)&&Object.values(Object.getOwnPropertyDescriptors(value)).every(x=>Object.hasOwn(x,'value'))&&JSON.stringify(Object.keys(value).sort())===JSON.stringify(Object.keys(expected).sort())&&Object.entries(expected).every(([key,field])=>JSON.stringify(value[key])===JSON.stringify(field));
const id=value=>typeof value==='string'&&value.length>0;
const uuid=value=>typeof value==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/iu.test(value);

export function createDialogInterface({getWindow,getIpcRecords,publishParent,selectionPaths,record,onFault}){
 if(typeof getWindow!=='function'||typeof getIpcRecords!=='function'||typeof record!=='function'||typeof onFault!=='function'||!win32.isAbsolute(publishParent??'')||!Array.isArray(selectionPaths)||selectionPaths.length!==4||new Set(selectionPaths).size!==4||!selectionPaths.every(x=>typeof x==='string'&&win32.isAbsolute(x)))throw Error('DIALOG_SELECTION_CONFIGURATION');
 const fixedPaths=[...selectionPaths];let created=false,imported=false,refused=false;
 function coldState(kind){
  const events=getIpcRecords();if(!Array.isArray(events)||events.some(x=>['throw','reject'].includes(x?.kind)))return false;
  const requests=events.filter(x=>x?.kind==='request').map(x=>x.value),replies=events.filter(x=>x?.kind==='reply');
  const allowed=new Set(['status','list-imports','list-routes','create',...(kind==='files'?['import-files']:[])]);
  if(requests.some(x=>!x||x.protocolVersion!==1||!id(x.requestId)||!allowed.has(x.action))||new Set(requests.map(x=>x.requestId)).size!==requests.length)return false;
  if(new Set(replies.map(x=>x.requestId)).size!==replies.length||replies.some(x=>!x.value||x.value.protocolVersion!==1||x.value.ok!==true||x.value.cancelled!==false||x.requestId!==x.value.requestId||!requests.some(r=>r.requestId===x.requestId&&r.action===x.action)||events.indexOf(x)<=events.findIndex(r=>r.kind==='request'&&r.value?.requestId===x.requestId)))return false;
  const creates=requests.filter(x=>x.action==='create'),createReplies=replies.filter(x=>x.action==='create');if(creates.length!==1)return false;
  const createIndex=events.findIndex(x=>x.kind==='request'&&x.value?.requestId===creates[0].requestId),emptyStatusIndex=events.findIndex(x=>x.kind==='reply'&&x.action==='status'&&x.value?.workspace===null);
  if(emptyStatusIndex<0||emptyStatusIndex>=createIndex)return false;
  if(kind==='create')return !created&&!imported&&createReplies.length===0&&replies.every(x=>x.value.workspace===null);
  const imports=requests.filter(x=>x.action==='import-files');if(!created||imported||createReplies.length!==1||createReplies[0].requestId!==creates[0].requestId||!uuid(createReplies[0].value.workspace?.workspaceId)||imports.length!==1||replies.some(x=>x.action==='import-files'))return false;
  if(events.indexOf(createReplies[0])>=events.findIndex(x=>x.kind==='request'&&x.value?.requestId===imports[0].requestId))return false;
  const workspaceId=createReplies[0].value.workspace.workspaceId;
  return replies.every(x=>x.value.workspace===null||x.value.workspace?.workspaceId===workspaceId);
 }
 return function(...args){
  const options=args[1];let reason=null,kind=null;
  if(refused)reason='PREVIOUS_REFUSAL';
  else if(args.length!==2||!getWindow()||args[0]!==getWindow()||!isPlain(options))reason='WINDOW_OPTIONS_OVERLOAD';
  else if(exactOptions(options,CREATE))kind='create';
  else if(exactOptions(options,FILES))kind='files';
  else reason='UNPLANNED_OPTIONS';
  if(!reason&&!coldState(kind))reason='COLD_STATE_OR_CALL_COUNT';
  if(reason){refused=true;record({kind:'unexpected-dialog',reason,title:isPlain(options)&&typeof options.title==='string'?options.title:null});onFault({code:'DIALOG_INTERFACE_REFUSED',reason,unsafeClosure:true});return Promise.reject(Object.assign(Error('DIALOG_INTERFACE_REFUSED:'+reason),{code:'DIALOG_INTERFACE_REFUSED'}));}
  const paths=kind==='create'?[publishParent]:[...fixedPaths];if(kind==='create')created=true;else imported=true;
  record({kind:'file-dialog-selection',dialogKind:kind,title:options.title,properties:[...options.properties],paths:[...paths]});return Promise.resolve({canceled:false,filePaths:paths});
 };
}
