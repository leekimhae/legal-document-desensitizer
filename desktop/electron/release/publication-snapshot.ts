import {join} from 'node:path';
import {NativePathBroker,type HeldFile} from '../paths/native-broker.ts';
import {ActivationError} from '../../shared/activation-contract.ts';
import type {PublicationManifest} from '../../shared/publication-generation-contract.ts';

export function publicationNameSets(paths:string[]):Map<string,Set<string>>{
  const directories=new Map<string,Set<string>>([['',new Set()]]);
  for(const path of paths){const parts=path.split('/');let parent='';
    for(let i=0;i<parts.length;i++){directories.get(parent)!.add(parts[i]);
      if(i<parts.length-1){parent=parent?parent+'/'+parts[i]:parts[i];if(!directories.has(parent))directories.set(parent,new Set());}}
  }return directories;
}
/** Names detect observed drift. Only held manifest entries are authorized; the
 * directory names themselves never grant authority or elect a current release. */
export async function verifyPublicationNames(broker:NativePathBroker,root:string,paths:string[],check:{anchor:string;anchorIdentity:string}):Promise<void>{
  for(const [directory,expected] of publicationNameSets(paths)){
    const actual=await broker.listNames(join(root,directory),check);
    if(actual.length!==expected.size||actual.some(name=>!expected.has(name)))throw new ActivationError('OBJECT_INCOMPLETE');
  }
}
export interface PublicationMaterials{held:HeldFile[];files:Map<string,HeldFile>}
export async function holdPublicationMaterials(broker:NativePathBroker,root:string,manifest:PublicationManifest,
  check:{anchor:string;anchorIdentity:string}):Promise<PublicationMaterials>{
  const held:HeldFile[]=[],files=new Map<string,HeldFile>();
  try{
    for(const entry of manifest.entries){const path=join(root,entry.path),info=await broker.inspect(path,check);
      const file=await broker.holdFile(path,{...check,identity:info.identity,expectedBytes:entry.byteSize,expectedSha256:entry.digest});
      held.push(file);if(file.bytes!==entry.byteSize||file.sha256!==entry.digest)throw new ActivationError('OBJECT_INCOMPLETE');
      files.set(entry.path,file);
    }
    await verifyPublicationNames(broker,root,[...manifest.entries.map(e=>e.path),'manifest.json'],check);
    return {held,files};
  }catch(error){let failure=false;for(const file of [...held].reverse()){try{await broker.releaseHeld(file.leaseId);}catch{failure=true;}}
    if(failure)throw new ActivationError('OUTCOME_UNCERTAIN');throw error;}
}
