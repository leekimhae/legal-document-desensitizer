import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {execFileSync} from 'node:child_process';
import {mkdtemp,mkdir,writeFile,readFile,readdir,rm} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {tmpdir} from 'node:os';
import {WorkspaceStore} from '../../desktop/electron/workspace/workspace-store.ts';
test('WB05 frozen pre-v2 client storage implementation refuses a v2 workspace without modifying its bytes',{timeout:60000},async t=>{
 const root=await mkdtemp(join(tmpdir(),'wb05-old-client-'));t.after(()=>rm(root,{recursive:true,force:true}));
 const legacy=join(root,'old-client'),internal=join(root,'internal'),parent=join(root,'parent');for(const path of [legacy,internal,parent])await mkdir(path);
 const archive=join(root,'old-client.tar');await writeFile(archive,execFileSync('git',['archive','d107490','desktop/electron','desktop/shared'],{windowsHide:true,maxBuffer:8*1024*1024}));
 execFileSync(join(process.env.SystemRoot,'System32/tar.exe'),['-xf',archive,'-C',legacy],{windowsHide:true});
 const require=createRequire(import.meta.url),{build}=createRequire(require.resolve('vite'))('esbuild');
 const output=join(legacy,'client.mjs');await build({entryPoints:[join(legacy,'desktop/electron/workspace/workspace-store.ts')],outfile:output,
   bundle:true,platform:'node',format:'esm',nodePaths:[resolve('node_modules')],logLevel:'error'});
 const store=new WorkspaceStore(internal,'0.1.0'),created=await store.createV2(parent,'old client refusal'),context=await store.storageContext(created.workspaceId);
 const files=async(path)=>{const rows=[];for(const item of await readdir(path,{withFileTypes:true})){const p=join(path,item.name);
   if(item.isDirectory())rows.push(...await files(p));else rows.push([p,(await readFile(p)).toString('base64')]);}return rows;};
 const before=[...await files(internal),...await files(context.publishRoot)],{WorkspaceStore:LegacyStore}=await import(pathToFileURL(output).href);
 await assert.rejects(new LegacyStore(internal,'0.1.0').open(created.workspaceId));
 assert.deepEqual([...await files(internal),...await files(context.publishRoot)],before);
 console.log('Frozen client d107490 workspace open refused; new workspace files unchanged.');
});
