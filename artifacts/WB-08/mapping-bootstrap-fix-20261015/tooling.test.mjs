import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
const here=dirname(fileURLToPath(import.meta.url));
test('mapping repair tools exist before a product build or ZIP is allowed',async()=>{
 for(const name of ['asset-model.mjs','compose-baseline.py','build.config.mjs','prepare-payload.mjs','make-applier.mjs','make-contract.mjs','package-repair.py'])assert.equal(existsSync(resolve(here,name)),true,name+' is missing');
 const model=await import('./asset-model.mjs');
 assert.equal(model.PATHS.length,11);assert.equal(model.PATHS.at(-1),'便携清单.json');
 assert.equal(new Set(model.PATHS).size,11);
 assert.equal(model.PATHS.some(p=>p.startsWith('python-core/')||p.startsWith('out/native/')),false);
 assert.equal(model.BASE_MANIFEST_HASH,'1b4e0efcf0734f1506e0fcb829152494aefb7bbe9148b612b420bcebf1995985');
});
test('replacement baseline names close the production Main, Preload and renderer paths',async()=>{
 assert.equal(existsSync(resolve(here,'asset-model.mjs')),true,'asset model is missing');
 const {PATHS,normalizeAssets}=await import('./asset-model.mjs');
 const raws=new Map([['out/main/index.js',Buffer.from('import "./chunks/window-NEW.js";')],['out/main/chunks/window-NEW.js',Buffer.from('export const x=1;')],['out/renderer/index.html',Buffer.from('<script src="./assets/index-NEW.js"></script><link href="./assets/index-NEW.css"><link href="./assets/styles-NEW.css">')],['out/renderer/assets/index-NEW.js',Buffer.from('import { x } from "./styles-NEW.js";')],['out/renderer/assets/styles-NEW.js',Buffer.from('export const x=1;')],['out/renderer/assets/index-NEW.css',Buffer.from('a{}')],['out/renderer/assets/styles-NEW.css',Buffer.from('b{}')]]);
 const result=normalizeAssets(raws);
 assert.equal(result.has('out/main/chunks/window-Bsmbn-rA.js'),true);
 assert.match(result.get('out/main/index.js').toString(),/window-Bsmbn-rA\.js/);
 assert.match(result.get('out/renderer/assets/index-CZrCQGmS.js').toString(),/styles-BOdASnnD\.js/);
 assert.ok([...result.keys()].every(p=>PATHS.includes(p)));
 assert.throws(()=>normalizeAssets(new Map([['out/renderer/assets/index-A.js',Buffer.from('')],['out/renderer/assets/index-B.js',Buffer.from('')]])),/ambiguous asset role/);
});
test('build configuration writes only private output and disables normal native builder',()=>{
 assert.equal(existsSync(resolve(here,'build.config.mjs')),true,'private config is missing');
 const source=readFileSync(resolve(here,'build.config.mjs'),'utf8');
 assert.match(source,/build-native-path-broker/);assert.match(source,/candidate-out/);
 assert.doesNotMatch(source,/delete config\.(?:preload|renderer)/);
});
test('only explicit unreferenced error-boundary output may be excluded from production assets',async()=>{
 const model=await import('./asset-model.mjs');
 assert.equal(typeof model.selectRendererAssets,'function','acceptance asset selector is not implemented');
 const acceptance='error-boundary-acceptance-CIuP5Nr5.js';
 const entries=new Map([['index-NEW.js',Buffer.from('import "./styles-NEW.js";')],['styles-NEW.js',Buffer.from('export const x=1;')],['index-NEW.css',Buffer.from('a{}')],['styles-NEW.css',Buffer.from('b{}')],[acceptance,Buffer.from('throw Error("test only");')]]);
 const selected=model.selectRendererAssets(entries,Buffer.from('<script src="./assets/index-NEW.js"></script>'));
 assert.deepEqual(selected.ignored,[acceptance]);assert.equal(selected.production.size,4);assert.equal(selected.production.has(acceptance),false);
 assert.throws(()=>model.selectRendererAssets(new Map([...entries,['unknown-NEW.js',Buffer.from('')]]),Buffer.from('')),/unexpected renderer asset/);
 assert.throws(()=>model.selectRendererAssets(entries,Buffer.from('<script src="./assets/'+acceptance+'"></script>')),/production references excluded acceptance output/);
 const referenced=new Map(entries);referenced.set('index-NEW.js',Buffer.from('import "./'+acceptance+'";'));
 assert.throws(()=>model.selectRendererAssets(referenced,Buffer.from('')),/production references excluded acceptance output/);
});