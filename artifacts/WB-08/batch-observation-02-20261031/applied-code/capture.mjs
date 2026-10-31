// Passive diagnostic capture. All persistence belongs to the caller after the run.
import { win32 } from 'node:path';
const MAX_FRAME = 1048576; // Existing collector: uint32 big endian, 1..1048576 UTF-8 JSON bytes.
export function createCapture({nativePrograms, clock = () => process.hrtime.bigint(), maxEvents = 20000, maxBytes = 16777216} = {}) {
  if (!Number.isSafeInteger(maxEvents) || maxEvents < 1 || !Number.isSafeInteger(maxBytes) || maxBytes < 1) throw new TypeError('Positive capture limits required');
  if (typeof clock !== 'function') throw new TypeError('clock must be a function returning bigint');
  const programs = new Map();
  if(!nativePrograms || typeof nativePrograms!=='object' || Array.isArray(nativePrograms))throw new TypeError('nativePrograms must map roles to paths');
  const entries = Object.entries(nativePrograms);
  const key = path => win32.normalize(path).toLowerCase();
  for (const [role,path] of entries) {
    if (!['ordinary','mineru'].includes(role) || typeof path !== 'string' || !win32.isAbsolute(path)) throw new TypeError('Verified absolute native path and ordinary/mineru role required');
    if (programs.has(key(path))) throw new TypeError('Native paths must be unique');
    programs.set(key(path),role);
  }
  const events = [], faults = Object.create(null), instrumented = new WeakSet();
  let sequence=0, transportSequence=0, previousNs=null, eventBytes=0, pendingBytes=0, disabled=false;
  let overheadCalls=0, overheadTotal=0n, overheadMax=0n;
  function fault(code) { faults[code]=(faults[code] ?? 0)+1; }
  function capacity() { fault('capacity'); disabled=true; }
  // Scope catches ONLY diagnostics, never the original spawn/write/emit invocation.
  function measure(fn) {
    const start=process.hrtime.bigint();
    try { return fn(); } catch { fault('observation'); }
    finally { const elapsed=process.hrtime.bigint()-start;overheadCalls++;overheadTotal+=elapsed;if(elapsed>overheadMax)overheadMax=elapsed; }
  }
  function observe(fn) { return measure(() => { if(!disabled)return fn(); }); }
  function record(kind, identity, packet, writeCallSequence) {
    const monotonicNs=clock();
    if (typeof monotonicNs!=='bigint' || monotonicNs<0n || previousNs!==null && monotonicNs<previousNs) { fault('clock');return; }
    previousNs=monotonicNs;
    const event={sequence:++sequence,monotonicNs:String(monotonicNs),kind,...identity};
    if (packet!==undefined) { event.packet=packet;if(typeof packet?.jobId==='string')event.jobId=packet.jobId; }
    if(writeCallSequence!==undefined)event.writeCallSequence=writeCallSequence;
    const serialized=JSON.stringify(event), size=Buffer.byteLength(serialized);
    if(events.length>=maxEvents || eventBytes+pendingBytes+size>maxBytes){capacity();return;}
    events.push(JSON.parse(serialized));eventBytes+=size;
    return event.sequence;
  }
  function decoder(identity, kind) {
    let pending=Buffer.alloc(0), broken=false;
    function clear() { pendingBytes-=pending.length;pending=Buffer.alloc(0); }
    return {
      invalidate(code='write-threw') { clear();broken=true;fault(code); },
      feed(chunk,writeCallSequence) {
        if(broken || disabled)return;
        if(!Buffer.isBuffer(chunk) && !(chunk instanceof Uint8Array)){fault('chunk-type');clear();broken=true;return;}
        // No arbitrarily large retained input. A chunk can contain many complete frames;
        // consume it incrementally so memory is bounded by one protocol frame.
        let offset=0;
        while(offset<chunk.length && !disabled && !broken) {
          let needed=4-pending.length;
          if(pending.length>=4){const size=pending.readUInt32BE();if(size<1||size>MAX_FRAME){fault('frame-length');clear();broken=true;break;}needed=4+size-pending.length;}
          const take=Math.min(needed,chunk.length-offset);
          if(eventBytes+pendingBytes+take>maxBytes){capacity();clear();break;}
          pending=Buffer.concat([pending,chunk.subarray(offset,offset+take)]);pendingBytes+=take;offset+=take;
          if(pending.length<4)continue;
          const size=pending.readUInt32BE();
          if(size<1||size>MAX_FRAME){fault('frame-length');clear();broken=true;break;}
          if(pending.length<4+size)continue;
          const body=pending.subarray(4);clear();
          // SEN1 is a production binary secret frame, never an observable command.
          if(kind==='command-accepted' && body.length>=4 && body.subarray(0,4).equals(Buffer.from('SEN1'))) {
            if(body.length<17 || body.readUInt32BE(12)!==body.length-16 || body.length-16>4096)fault('secret-frame');
            body.fill(0);continue;
          }
          let packet;
          try { packet=JSON.parse(body.toString('utf8')); } catch { fault('frame-json');continue; }
          if(!packet || typeof packet!=='object' || Array.isArray(packet)){fault('frame-packet');continue;}
          record(kind,identity,packet,writeCallSequence);
        }
      },
      close() {if(pending.length)fault('frame-truncated');clear();}
    };
  }
  function instrument(child,role) {
    if(!child || instrumented.has(child))return;
    instrumented.add(child);
    const identity={role,transportId:`native-${++transportSequence}`,pid:child.pid ?? null};
    record('spawn',identity);
    const input=decoder(identity,'command-accepted'), output=decoder(identity,'stdout-frame');
    if(child.stdin && typeof child.stdin.write==='function') {
      const originalWrite=child.stdin.write;
      let writeDepth=0;
      child.stdin.write=function(...args) {
        // Callback reentrancy can complete a later write before this one returns.
        // Conservatively invalidate input evidence; never queue or delay product I/O.
        if(writeDepth>0)observe(()=>input.invalidate('reentrant-write'));
        writeDepth++;
        let callSequence,copy;
        observe(()=>{
          callSequence=record('stdin-write-call',identity,{byteLength:typeof args[0]==='string'?Buffer.byteLength(args[0],typeof args[1]==='string'?args[1]:'utf8'):args[0]?.byteLength ?? null});
          const chunk=args[0];
          if(Buffer.isBuffer(chunk)||chunk instanceof Uint8Array) {
            if(eventBytes+pendingBytes+chunk.byteLength>maxBytes){capacity();return;}
            copy=Buffer.from(chunk);
          } else if(typeof chunk==='string') {
            if(eventBytes+pendingBytes+Buffer.byteLength(chunk,typeof args[1]==='string'?args[1]:'utf8')>maxBytes){capacity();return;}
            copy=Buffer.from(chunk,typeof args[1]==='string'?args[1]:'utf8');
          } else fault('write-chunk-type');
        });
        let result;
        try { result=Reflect.apply(originalWrite,this,args); }
        catch(error) {observe(()=>{record('stdin-write-return',identity,{threw:true},callSequence);input.invalidate();});if(copy)measure(()=>copy.fill(0));writeDepth--;throw error;}
        observe(()=>{record('stdin-write-return',identity,{returnValue:result},callSequence);if(copy)input.feed(copy,callSequence);});
        if(copy)measure(()=>copy.fill(0));
        writeDepth--;
        return result;
      };
    } else fault('missing-stdin');
    // Wrapping emit, rather than adding a data listener, preserves flowing mode,
    // existing listener ordering, Buffer identity, error events and original return.
    if(child.stdout && typeof child.stdout.emit==='function') {
      const originalEmit=child.stdout.emit;
      child.stdout.emit=function(...args) { if(args[0]==='data')observe(()=>output.feed(args[1]));return Reflect.apply(originalEmit,this,args); };
    } else fault('missing-stdout');
    if(typeof child.emit==='function') {
      const originalEmit=child.emit;
      child.emit=function(...args) {if(args[0]==='close')observe(()=>{record('host-close',identity,{exitCode:args[1] ?? null,signal:args[2] ?? null});input.close();output.close();});return Reflect.apply(originalEmit,this,args);};
    }
  }
  return {
    wrapSpawn(originalSpawn) {
      if(typeof originalSpawn!=='function')throw new TypeError('originalSpawn must be a function');
      return function(...args) {
        const child=Reflect.apply(originalSpawn,this,args);
        observe(()=>{const role=typeof args[0]==='string'?programs.get(key(args[0])):undefined;if(role)instrument(child,role);});
        return child;
      };
    },
    recordObserver(role,packet) { observe(()=>record('observer-frame',{role,transportId:`observer-${role}`,pid:null},packet)); },
    snapshot() {
      return {events:JSON.parse(JSON.stringify(events)),diagnostics:{complete:Object.keys(faults).length===0,faults:{...faults},retainedBytes:eventBytes+pendingBytes,overhead:{calls:overheadCalls,totalNs:String(overheadTotal),maxNs:String(overheadMax)}}};
    }
  };
}



