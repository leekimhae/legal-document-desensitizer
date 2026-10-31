import type { HostTransport } from './host-transport.ts';
import { hostEventSchema } from './host-transport.ts';
import { SidecarConversation } from '../ipc/sidecar-codec.ts';
import { sidecarMessageSchema, type SidecarMessage, type SidecarRequest } from '../../shared/sidecar-contract.ts';
import { ERROR_MESSAGES, type ErrorCode } from '../../shared/ipc-contract.ts';
import { PathError } from '../paths/native-broker.ts';

export class SidecarError extends Error {readonly code:string;readonly jobId?:string;constructor(code:string,jobId?:string){super(ERROR_MESSAGES[code as ErrorCode] ?? ERROR_MESSAGES.INTERNAL_ERROR);this.code=code;this.jobId=jobId;}}
export function normalizeChildError(error:unknown,jobId:string|undefined,fallback:ErrorCode):SidecarError {
  const code=(error as {code?:unknown})?.code;
  const failure=error instanceof SidecarError?error.code:error instanceof PathError||typeof code==='string'&&/^(PATH_|IMPORT_)/.test(code)?'INVALID_RESPONSE':fallback;
  return new SidecarError(failure,jobId);
}
type Terminal=Extract<SidecarMessage,{type:'result'|'error'}>;
interface Hooks {
  onPrepared:(sid:string)=>Promise<void>;onExited:(terminal:Terminal|null)=>Promise<void>;
  /** Called once the worker process exists and before its first frame is sent.
   *  A secret is the one thing that has to travel at exactly this moment: the
   *  host refuses one that arrives before the worker can receive it, and the
   *  worker's reader has to see the secret before the request it belongs to. */
  onStarted?:(pid:number)=>void;
  workingDirectory?:string;signal:AbortSignal;onProgress?:(stage:string,percent:number)=>void;
  prepareTimeoutMs?:number;cleanupTimeoutMs?:number;
  onRecovery?:(message:Extract<SidecarMessage,{type:'recovery.state'}>)=>void;
}

// Settle only after Python's entire Job tree, case grants, runtime grants and profile are gone.
export function superviseConversation(host:HostTransport,input:SidecarRequest,hooks:Hooks):Promise<Terminal> {
  return new Promise((resolve,reject)=>{
    let phase:'preparing'|'starting'|'running'|'exited'|'cleaning'|'cleaned'='preparing';
    let conversation:SidecarConversation|null=null,terminal:Terminal|null=null,reason:string|null=null;
    let finished=false,prepared=false,exited=false,cancelSent=false,terminated=false,caseCleaned=false,requestSent=false;
    let queue=Promise.resolve(),queued=0;const prepareDeadline=performance.now()+(hooks.prepareTimeoutMs??60_000);let deadline=prepareDeadline;
    let preparationDrainDeadline:number|null=null,preparationDrainExpired=false;
    const control=(type:string)=>({protocolVersion:1,type,jobId:input.jobId});
    const send=(message:unknown)=>{if(finished||preparationDrainExpired)return;try {host.send(message);}catch {host.terminate();}};
    const terminate=()=>{if(finished||terminated)return;terminated=true;send(control('host.terminate'));deadline=performance.now()+15_000;};
    const expirePreparationDrain=()=>{
      if(preparationDrainDeadline===null||performance.now()<preparationDrainDeadline)return false;
      if(finished)return true;
      preparationDrainExpired=true;reason='ISOLATION_REQUIRED';host.terminate();settleClose(null);return true;
    };
    const checkPreparationDeadline=()=>{
      if(phase==='preparing'&&!terminated&&performance.now()>=prepareDeadline){
        reason??='TIMEOUT';terminated=true;
        // One existing cleanup budget covers pending preparation, case revocation and native cleanup.
        preparationDrainDeadline=prepareDeadline+(hooks.cleanupTimeoutMs??30_000);deadline=preparationDrainDeadline;
        send(control('host.terminate'));
      }
      return expirePreparationDrain();
    };
    const cancel=(code:'CANCELLED'|'TIMEOUT')=>{
      if(finished||phase==='cleaned'||phase==='cleaning'||exited)return;
      reason??=code;
      if(conversation && requestSent && !terminal && !cancelSent) {cancelSent=true;try {send(conversation.cancel(code));}catch {terminate();}}
    };
    const fatal=()=>{
      if(finished||expirePreparationDrain())return;
      if(preparationDrainDeadline!==null){
        if(reason!=='ISOLATION_REQUIRED')reason='PROTOCOL_ERROR';
        preparationDrainDeadline=Math.min(preparationDrainDeadline,performance.now()+15_000);deadline=preparationDrainDeadline;
      }else reason??='PROTOCOL_ERROR';
      terminate();
    };
    const cleanup=async()=>{
      if(finished||expirePreparationDrain()||phase==='cleaning'||phase==='cleaned')return;
      phase='cleaning';deadline=preparationDrainDeadline??performance.now()+(hooks.cleanupTimeoutMs??30_000);
      try {await hooks.onExited(reason?null:terminal);if(finished||expirePreparationDrain())return;caseCleaned=true;}catch {if(finished)return;reason='ISOLATION_REQUIRED';host.terminate();return;}
      send(control('host.cleanup'));
    };
    const onMessage=async(raw:unknown)=>{
      if(finished||expirePreparationDrain())return;
      const native=hostEventSchema.safeParse(raw);
      if(native.success) {
        const message=native.data;
        if(message.event==='failed'){reason??='TRANSPORT_ERROR';terminate();return;}
        if(message.event==='recovered'||message.jobId!==input.jobId)throw Error();
        if(message.event==='prepared') {
          if(prepared||phase!=='preparing')throw Error();
          if(checkPreparationDeadline())return;prepared=true;
          if(reason||hooks.signal.aborted){reason??='CANCELLED';await cleanup();return;}
          try {await hooks.onPrepared(message.sid);}catch {
            if(finished||checkPreparationDeadline())return;
            reason??='PROTOCOL_ERROR';await cleanup();return;
          }
          if(finished||checkPreparationDeadline())return;
          if(reason||hooks.signal.aborted){reason??='CANCELLED';await cleanup();return;}
          phase='starting';send({...control('host.run'),...(hooks.workingDirectory?{workingDirectory:hooks.workingDirectory}:{})});
        } else if(message.event==='started') {
          if(phase!=='starting')throw Error();
          if(reason||hooks.signal.aborted||performance.now()>=deadline){reason??=hooks.signal.aborted?'CANCELLED':'TIMEOUT';terminate();return;}
          phase='running';conversation=new SidecarConversation(input);deadline=Infinity;
          hooks.onStarted?.(message.pid);
          send(input);requestSent=true;if(reason==='CANCELLED'||reason==='TIMEOUT')cancel(reason);
        } else if(message.event==='exited') {
          if(exited||!['running','starting'].includes(phase))throw Error();exited=true;phase='exited';
          if(message.stderrBytes>0)reason??='PROTOCOL_ERROR';
          if(message.exitCode!==0||!terminal)reason??='TRANSPORT_ERROR';
          await cleanup();
        } else if(message.event==='cleaned') {
          if(phase!=='cleaning')throw Error();phase='cleaned';host.close();
        }
        return;
      }
      if(phase!=='running'||!conversation)throw Error();
      const polling=conversation.poll();if(polling.cancel){reason??='TIMEOUT';cancelSent=true;send(polling.cancel);}if(polling.terminate){terminate();return;}
      const message=conversation.accept(sidecarMessageSchema.parse(raw));
      if(message?.type==='result'||message?.type==='error') {terminal=message;if(message.type==='error')reason??=message.error.code;deadline=performance.now()+5000;}
      else if(message?.type==='progress') {try {hooks.onProgress?.(message.stage,message.percent);}catch {/* Observers cannot interrupt cleanup. */}}
      else if(message?.type==='recovery.state') hooks.onRecovery?.(message);
    };
    const listener=(message:unknown)=>{if(queued>=128){fatal();return;}queued++;queue=queue.then(()=>onMessage(message)).catch(async()=>{
      if(finished||expirePreparationDrain())return;
      fatal();
    }).finally(()=>{queued--;});};
    const abort=()=>cancel('CANCELLED');
    const settleClose=(code:number|null)=>{
      if(finished)return;
      if(preparationDrainDeadline!==null&&performance.now()>=preparationDrainDeadline)reason='ISOLATION_REQUIRED';
      finished=true;clearInterval(timer);hooks.signal.removeEventListener('abort',abort);
      host.removeListener('message',listener);host.removeListener('fault',fatal);host.removeListener('close',close);
      // Cleanup failures take precedence over a user cancellation or timeout.
      if(phase!=='cleaned'||!caseCleaned||code!==0)reason='ISOLATION_REQUIRED';
      if(reason)reject(new SidecarError(reason));else if(terminal)resolve(terminal);else reject(new SidecarError('TRANSPORT_ERROR'));
    };
    const close=(code:number|null)=>{if(preparationDrainExpired)settleClose(code);else void queue.then(()=>settleClose(code));};
    const timer=setInterval(()=>{
      if(finished)return;
      if(conversation&&!terminal&&!exited) {const state=conversation.poll();if(state.cancel){reason??='TIMEOUT';cancelSent=true;send(state.cancel);}if(state.terminate)terminate();}
      if(performance.now()>=deadline) {reason??='TIMEOUT';if(checkPreparationDeadline()||preparationDrainDeadline!==null)return;if(terminated||phase==='cleaning'||phase==='cleaned')host.terminate();else terminate();}
    },10);
    host.on('message',listener);host.on('fault',fatal);host.on('close',close);
    hooks.signal.addEventListener('abort',abort,{once:true});if(hooks.signal.aborted)abort();
  });
}
