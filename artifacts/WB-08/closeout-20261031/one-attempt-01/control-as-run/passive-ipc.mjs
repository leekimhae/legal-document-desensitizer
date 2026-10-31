// Private passive observers. No Electron import, process creation, timers or I/O on import.
export function observeIpc(ipc,record){
 const original=ipc.handle;
 const note=value=>{try{record(value);}catch{/* Observation cannot replace product behavior. */}};
 ipc.handle=function(channel,handler,...rest){
  if(channel!=='case-redactor:workspace:v1')return original.call(this,channel,handler,...rest);
  return original.call(this,channel,function(...args){
   const request=args[1];note({kind:'request',value:request});let result;
   try{result=Reflect.apply(handler,this,args);}catch(error){note({kind:'throw',requestId:request?.requestId,error:String(error?.message??error)});throw error;}
   if(result instanceof Promise)result.then(value=>note({kind:'reply',requestId:request?.requestId,action:request?.action,value}),error=>note({kind:'reject',requestId:request?.requestId,action:request?.action,error:String(error?.message??error)}));
   else note({kind:'reply',requestId:request?.requestId,action:request?.action,value:result});
   return result;
  },...rest);
 };
 return ()=>{ipc.handle=original;};
}
export function createRawObserverTee(originalSpawn,maxBytes=32*1024*1024){
 const streams=[];let retainedBytes=0,complete=true;
 return {spawn:function(...args){
  const child=Reflect.apply(originalSpawn,this,args),entry={pid:child.pid,stdout:[],stderr:[]};streams.push(entry);
  for(const name of ['stdout','stderr']){
   const pipe=child[name];if(!pipe){complete=false;continue;}const emit=pipe.emit;
   pipe.emit=function(event,...values){
    if(event==='data')try{const bytes=Buffer.from(values[0]);if(retainedBytes+bytes.length>maxBytes)complete=false;else{entry[name].push(bytes);retainedBytes+=bytes.length;}}catch{complete=false;}
    return Reflect.apply(emit,this,[event,...values]);
   };
  }
  return child;
 },snapshot(){return {complete,retainedBytes,streams:streams.map(s=>({pid:s.pid,stdoutBase64:Buffer.concat(s.stdout).toString('base64'),stderrBase64:Buffer.concat(s.stderr).toString('base64')}))};}};
}
