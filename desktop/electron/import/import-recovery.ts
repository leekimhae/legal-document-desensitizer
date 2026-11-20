import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { NativePathBroker } from '../paths/native-broker.ts';
import { importReceiptSchema } from '../../shared/import-contract.ts';
import { plainDirectory, readPlainFile } from '../workspace/layout.ts';
import { cleanAtomicTemps, exists, recoveryFailed, removeOwned } from '../workspace/recovery-io.ts';
import { verifyStoredFile } from './source-copy.ts';

export async function recoverImport(broker:NativePathBroker,root:string,id:string,batchId:string,batchIdentity:string|null):Promise<void> {
  const receiptPath=join(root,'00_任务配置/imports',batchId+'.json'),batch=join(root,'01_原始材料',batchId);
  await cleanAtomicTemps(broker,receiptPath);
  if(await exists(batch)) {
    const info=await broker.inspect(batch,batchIdentity?{identity:batchIdentity}:{});
    if(!info.directory)recoveryFailed();
    // Before the identity update is durable, the writer is forbidden to copy
    // bytes. This tiny mkdir window can only own an empty directory.
    if(!batchIdentity && (await readdir(batch)).length)recoveryFailed();
  }
  if(await exists(receiptPath)) {
    if(!batchIdentity)recoveryFailed();
    const receipt=importReceiptSchema.parse(JSON.parse((await readPlainFile(receiptPath,broker)).toString('utf8')));
    if(receipt.workspaceId!==id || receipt.batchId!==batchId)recoveryFailed();
    await plainDirectory(batch,false,undefined,broker);
    const names=receipt.files.map(file=>file.materialId+file.extension).sort();
    if(JSON.stringify((await readdir(batch)).sort())!==JSON.stringify(names))recoveryFailed();
    for(const file of receipt.files) {
      if(file.sourceSha256!==file.sha256)recoveryFailed();
      await verifyStoredFile(join(batch,file.materialId+file.extension),file.bytes,file.sha256,()=>true,broker);
    }
  } else await removeOwned(broker,batch,root,batchIdentity??undefined,batchIdentity===null);
  const lock=join(root,'00_任务配置/.import-lock');
  if(await exists(lock)){await plainDirectory(lock,false,undefined,broker);if((await readdir(lock)).length)recoveryFailed();await removeOwned(broker,lock,root,undefined,true);}
}
