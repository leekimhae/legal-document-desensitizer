import {spawn} from 'node:child_process';
import {createHash} from 'node:crypto';
import {win32} from 'node:path';
import {fileURLToPath} from 'node:url';

const ROLES=['ordinary','mineru'];
const LIMIT=1024*1024, CONTROL_MS=15000;
const SCRIPT=fileURLToPath(new URL('./acl-roots.ps1',import.meta.url));
const common=['schema','role','root','kind','sequence','utc','observerTicks','observerFrequency'];
const snapshots=['daclBase64','daclSha256','daclSddl','daclPresent','daclNull','aces'];
function ensure(ok,code){if(!ok)throw Object.assign(Error(code),{code});}
function deferred(){let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b;});promise.catch(()=>{});return {promise,resolve,reject};}
function keys(value,expected){return value&&Object.keys(value).sort().join('|')===[...expected].sort().join('|');}
function checkDecodedAce(ace,bytes){
  // .NET KnownAce encodings: common/callback (0-3, 9-10, 13-14), compound (4), object/callback (5-8, 11-12, 15-16).
  const supportedKnownType=ace.aceType>=0&&ace.aceType<=16;
  if(!supportedKnownType&&ace.sid===null&&ace.accessMask===null)return; // Preserve genuinely unsupported raw encodings only.
  ensure(typeof ace.sid==='string'&&bytes.length>=8&&ace.accessMask===bytes.readInt32LE(4),'ACE_DECODE');
  let offset=ace.aceType===4?12:8;
  if([5,6,7,8,11,12,15,16].includes(ace.aceType)){
    ensure(bytes.length>=12,'ACE_DECODE');const flags=bytes.readUInt32LE(8);
    ensure((flags&~3)===0,'ACE_DECODE');offset=12+((flags&1)?16:0)+((flags&2)?16:0);
  }
  ensure(offset+8<=bytes.length,'ACE_DECODE');const count=bytes[offset+1];
  ensure(bytes[offset]===1&&count<=15&&offset+8+4*count<=bytes.length,'ACE_DECODE');
  let sid='S-1-'+bytes.readUIntBE(offset+2,6);
  for(let i=0;i<count;i++)sid+='-'+bytes.readUInt32LE(offset+8+4*i);
  ensure(ace.sid===sid,'ACE_DECODE');
}
function validateDacl(p){
  ensure(typeof p.daclBase64==='string'&&typeof p.daclSddl==='string'&&typeof p.daclPresent==='boolean'&&typeof p.daclNull==='boolean'&&Array.isArray(p.aces),'DACL_FIELDS');
  const raw=Buffer.from(p.daclBase64,'base64');
  ensure(raw.toString('base64')===p.daclBase64&&createHash('sha256').update(raw).digest('hex')===p.daclSha256,'DACL_HASH');
  if(p.daclNull||!p.daclPresent){ensure(raw.length===0&&p.aces.length===0,'DACL_NULL');return;}
  ensure(raw.length>=8&&raw.readUInt16LE(2)===raw.length&&raw.readUInt16LE(4)===p.aces.length,'DACL_HEADER');
  let offset=8;
  for(const ace of p.aces){
    ensure(keys(ace,['index','aceType','aceFlags','sid','accessMask','rawBase64'])&&ace.index===p.aces.indexOf(ace),'ACE_FIELDS');
    ensure(offset+4<=raw.length,'ACE_SIZE');const size=raw.readUInt16LE(offset+2),bytes=Buffer.from(ace.rawBase64,'base64');
    ensure(size>=4&&offset+size<=raw.length&&bytes.equals(raw.subarray(offset,offset+size))&&bytes.toString('base64')===ace.rawBase64,'ACE_RAW');
    ensure(ace.aceType===bytes[0]&&ace.aceFlags===bytes[1]&&(ace.sid===null||/^S-\d+(?:-\d+)+$/u.test(ace.sid))&&(ace.accessMask===null||Number.isSafeInteger(ace.accessMask)),'ACE_FIELDS');checkDecodedAce(ace,bytes);offset+=size;
  }
  ensure(offset===raw.length,'DACL_TRAILING_BYTES');
}

// Import is inert. No job/SID is requested or derived; this is a separate root-DACL diagnostic.
// Internal injection replaces only OS process/timer boundaries for pure tests.
export function startAclRoots({roots,onPacket,onFault},internal={}){
  ensure(roots&&typeof onPacket==='function'&&typeof onFault==='function','OPTIONS');
  for(const role of ROLES)ensure(typeof roots[role]==='string'&&win32.isAbsolute(roots[role])&&win32.normalize(roots[role])===roots[role]&&win32.dirname(roots[role])!==roots[role],'ROOT_PATH');
  ensure(roots.ordinary.toLowerCase()!==roots.mineru.toLowerCase(),'ROOTS_NOT_INDEPENDENT');
  const start=internal.spawn??spawn,timer=internal.setTimeout??setTimeout,clear=internal.clearTimeout??clearTimeout;
  const ready=deferred(),stopped=deferred(),states=new Map();let failure=null,stopping=false,checkpoint=null,stopTimer=null;
  function fail(code,role){
    if(failure)return;failure=Object.assign(Error(code),{code,role,missingEvidence:true});ready.reject(failure);
    try{onFault({code,role:role??null,missingEvidence:true});}catch{/* Original fault remains authoritative. */}
    requestStop();
  }
  function finish(){
    if(states.size!==2||![...states.values()].every(s=>s.closed))return;
    if(checkpoint)fail('MISSING_CHECKPOINT');if(stopTimer!==null)clear(stopTimer);if(checkpoint)clear(checkpoint.timer);
    if(failure)stopped.reject(failure);else stopped.resolve({roles:[...ROLES],stopped:true});
  }
  function requestStop(){
    if(stopping)return;stopping=true;
    stopTimer=timer(()=>{fail('STOP_TIMEOUT');for(const s of states.values())if(!s.closed)s.child.kill();stopped.reject(failure??Error('STOP_TIMEOUT'));},CONTROL_MS);
    for(const s of states.values()){
      clear(s.readyTimer);if(s.closed)continue;
      try{s.child.stdin.end(JSON.stringify({command:'stop'})+'\n');}catch{fail('STOP_IO',s.role);}
    }
    finish();
  }
  function packet(s,p){
    const snapshot=['baseline','notification','checkpoint','stopped'].includes(p?.kind);
    const extras=p?.kind==='ready'?['baselineSequence']:p?.kind==='notification'?['notificationPath','changeType']:p?.kind==='checkpoint'?['label']:p?.kind==='error'?['code']:[];
    ensure(keys(p,[...common,...(snapshot?snapshots:[]),...extras]),'PACKET_KEYS');
    ensure(p.schema==='acl-roots-v1'&&p.root===roots[s.role]&&p.role===s.role,'PACKET_IDENTITY');
    ensure(Number.isSafeInteger(p.sequence)&&p.sequence===s.sequence+1,'PACKET_SEQUENCE');s.sequence=p.sequence;
    ensure(typeof p.observerTicks==='string'&&/^\d+$/u.test(p.observerTicks)&&BigInt(p.observerTicks)>=s.ticks&&typeof p.observerFrequency==='string'&&/^[1-9]\d*$/u.test(p.observerFrequency),'OBSERVER_CLOCK');
    ensure(s.frequency===null||p.observerFrequency===s.frequency,'OBSERVER_FREQUENCY');s.ticks=BigInt(p.observerTicks);s.frequency=p.observerFrequency;
    ensure(typeof p.utc==='string'&&Number.isFinite(Date.parse(p.utc)),'OBSERVER_UTC');
    if(snapshot)validateDacl(p);
    // Forward unmodified raw packet. Main's capture callback supplies its own hrtime/sequence.
    onPacket(s.role,p);
    if(p.kind==='error'){fail('OBSERVER_ERROR:'+p.code,s.role);return;}
    if(p.kind==='baseline'){ensure(s.phase==='spawned'&&!stopping,'DUPLICATE_OR_LATE_BASELINE');s.phase='baseline';s.baselineSequence=p.sequence;}
    else if(p.kind==='ready'){
      ensure(s.phase==='baseline','BASELINE_OR_DUPLICATE_OR_LATE_READY');ensure(!stopping&&!failure&&p.baselineSequence===s.baselineSequence,'DUPLICATE_OR_LATE_READY');s.phase='ready';clear(s.readyTimer);
      if(states.size===2&&[...states.values()].every(x=>x.phase==='ready'))ready.resolve({roles:[...ROLES],protocol:'acl-roots-v1'});
    }else if(p.kind==='notification'){ensure(['baseline','ready'].includes(s.phase)&&typeof p.notificationPath==='string'&&p.changeType==='Changed','UNEXPECTED_NOTIFICATION');}
    else if(p.kind==='checkpoint'){
      ensure(s.phase==='ready'&&checkpoint&&p.label===checkpoint.label&&!checkpoint.packets.has(s.role),'UNEXPECTED_CHECKPOINT');checkpoint.packets.set(s.role,p);
      if(checkpoint.packets.size===2){clear(checkpoint.timer);checkpoint=null;}
    }else if(p.kind==='stopped'){ensure(stopping&&s.phase!=='stopped','UNEXPECTED_STOPPED');s.phase='stopped';}
    else throw Error('PACKET_KIND');
  }
  const api={ready:ready.promise,checkpoint(label){
    if(failure)return false;
    if(stopping||states.size!==2||![...states.values()].every(s=>s.phase==='ready')){fail('NOT_READY');return false;}
    if(typeof label!=='string'||!/^[A-Za-z0-9._-]{1,96}$/u.test(label)||checkpoint){fail('CHECKPOINT_ARGUMENT');return false;}
    checkpoint={label,packets:new Map(),timer:timer(()=>fail('CHECKPOINT_TIMEOUT'),CONTROL_MS)};
    for(const s of states.values())try{s.child.stdin.write(JSON.stringify({command:'checkpoint',label})+'\n');}catch{fail('CHECKPOINT_IO',s.role);}
    return !failure;
  },stop(){if([...states.values()].some(s=>!['ready','stopped'].includes(s.phase))&&!failure)fail('STOP_BEFORE_READY');requestStop();return stopped.promise;}};
  for(const role of ROLES){
    if(failure)break;
    try{
      const child=start(win32.join(process.env.SystemRoot??'C:\\Windows','System32','WindowsPowerShell','v1.0','powershell.exe'),['-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',SCRIPT,'-InstallRoot',roots[role],'-Role',role],{windowsHide:true,stdio:['pipe','pipe','pipe']});
      const s={role,child,phase:'spawned',sequence:0,ticks:-1n,frequency:null,pending:Buffer.alloc(0),closed:false,readyTimer:null};states.set(role,s);
      child.stdout.on('data',chunk=>{
        if(s.closed)return;
        try{ensure(Buffer.isBuffer(chunk),'STDOUT_TYPE');s.pending=Buffer.concat([s.pending,chunk]);
          for(;;){const index=s.pending.indexOf(10);if(index<0)break;ensure(index<=LIMIT,'STDOUT_LIMIT');const raw=s.pending.subarray(0,index);s.pending=s.pending.subarray(index+1);packet(s,JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(raw)));}
          ensure(s.pending.length<=LIMIT,'STDOUT_LIMIT');
        }catch(e){fail(e.code==='ERR_ENCODING_INVALID_ENCODED_DATA'?'INVALID_PACKET':(e.code??(e.message.match(/^[A-Z_]+$/u)?e.message:'INVALID_PACKET')),role);}
      });
      child.stderr.on('data',()=>fail('OBSERVER_STDERR',role));child.stdin.on('error',()=>fail('OBSERVER_STDIN',role));child.on('error',()=>fail('OBSERVER_PROCESS_ERROR',role));
      child.on('close',(code,signal)=>{s.closed=true;clear(s.readyTimer);if(!stopping||s.phase!=='stopped'||code!==0||signal!==null||s.pending.length)fail('UNEXPECTED_CLOSE',role);finish();});
      ensure(Number.isSafeInteger(child.pid)&&child.pid>0,'OBSERVER_PID');s.readyTimer=timer(()=>fail('READY_TIMEOUT',role),CONTROL_MS);
    }catch{fail('OBSERVER_SPAWN',role);}
  }
  return api;
}



