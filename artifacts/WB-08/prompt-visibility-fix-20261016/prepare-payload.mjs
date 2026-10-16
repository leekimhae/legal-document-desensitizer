import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync,readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import ts from 'typescript';
import { specifiersAcross } from '../../../tools/portable/deps.mjs';
import { HERE,BASELINE,PAYLOAD,PATHS,baselineManifest,fingerprint,jsonBytes,writeNewOrEqual,normalizeAssets,retainEquivalentBaselineText,assertRelativeClosure,hash,ROOT,selectRendererAssets } from './asset-model.mjs';
const {manifest:old}=baselineManifest(),built=resolve(HERE,'candidate-out'),raws=new Map();
const inputSnapshot=JSON.parse(readFileSync(resolve(HERE,'source-snapshot.json')));
for(const pin of inputSnapshot.entries)assert.equal(hash(readFileSync(resolve(ROOT,pin.path))),pin.sha256,'source changed during build '+pin.path);
for(const name of ['index.js'])raws.set('out/main/'+name,readFileSync(resolve(built,'main',name)));
const chunks=readdirSync(resolve(built,'main/chunks')).filter(name=>name.endsWith('.js'));
assert.equal(chunks.length,3,'Main production closure changed');
for(const name of chunks)raws.set('out/main/chunks/'+name,readFileSync(resolve(built,'main/chunks',name)));
raws.set('out/preload/index.js',readFileSync(resolve(built,'preload/index.js')));
raws.set('out/renderer/index.html',readFileSync(resolve(built,'renderer/index.html')));
const rendererEntries=new Map(readdirSync(resolve(built,'renderer/assets')).map(name=>[name,readFileSync(resolve(built,'renderer/assets',name))]));
const rendererSelection=selectRendererAssets(rendererEntries,raws.get('out/renderer/index.html'));
for(const [name,raw] of rendererSelection.production)raws.set('out/renderer/assets/'+name,raw);
assert.equal(raws.size,10,'production output file count changed');
const normalizedBuild=normalizeAssets(raws),baselineTexts=new Map(['out/renderer/assets/styles-B28SqUai.css','out/renderer/assets/index-DYJmCpVo.css','out/renderer/index.html'].map(path=>[path,readFileSync(resolve(BASELINE,path))]));
const retained=retainEquivalentBaselineText(normalizedBuild,baselineTexts),normalized=retained.raws,references=[];
writeNewOrEqual(resolve(HERE,'build-text-retention.json'),jsonBytes({schemaVersion:1,paths:retained.evidence,rawBuildPreserved:true,actualTargetRun:false}));
const expectedChanged=['out/main/chunks/window-Bsmbn-rA.js'];
const changed=PATHS.filter(path=>path!=='便携清单.json'&&!normalized.get(path).equals(readFileSync(resolve(BASELINE,path))));
assert.deepEqual(changed,expectedChanged,'prompt visibility patch must alter only the Main window chunk');
for(const [path,raw] of normalized) {
 const source=raw.toString('utf8');
 if(path.endsWith('.js')) {
  const syntax=spawnSync(process.execPath,['--check','--input-type='+ (path.startsWith('out/preload/')?'commonjs':'module')],{input:raw,encoding:'utf8',windowsHide:true});
  assert.equal(syntax.status,0,syntax.stderr);
  const ast=ts.createSourceFile(path,source,ts.ScriptTarget.Latest,true,ts.ScriptKind.JS);
  function visit(node) {
   if((ts.isImportDeclaration(node)||ts.isExportDeclaration(node))&&node.moduleSpecifier&&ts.isStringLiteral(node.moduleSpecifier))references.push([path,node.moduleSpecifier.text]);
   if(ts.isCallExpression(node)&&((node.expression.kind===ts.SyntaxKind.ImportKeyword)||(ts.isIdentifier(node.expression)&&node.expression.text==='require'))&&node.arguments.length===1&&ts.isStringLiteral(node.arguments[0]))references.push([path,node.arguments[0].text]);
   ts.forEachChild(node,visit);
  } visit(ast);
 }else if(path.endsWith('.html'))for(const match of source.matchAll(/(?:src|href)=["']([^"']+)["']/g))references.push([path,match[1]]);
 else for(const match of source.matchAll(/(?:url\(|@import\s+)["']?(\.[^\s"')]+)["']?\)?/g))references.push([path,match[1]]);
}
assertRelativeClosure(normalized,references);
const oldMap=new Map(PATHS.filter(p=>p.endsWith('.js')).map(p=>[p,readFileSync(resolve(BASELINE,p))]));
const adapter=map=>({has:p=>map.has(p),read:p=>map.get(p).toString('utf8')});
for(const prefix of ['out/main/','out/preload/','out/renderer/']) {
 const paths=[...oldMap.keys()].filter(p=>p.startsWith(prefix));
 assert.deepEqual(specifiersAcross(adapter(normalized),paths).names,specifiersAcross(adapter(oldMap),paths).names,'bare dependency set changed '+prefix);
}
for(const [path,raw] of normalized)writeNewOrEqual(resolve(PAYLOAD,path),raw);
const manifest=structuredClone(old);
for(const row of manifest.entries)if(normalized.has(row.path))Object.assign(row,fingerprint(normalized.get(row.path)));
manifest.declaredEntries=manifest.entries.length+1;
const sum=manifest.entries.reduce((total,row)=>total+row.bytes,0);
for(let n=0;n<8;n++){const bytes=jsonBytes(manifest).length;if(manifest.declaredBytes===sum+bytes)break;manifest.declaredBytes=sum+bytes;}
const raw=jsonBytes(manifest);assert.equal(manifest.declaredBytes,sum+raw.length);
writeNewOrEqual(resolve(PAYLOAD,'便携清单.json'),raw);
writeNewOrEqual(resolve(HERE,'payload-build.json'),jsonBytes({schemaVersion:1,sourceInputs:inputSnapshot.entries.length,entries:PATHS.map(path=>({path,...fingerprint(readFileSync(resolve(PAYLOAD,path)))})),changedApplicationPaths:changed,ignoredUnreferencedAcceptanceOutputs:rendererSelection.ignored,productionRelativeClosureVerified:true,bareDependenciesUnchanged:true,pythonOrNativeChanged:false,actualTargetRun:false,functionalAcceptance:false,distributionAllowed:false,productionReady:false}));
console.log(JSON.stringify({payloadEntries:PATHS.length,privateBuild:true,actualTargetRun:false}));
