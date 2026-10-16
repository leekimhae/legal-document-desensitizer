import assert from 'node:assert/strict';
import { readFileSync,readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { BASELINE,HERE,normalizeAssets,fingerprint,jsonBytes,writeNewOrEqual,selectRendererAssets } from './asset-model.mjs';
const built=resolve(HERE,'candidate-out'),raws=new Map();
raws.set('out/main/index.js',readFileSync(resolve(built,'main/index.js')));
for(const name of readdirSync(resolve(built,'main/chunks')).filter(name=>name.endsWith('.js')))raws.set('out/main/chunks/'+name,readFileSync(resolve(built,'main/chunks',name)));
raws.set('out/preload/index.js',readFileSync(resolve(built,'preload/index.js')));
raws.set('out/renderer/index.html',readFileSync(resolve(built,'renderer/index.html')));
const entries=new Map(readdirSync(resolve(built,'renderer/assets')).map(name=>[name,readFileSync(resolve(built,'renderer/assets',name))]));
for(const [name,raw] of selectRendererAssets(entries,raws.get('out/renderer/index.html')).production)raws.set('out/renderer/assets/'+name,raw);
const normalized=normalizeAssets(raws),rows=[];
for(const path of ['out/renderer/assets/styles-B28SqUai.css','out/renderer/assets/index-DYJmCpVo.css','out/renderer/index.html']) {
 const old=readFileSync(resolve(BASELINE,path)),next=normalized.get(path);
 const lf=raw=>Buffer.from(raw.toString('utf8').replaceAll('\r\n','\n'));
 const equal=lf(old).equals(lf(next)),withoutEmpty=raw=>lf(raw).toString().replaceAll('\r','\n').split('\n').filter(line=>line.trim()!=='').join('\n');
 const equivalent=path.endsWith('.html')?withoutEmpty(old)===withoutEmpty(next):equal;
 if(!equivalent)console.log(JSON.stringify({path,baselineCanonical:withoutEmpty(old),builtCanonical:withoutEmpty(next)}));
 assert.equal(equivalent,true,'non-newline renderer drift: '+path);
 rows.push({path,baseline:fingerprint(old),built:fingerprint(next),normalizedLfEqual:equal,emptyHtmlLinesOnly:!equal&&equivalent,baselineCrlfs:(old.toString().match(/\r\n/g)||[]).length,builtCrlfs:(next.toString().match(/\r\n/g)||[]).length});
}
writeNewOrEqual(resolve(HERE,'build-newline-drift.json'),jsonBytes({schemaVersion:1,paths:rows,rawBuildPreserved:true,actualTargetRun:false}));
console.log(JSON.stringify(rows.map(({path,normalizedLfEqual})=>({path,normalizedLfEqual}))));
