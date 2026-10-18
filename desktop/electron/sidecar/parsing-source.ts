import {importedInputs} from '../import/import-store.ts';
import {NativePathBroker} from '../paths/native-broker.ts';
import type {WorkspaceStore} from '../workspace/workspace-store.ts';
import {SidecarError} from './supervisor.ts';
export type ParsingSource={path:string;sha256:string;bytes:number;identity:string};
export function assertParsingSource(source:{path:string;sha256:string;bytes:number},expected?:ParsingSource):void{
 if(expected&&(source.path!==expected.path||source.sha256!==expected.sha256||source.bytes!==expected.bytes))throw new SidecarError('INVALID_RESPONSE');
}
export async function snapshotParsingInputs(store:WorkspaceStore,id:string,selected?:ReadonlySet<string>){
 const inputs=await importedInputs(store,id,selected),broker=new NativePathBroker();
 try{const result=[];for(const source of inputs){
  const info=await broker.inspect(source.path);
  if(info.directory||!info.readonly||info.bytes!==source.bytes||await broker.hash(source.path,{identity:info.identity,maxBytes:source.bytes})!==source.sha256)throw new SidecarError('INVALID_RESPONSE');
  result.push({...source,identity:info.identity});
 }return result;}finally{await broker.close();}
}
