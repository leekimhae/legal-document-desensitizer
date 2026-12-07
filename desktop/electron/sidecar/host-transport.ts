import { EventEmitter } from 'node:events';
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { uuidSchema } from '../../shared/ipc-contract.ts';
import { MAX_CASE_FRAME_BYTES, MAX_FRAME_BYTES, SECRET_LABEL, sidecarRequestLimitCode,
  sidecarMessageSchema, sidecarRequestSchema } from '../../shared/sidecar-contract.ts';
import { mineruDiagnosticPayloadSchema } from './mineru-diagnostics.ts';
import { isCaseEngineResult } from '../ipc/sidecar-codec.ts';
import { strictJson } from '../ipc/strict-json.ts';
import { isWindows, resolveMinimalChildEnv, resolveNativeBinary } from '../platform.ts';

const identity={protocolVersion:z.literal(1),type:z.literal('host'),jobId:uuidSchema};
export const hostEventSchema=z.discriminatedUnion('event',[
  z.strictObject({...identity,event:z.literal('diagnostic'),diagnosticSequence:z.number().int().min(1).max(128),source:z.enum(['native','worker']),diagnostic:mineruDiagnosticPayloadSchema}),
  z.strictObject({...identity,event:z.literal('prepared'),sid:z.string().regex(/^(?:S-1-15-2(?:-\d+){7}|darwin-sandbox-[a-f0-9]{16,64})$/)}),
  z.strictObject({...identity,event:z.literal('started'),pid:z.number().int().positive()}),
  z.strictObject({...identity,event:z.literal('exited'),exitCode:z.number().int(),stderrBytes:z.number().int().nonnegative(),treeReaped:z.literal(true)}),
  z.strictObject({...identity,event:z.literal('cleaned'),runtimeAclRemoved:z.literal(true),profileDeleted:z.literal(true)}),
  z.strictObject({protocolVersion:z.literal(1),type:z.literal('host'),event:z.literal('recovered'),jobs:z.number().int().nonnegative()}),
  z.strictObject({protocolVersion:z.literal(1),type:z.literal('host'),event:z.literal('failed'),code:z.string().regex(/^[A-Z_]{1,64}$/)}),
]);
function requestMethod(message: unknown): unknown {
  return typeof message === 'object' && message !== null && 'type' in message && message.type === 'request'
    && 'method' in message ? message.method : undefined;
}
export function hostFrame(message:unknown):Buffer {
  const text=JSON.stringify(message);const bytes=Buffer.byteLength(text,'utf8');
  const code=sidecarRequestLimitCode(requestMethod(message));
  if(!bytes||bytes>(code?MAX_CASE_FRAME_BYTES:MAX_FRAME_BYTES))throw Error(code??'PROTOCOL_ERROR');
  if(bytes>MAX_FRAME_BYTES&&!sidecarRequestSchema.safeParse(message).success)throw Error('PROTOCOL_ERROR');
  const frame=Buffer.allocUnsafe(4+bytes);frame.writeUInt32BE(bytes);frame.write(text,4,bytes,'utf8');return frame;
}
export class HostFrameDecoder {
  private header=Buffer.alloc(4);private headerLength=0;private body:Buffer|null=null;private used=0;private closed=false;
  private terminal=false;
  private readonly method:()=>unknown;
  constructor(method:()=>unknown=()=>undefined) {this.method=method;}
  push(chunk:Buffer):unknown[] {
    if(this.closed)throw Error('PROTOCOL_ERROR');const messages:unknown[]=[];let offset=0;
    try {while(offset<chunk.length) {
      if(!this.body) {const count=Math.min(4-this.headerLength,chunk.length-offset);chunk.copy(this.header,this.headerLength,offset,offset+count);this.headerLength+=count;offset+=count;
        if(this.headerLength<4)continue;const bytes=this.header.readUInt32BE();
        const limit=!this.terminal&&sidecarRequestLimitCode(this.method())?MAX_CASE_FRAME_BYTES:MAX_FRAME_BYTES;
        if(bytes<1||bytes>limit)throw Error();this.body=Buffer.allocUnsafe(bytes);this.used=0;}
      const count=Math.min(this.body.length-this.used,chunk.length-offset);chunk.copy(this.body,this.used,offset,offset+count);offset+=count;this.used+=count;
      if(this.used!==this.body.length)continue;
      const raw=strictJson(new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(this.body));
      const host=hostEventSchema.safeParse(raw);const worker=sidecarMessageSchema.safeParse(raw);
      if(this.used>MAX_FRAME_BYTES&&(!worker.success||!isCaseEngineResult(worker.data)))throw Error();
      if(host.success)messages.push(host.data);
      else if(worker.success && ['progress','result','error','recovery.state'].includes(worker.data.type)){
        messages.push(worker.data);
        if(worker.data.type==='result'||worker.data.type==='error')this.terminal=true;
      }
      else throw Error();
      this.body=null;this.headerLength=0;
    }}catch {this.closed=true;this.body=null;throw Error('PROTOCOL_ERROR');}return messages;
  }
  end():void {if(this.closed||this.body||this.headerLength)throw Error('PROTOCOL_ERROR');this.closed=true;}
}
export interface HostTransport extends EventEmitter {send(message:unknown):void;sendSecret(secret:Buffer):void;close():void;terminate(detach?:boolean):void;}
export class NativeHostTransport extends EventEmitter implements HostTransport {
  private readonly child:ChildProcessWithoutNullStreams;
  private method:unknown;
  private readonly decoder=new HostFrameDecoder(()=>this.method);private failed=false;
  private pendingLargeFrameBytes=0;
  private readonly secretSalt=randomBytes(8);private secretSequence=0;
  constructor(installRoot:string,engine:'stdio'|'mineru'='stdio') {
    super();
    const binary = resolveNativeBinary(installRoot, engine === 'mineru' ? 'MineruHost' : 'SidecarHost');
    const env = isWindows() ? { SystemRoot: process.env.SystemRoot, WINDIR: process.env.WINDIR } : resolveMinimalChildEnv();
    this.child=spawn(binary,[],{windowsHide:true,stdio:'pipe',env});
    this.child.stdout.on('data',(chunk:Buffer)=>{try {for(const message of this.decoder.push(chunk))this.emit('message',message);}catch {this.fault();}});
    // No raw child output is ever interpolated into errors or logs.
    this.child.stderr.on('data',()=>this.fault());this.child.on('error',()=>this.fault());
    this.child.on('close',(code)=>{try {this.decoder.end();}catch {this.fault();}this.emit('close',code);});
    this.child.stdin.on('error',()=>this.fault());
  }
  private fault():void {if(this.failed)return;this.failed=true;this.emit('fault');}
  private checkWriteQueue():void {
    if(this.child.stdin.destroyed||this.child.stdin.writableLength>this.pendingLargeFrameBytes+2*MAX_FRAME_BYTES)
      throw Error('TRANSPORT_ERROR');
  }
  send(message:unknown):void {
    this.checkWriteQueue();
    const frame=hostFrame(message);const method=requestMethod(message);
    if(method!==undefined)this.method=method;
    if(frame.length<=4+MAX_FRAME_BYTES){this.child.stdin.write(frame);return;}
    if(this.pendingLargeFrameBytes)throw Error('TRANSPORT_ERROR');
    this.pendingLargeFrameBytes=frame.length;
    try {this.child.stdin.write(frame,()=>{this.pendingLargeFrameBytes=0;});}
    catch(error){this.pendingLargeFrameBytes=0;throw error;}
  }
  // A secret frame is the same 4-byte-length framing as every other frame, and it
  // travels on the same stdin pipe.  It deliberately does not go through
  // `hostFrame`: that function serialises an object, and an object is exactly
  // what a secret must not become - JSON escapes, logs and error paths all assume
  // strings.  The frame body is a raw byte string, and the host reads it as one.
  //
  // Composition is `SEN1` + 8 random bytes + 4-byte big-endian length + the
  // secret, so the host can tell a secret frame from a JSON frame without a
  // discriminator field, and so two secrets in one job cannot be reordered into
  // one another.  The label is checked at both ends; a mismatch is a protocol
  // error rather than a guess.
  sendSecret(secret:Buffer):void {
    if(!Buffer.isBuffer(secret)||secret.length<1||secret.length>4096)throw Error('TRANSPORT_ERROR');
    this.checkWriteQueue();
    const salt=Buffer.alloc(8);this.secretSalt.copy(salt);salt.writeUInt32BE(this.secretSequence++>>>0,4);
    const length=Buffer.alloc(4);length.writeUInt32BE(secret.length);
    const body=Buffer.concat([SECRET_LABEL,salt,length,secret]);
    const header=Buffer.alloc(4);header.writeUInt32BE(body.length);
    const frame=Buffer.concat([header,body]);body.fill(0);
    try {this.child.stdin.write(frame,()=>frame.fill(0));}
    catch(error){frame.fill(0);throw error;}
    finally {secret.fill(0);}
  }
  close():void {this.child.stdin.end();}
  terminate(detach=false):void {
    try { this.child.kill(); }
    finally {
      if (detach) {
        this.child.stdin.destroy();
        this.child.stdout.destroy();
        this.child.stderr.destroy();
        this.child.unref();
      }
    }
  }
}
