import {spawn} from 'node:child_process';
import {join,resolve} from 'node:path';
/** Bounded synthetic OS probe. The PowerShell harness restricts all paths to
 * this repository's .t02.3-smoke-* roots and returns booleans only. */
export function pathAclHarness(){
 const executable=join(process.env.SystemRoot??'C:\\Windows','System32/WindowsPowerShell/v1.0/powershell.exe');
 const child=spawn(executable,['-NoProfile','-ExecutionPolicy','Bypass','-File',resolve('tools/windows/path-acl-harness.ps1')],{windowsHide:true,stdio:'pipe'});
 let buffer='',pending,exited=false;
 const finish=(error,value)=>{if(!pending)return;const current=pending;pending=undefined;clearTimeout(current.timer);
  if(error)current.reject(error);else current.resolve(value);};
 child.stdout.setEncoding('utf8');child.stdout.on('data',chunk=>{buffer+=chunk;
  if(buffer.length>65536){finish(Error('Harness output limit'));child.stdin.end();return;}
  const end=buffer.indexOf('\n');if(end<0)return;const line=buffer.slice(0,end);buffer=buffer.slice(end+1);
  try{const result=JSON.parse(line);if(!result.ok)throw Error(`Harness failed: ${result.code} at ${result.stage}: ${result.detail??''}`);finish(null,result);}
  catch(error){finish(error);}});
 child.stderr.on('data',()=>finish(Error('Harness stderr')));child.on('error',()=>finish(Error('Harness unavailable')));
 child.on('exit',()=>{exited=true;finish(Error('Harness exited'));});
 return {request(data){if(pending||exited)throw Error('Harness state');return new Promise((resolve,reject)=>{
  pending={resolve,reject,timer:setTimeout(()=>{finish(Error('Harness timeout'));child.stdin.end();},35000)};
  child.stdin.write(JSON.stringify(data)+'\n');});},
 async end(){child.stdin.end();if(!exited)await new Promise((resolve,reject)=>{const timer=setTimeout(()=>{
  child.kill();reject(Error('Harness cleanup timeout'));},35000);child.once('exit',()=>{clearTimeout(timer);resolve();});});}};
}
