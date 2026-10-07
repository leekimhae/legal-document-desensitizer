import {relative,resolve} from 'node:path';
import {PROFILES,EXCLUSIONS,LAUNCHER_SOURCE,LAUNCHER_IN_ARCHIVE} from '../portable/profile.mjs';
import {selectRoots} from '../portable/walk.mjs';
export function selectedWB05Payload(repo){
 return [...selectRoots(PROFILES.find(row=>row.id==='full').roots.filter(row=>['app','native','engine','basis','dependency'].includes(row.role)),{exclusions:EXCLUSIONS,rootDir:repo}).selected
  .map(row=>({sourcePath:relative(resolve(repo),row.source).replaceAll('\\','/'),packagePath:row.path})),
  {sourcePath:LAUNCHER_SOURCE,packagePath:LAUNCHER_IN_ARCHIVE}].sort((a,b)=>a.sourcePath.localeCompare(b.sourcePath));
}
