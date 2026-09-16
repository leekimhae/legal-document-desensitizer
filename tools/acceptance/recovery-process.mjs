import { fork } from 'node:child_process';
import { once } from 'node:events';

// Use a real child process and terminate it while stopped inside the production
// operation, so JS finally blocks cannot turn a crash into a graceful rollback.
export async function stoppedProcess(root,operation,id,point) {
  const child=fork(new URL('./recovery-child.mjs',import.meta.url),[root,operation,id??'',point??''],{windowsHide:true,stdio:['ignore','pipe','pipe','ipc']});
  let output='';child.stderr.on('data',data=>{output+=data;});
  const timer=setTimeout(()=>child.kill(),20000);
  const exit=once(child,'exit');
  try {
    const message=await Promise.race([once(child,'message').then(([value])=>value),exit.then(()=>{throw Error('Child exited before checkpoint: '+output);})]);
    if(message.error)throw Error('Child failed: '+message.error);
    if(point && message.point!==point)throw Error('Checkpoint was not reached: '+point);
    return {
      async kill(){child.kill();await exit;clearTimeout(timer);},
      async finish(){if(point)child.send({continue:true});const [code]=await exit;clearTimeout(timer);if(code!==0)throw Error('Recovery process failed: '+output);},
    };
  } catch(error){child.kill();await exit;clearTimeout(timer);throw error;}
}
export async function recoverInFreshProcess(root) {const child=await stoppedProcess(root,'recover');await child.finish();}
