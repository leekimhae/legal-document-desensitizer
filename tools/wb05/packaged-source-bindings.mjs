import {createHash} from 'node:crypto';
import {readdir,readFile} from 'node:fs/promises';
import {join} from 'node:path';

export async function packagedSourcePaths(repo){
 const paths=['package.json','pnpm-lock.yaml','desktop/electron.vite.config.ts','tools/portable/profile.mjs','tools/portable/walk.mjs','tools/portable/journey-process.mjs',
  'tools/portable/packaged-release-ipc-report.mjs','tests/fixtures/WB-04/synthetic-small-scan.pdf'];
 const walk=async directory=>{for(const item of await readdir(join(repo,directory),{withFileTypes:true})){
  const path=`${directory}/${item.name}`;
  if(item.isDirectory()){if(!['node_modules','__pycache__'].includes(item.name))await walk(path);}
  else if(/\.(?:ts|tsx|css|cs|mjs|py|json)$/u.test(item.name))paths.push(path);
 }};
 for(const directory of ['desktop','python-core/desensitizer_core','tools/portable/journey','tools/wb05'])await walk(directory);
 return [...new Set(paths)].sort();
}
export async function packagedSourceBindings(repo){
 return Object.fromEntries(await Promise.all((await packagedSourcePaths(repo)).map(async path=>
  [path,createHash('sha256').update(await readFile(join(repo,path))).digest('hex')])));
}
