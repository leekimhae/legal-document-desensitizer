import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,readdirSync,mkdirSync,existsSync} from 'node:fs';
import {resolve,dirname,posix} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import ts from 'typescript';
import {specifiersAcross} from '../../../tools/portable/deps.mjs';
const here=dirname(fileURLToPath(import.meta.url)),root=resolve(here,'../../..');
const payload=resolve(here,'repair-bundle/payload'),built=resolve(here,'candidate-out/main');
const hash=raw=>createHash('sha256').update(raw).digest('hex');
const oldRaw=readFileSync(resolve(root,'artifacts/WB-08/inherited-quiet-20261013/repair-bundle/payload/便携清单.json'));
assert.equal(hash(oldRaw),'99b1b9a865b9ac2ebf4ae3f72f8b6667c6edf18fe7859f3eec38cbf7e058c7ad');
const old=JSON.parse(oldRaw),pins=old.entries.filter(e=>e.path.startsWith('out/main/'));
assert.equal(pins.length,4);
const chunkNames=readdirSync(resolve(built,'chunks'));
const rename=new Map();
for(const role of ['window','acceptance-material','acceptance-ocr']){
 const names=chunkNames.filter(n=>n.startsWith(role+'-')&&n.endsWith('.js'));
 assert.equal(names.length,1,role);
 const pin=pins.find(e=>posix.basename(e.path).startsWith(role+'-'));
 assert.ok(pin);rename.set(names[0],posix.basename(pin.path));
}
assert.equal(chunkNames.length,3);
const normalized=new Map();
for(const pin of pins){
 const name=posix.basename(pin.path),original=[...rename].find(([,to])=>to===name)?.[0]??name;
 const sourcePath=pin.path.endsWith('/index.js')?resolve(built,original):resolve(built,'chunks',original);
 let source=readFileSync(sourcePath,'utf8');
 for(const [from,to] of rename)source=source.replaceAll(from,to);
 const bytes=Buffer.from(source);normalized.set(pin.path,bytes);
 const target=resolve(payload,pin.path);assert.ok(target.startsWith(payload+'\\')||target.startsWith(payload+'/'));
 mkdirSync(dirname(target),{recursive:true});if(existsSync(target))assert.deepEqual(readFileSync(target),bytes);else writeFileSync(target,bytes);
 const check=spawnSync(process.execPath,['--check',target],{encoding:'utf8'});assert.equal(check.status,0,check.stderr);
 const ast=ts.createSourceFile(pin.path,source,ts.ScriptTarget.Latest,true,ts.ScriptKind.JS);
 const visit=node=>{if((ts.isImportDeclaration(node)||ts.isExportDeclaration(node))&&node.moduleSpecifier&&ts.isStringLiteral(node.moduleSpecifier)){
  const s=node.moduleSpecifier.text;if(s.startsWith('.'))assert.ok(pins.some(e=>e.path===posix.normalize(posix.join(posix.dirname(pin.path),s))),s);
 }if(ts.isCallExpression(node)&&node.expression.kind===ts.SyntaxKind.ImportKeyword&&ts.isStringLiteral(node.arguments[0])){
  const s=node.arguments[0].text;if(s.startsWith('.'))assert.ok(pins.some(e=>e.path===posix.normalize(posix.join(posix.dirname(pin.path),s))),s);
 }ts.forEachChild(node,visit);};visit(ast);
}
const adapter=map=>({has:p=>map.has(p),read:p=>map.get(p).toString('utf8')});
const baseline=new Map(pins.map(e=>{const bytes=readFileSync(resolve(here,'baseline',e.path));assert.equal(hash(bytes),e.sha256);assert.equal(bytes.length,e.bytes);return[e.path,bytes];}));
const paths=pins.map(e=>e.path),deps=specifiersAcross(adapter(normalized),paths),before=specifiersAcross(adapter(baseline),paths);
assert.deepEqual(deps.names,before.names);
// Reusing stable file names is safe only when the original chunk export interface is unchanged.
const exportsOf=raw=>{const source=ts.createSourceFile('chunk.js',raw.toString(),ts.ScriptTarget.Latest,true,ts.ScriptKind.JS),names=[];
 for(const node of source.statements)if(ts.isExportDeclaration(node)&&node.exportClause&&ts.isNamedExports(node.exportClause))
  for(const e of node.exportClause.elements)names.push([e.name.text,e.propertyName?.text??e.name.text]);return names.sort((a,b)=>a[0].localeCompare(b[0]));};
for(const path of paths)assert.deepEqual(exportsOf(normalized.get(path)),exportsOf(baseline.get(path)),path);
const window=normalized.get(paths.find(p=>posix.basename(p).startsWith('window-'))).toString();
assert.ok(window.includes('parsedTextSource(')&&window.includes('routesInContext(')&&window.includes('readVerifiedText('));
const manifest=structuredClone(old);
for(const entry of manifest.entries)if(normalized.has(entry.path)){const bytes=normalized.get(entry.path);entry.bytes=bytes.length;entry.sha256=hash(bytes);}
const sum=manifest.entries.reduce((n,e)=>n+e.bytes,0);manifest.declaredEntries=manifest.entries.length+1;
let manifestBytes;for(let n=0;n<8;n++){manifestBytes=Buffer.from(JSON.stringify(manifest,null,2)+'\n');const total=sum+manifestBytes.length;if(total===manifest.declaredBytes)break;manifest.declaredBytes=total;}
manifestBytes=Buffer.from(JSON.stringify(manifest,null,2)+'\n');assert.equal(manifest.declaredBytes,sum+manifestBytes.length);
const manifestPath=resolve(payload,'便携清单.json');if(existsSync(manifestPath))assert.deepEqual(readFileSync(manifestPath),manifestBytes);else writeFileSync(manifestPath,manifestBytes);
const untouched=manifest.entries.filter(e=>!normalized.has(e.path));assert.deepEqual(untouched,old.entries.filter(e=>!normalized.has(e.path)));
const report={schemaVersion:1,scope:'main-only-build-static-validation',rootBuildHookRemoved:true,rendererPreloadNativeNotBuilt:true,
 chunkFilenameNormalization:Object.fromEntries(rename),bareDependencies:deps.names,relativeImportsClosed:true,chunkExportNamesUnchanged:true,
 unchangedManifestRows:untouched.length,entries:pins.map(e=>({path:e.path,old:{bytes:e.bytes,sha256:e.sha256},next:{bytes:normalized.get(e.path).length,sha256:hash(normalized.get(e.path))}})),
 manifest:{bytes:manifestBytes.length,sha256:hash(manifestBytes),declaredEntries:manifest.declaredEntries,declaredBytes:manifest.declaredBytes},
 productSourceFiles:['desktop/electron/case/engine-session.ts','desktop/electron/sidecar/route-record-store.ts'].map(p=>({path:p,sha256:hash(readFileSync(resolve(root,p)))})),
 actualTargetRun:false,functionalAcceptance:false,distributionAllowed:false,productionReady:false};
writeFileSync(resolve(here,'payload-build.json'),JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report));
