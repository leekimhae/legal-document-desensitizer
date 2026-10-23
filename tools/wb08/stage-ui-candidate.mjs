import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { access, copyFile, lstat, mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, relative, resolve, sep, posix } from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';
import { ARCHIVE_ROOT, EXCLUSIONS, MANIFEST_NAME, README_NAME, ROLES } from '../portable/profile.mjs';

const json = value => Buffer.from(JSON.stringify(value, null, 2) + '\n');
const digest = raw => ({ bytes: raw.length, sha256: createHash('sha256').update(raw).digest('hex') });
const rendererPrefix = 'out/renderer/';
const candidateReadmeMarker = '【新 UI 候选说明 / WB08-UI-INTEGRATION-20261023】';
const candidateReadmeHeader = [candidateReadmeMarker,
  '本目录为新 UI 软件候选；本工具仅完成字节 staging（复制、清单与摘要核对）。',
  '实际自检、功能及干净环境验收须另行执行并保存本轮证据；分发许可未核定。',
  '旧 inflection 完整 ZIP 合成任务继续暂停，本工具未合并该通知包。',
  '下方原便携包说明中的 T09.3 验收与实测描述是历史信息，不代表本新 UI 候选通过。',
  '', ''].join('\n');
const utf8 = raw => { const text=raw.toString('utf8'); assert.ok(Buffer.from(text).equals(raw),'INVALID_UTF8'); return text; };
const exists = async path => { try { await access(path); return true; } catch (error) { if (error.code === 'ENOENT') return false; throw error; } };
const within = (root, path) => { const rel=relative(root,path); return rel === '' || (!isAbsolute(rel) && rel !== '..' && !rel.startsWith('..'+sep)); };

function memberPath(path) {
  assert.ok(typeof path === 'string' && path.length > 0 && !path.includes('\\') && !path.includes(':') && !path.startsWith('/') && ![...path].some(character => character.codePointAt(0) < 32),'MEMBER_PATH');
  assert.ok(path.split('/').every(part => part && part !== '.' && part !== '..' && !/[. ]$/u.test(part) && !/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/iu.test(part)), 'MEMBER_PATH');
  return path;
}
async function plain(path, missing=false) {
  for (let current=resolve(path);;current=dirname(current)) {
    try { assert.equal((await lstat(current)).isSymbolicLink(),false,'SYMLINK: '+current); }
    catch (error) { if (!(missing && error.code === 'ENOENT')) throw error; }
    if (current===dirname(current)) break;
  }
}
async function fingerprint(path) {
  await plain(path); const stat=await lstat(path); assert.ok(stat.isFile(),'FILE_REQUIRED: '+path);
  const hash=createHash('sha256'); let bytes=0;
  for await (const chunk of createReadStream(path)) { hash.update(chunk); bytes+=chunk.length; }
  return { bytes,sha256:hash.digest('hex') };
}
async function inventory(root) {
  const rows=[];
  async function walk(folder,prefix='') {
    for (const item of (await readdir(folder,{withFileTypes:true})).sort((a,b)=>a.name.localeCompare(b.name,'en'))) {
      const name=prefix+item.name, path=join(folder,item.name); memberPath(name);
      assert.equal(item.isSymbolicLink(),false,'SYMLINK: '+path);
      if(item.isDirectory()) await walk(path,name+'/');
      else { assert.ok(item.isFile(),'FILE_REQUIRED: '+path); rows.push(name); }
    }
  }
  await walk(root); return rows.sort();
}
function parseManifest(raw) {
  const m=JSON.parse(utf8(raw));
  assert.equal(m.schemaVersion,1,'MANIFEST_SCHEMA'); assert.equal(m.task,'T09.3','MANIFEST_TASK');
  assert.equal(m.archiveRoot,ARCHIVE_ROOT,'ARCHIVE_ROOT'); assert.equal(m.profile,'full','MANIFEST_PROFILE');
  assert.equal(m.selfDigestExcluded,MANIFEST_NAME,'MANIFEST_SELF');
  assert.ok(m.runtime && typeof m.runtime.electron==='string' && typeof m.runtime.python==='string','MANIFEST_RUNTIME');
  assert.ok(typeof m.appVersion==='string' && Array.isArray(m.entries) && m.entries.length>0,'MANIFEST_ENTRIES');
  const seen=new Set(); let total=raw.length;
  for(const row of m.entries) {
    memberPath(row.path); const key=row.path.toLowerCase(); assert.ok(!seen.has(key),'DUPLICATE_MEMBER: '+row.path); seen.add(key);
    assert.notEqual(key,MANIFEST_NAME.toLowerCase(),'MANIFEST_SELF');
    assert.ok(ROLES.includes(row.role),'MANIFEST_ROLE');
    assert.ok(Number.isSafeInteger(row.bytes)&&row.bytes>=0&&/^[0-9a-f]{64}$/u.test(row.sha256),'MANIFEST_PIN'); total+=row.bytes;
  }
  assert.ok(Number.isSafeInteger(total),'MANIFEST_TOTAL');
  assert.equal(m.declaredEntries,m.entries.length+1,'MANIFEST_COUNT'); assert.equal(m.declaredBytes,total,'MANIFEST_TOTAL');
  assert.ok(seen.has(README_NAME.toLowerCase())&&seen.has('out/renderer/index.html'),'MANIFEST_REQUIRED');
  return m;
}
function rendererReference(from,specifier) {
  assert.ok(typeof specifier==='string' && specifier.length>0 && !specifier.includes("\\") && ![...specifier].some(character => character.codePointAt(0) <= 32),'RENDERER_REFERENCE');
  assert.ok(!specifier.includes(':')&&!specifier.startsWith('/')&&!specifier.includes('%')&&!specifier.includes('?')&&!specifier.includes('#'),'RENDERER_REFERENCE: '+specifier);
  const target=posix.normalize(posix.join(posix.dirname(from),specifier));
  assert.ok(target!=='..'&&!target.startsWith('../'),'RENDERER_ESCAPE'); memberPath(target); return target;
}
function attributes(tag) {
  const result={}; for(const match of tag.matchAll(/([\w-]+)\s*=\s*(["'])(.*?)\2/gsu)) result[match[1].toLowerCase()]=match[3]; return result;
}
function references(path,text) {
  const refs=[];
  if(path.endsWith('.html')) {
    assert.ok(!/<base\b/iu.test(text),'RENDERER_BASE');
    assert.ok(!/<(?:iframe|object|embed|img|source|audio|video|style)\b/iu.test(text),'RENDERER_HTML_RESOURCE'); let modules=0;
    for(const match of text.matchAll(/<script\b[^>]*>/giu)) { const a=attributes(match[0]); assert.ok(a.src,'RENDERER_INLINE_SCRIPT'); if(a.type==='module')modules++; refs.push(a.src); }
    assert.ok(modules>0,'RENDERER_MODULE_ENTRY');
    for(const match of text.matchAll(/<link\b[^>]*>/giu)) { const a=attributes(match[0]); if(['stylesheet','modulepreload','preload','icon'].includes(a.rel)) { assert.ok(a.href,'RENDERER_LINK'); refs.push(a.href); } }
  } else if(path.endsWith('.js')) {
    const ast=ts.createSourceFile(path,text,ts.ScriptTarget.Latest,true,ts.ScriptKind.JS); assert.equal(ast.parseDiagnostics.length,0,'RENDERER_JS_PARSE');
    const add=node=>{ assert.ok(node&&ts.isStringLiteralLike(node),'RENDERER_DYNAMIC_MODULE'); refs.push(node.text); };
    function visit(node) {
      if((ts.isImportDeclaration(node)||ts.isExportDeclaration(node))&&node.moduleSpecifier)add(node.moduleSpecifier);
      if(ts.isCallExpression(node)&&node.expression.kind===ts.SyntaxKind.ImportKeyword){ assert.equal(node.arguments.length,1,'RENDERER_DYNAMIC_MODULE');add(node.arguments[0]); }
      if(ts.isNewExpression(node)&&ts.isIdentifier(node.expression)&&node.expression.text==='URL'&&node.arguments?.length===2&&node.arguments[1].getText(ast)==='import.meta.url')add(node.arguments[0]);
      ts.forEachChild(node,visit);
    }
    visit(ast);
  } else if(path.endsWith('.css')) {
    for(const match of text.matchAll(/url\(\s*(["']?)(.*?)\1\s*\)/giu)) if(!match[2].startsWith('data:'))refs.push(match[2]);
    for(const match of text.matchAll(/@import\s+(["'])(.*?)\1/giu)) refs.push(match[2]);
  }
  return refs.map(specifier=>rendererReference(path,specifier));
}
async function rendererClosure(build,allFiles) {
  const found=new Set(allFiles), selected=new Map(), todo=['index.html'];
  while(todo.length) {
    const path=todo.pop(); if(selected.has(path))continue;
    assert.ok(found.has(path),'RENDERER_MISSING: '+path);
    assert.ok(/\.(html|js|css)$/u.test(path)&&!EXCLUSIONS.some(row=>row.pattern.test(path)),'RENDERER_EXCLUDED: '+path);
    const raw=await readFile(join(build,path)); assert.ok(raw.length>0&&raw.length<=33554432,'RENDERER_SIZE');
    selected.set(path,raw); todo.push(...references(path,utf8(raw)));
  }
  return selected;
}
function metadata(base,baseReadme,renderer) {
  const m=structuredClone(base), template=utf8(baseReadme);
  assert.ok(!template.includes(candidateReadmeMarker),'README_ALREADY_CANDIDATE');
  assert.ok(template.includes(`entries=${base.declaredEntries}`)&&template.includes(`unpacked-bytes=${base.declaredBytes}`),'README_FACTS');
  assert.ok(template.includes(`共 ${base.declaredEntries} 个文件`),'README_COUNT');
  assert.ok(/^按角色分：.*。\r?$/mu.test(template),'README_ROLES');
  m.entries=m.entries.filter(row=>!row.path.startsWith(rendererPrefix));
  for(const [path,raw] of renderer)m.entries.push({path:rendererPrefix+path,role:'app',...digest(raw)});
  m.entries.sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0); m.declaredEntries=m.entries.length+1;
  const counts={generated:1};for(const row of m.entries)counts[row.role]=(counts[row.role]??0)+1;
  const roleText=ROLES.filter(role=>counts[role]).map(role=>role+' '+counts[role]).join('，');
  const readmePin=m.entries.find(row=>row.path===README_NAME); let total=base.declaredBytes;
  for(let round=0;round<20;round++) {
    const text=candidateReadmeHeader+template.replaceAll(String(base.declaredBytes),String(total))
      .replace(`entries=${base.declaredEntries}`,`entries=${m.declaredEntries}`)
      .replace(`共 ${base.declaredEntries} 个文件`,`共 ${m.declaredEntries} 个文件`)
      .replace(/^按角色分：.*。\r?$/mu,'按角色分：'+roleText+'。');
    const readme=Buffer.from(text);Object.assign(readmePin,digest(readme));m.declaredBytes=total;
    const raw=json(m), next=m.entries.reduce((sum,row)=>sum+row.bytes,raw.length);
    if(next===total){parseManifest(raw);return {manifest:m,raw,readme};}total=next;
  }
  throw Error('METADATA_FIXED_POINT');
}

/** Stage a new software-only candidate; neither source files nor existing outputs are overwritten. */
export async function stageUiCandidate({source,build,destination,evidence,sourceCommit}) {
  assert.match(sourceCommit??'',/^[0-9a-f]{40}$/u,'SOURCE_COMMIT');
  const options={source,build,destination,evidence};
  for(const [key,path]of Object.entries(options)){assert.ok(typeof path==='string'&&path.length>0,'PATH_REQUIRED: '+key);options[key]=resolve(path);}
  ({source,build,destination,evidence}=options);
  for(const [index,a]of Object.values(options).entries())for(const b of Object.values(options).slice(index+1))assert.ok(!within(a,b)&&!within(b,a),'PATH_OVERLAP');
  for(const path of [source,build,destination,evidence])await plain(path,true);
  assert.ok(!(await exists(destination)),'DESTINATION_EXISTS');assert.ok(!(await exists(evidence)),'EVIDENCE_EXISTS');
  const baselineRaw=await readFile(join(source,MANIFEST_NAME)),base=parseManifest(baselineRaw);
  assert.equal(basename(destination),base.archiveRoot,'ARCHIVE_ROOT');
  const sourceFiles=await inventory(source),buildFiles=await inventory(build),sourceSet=new Set(sourceFiles);
  const listed=new Set(base.entries.map(row=>row.path));listed.add(MANIFEST_NAME);
  for(const row of base.entries){assert.ok(sourceSet.has(row.path),'SOURCE_PAYLOAD_MISSING: '+row.path);assert.deepEqual(await fingerprint(join(source,row.path)),{bytes:row.bytes,sha256:row.sha256},'SOURCE_PAYLOAD: '+row.path);}
  const excludedSourceFiles=[];for(const path of sourceFiles.filter(path=>!listed.has(path)))excludedSourceFiles.push({path,...await fingerprint(join(source,path))});
  const renderer=await rendererClosure(build,buildFiles),excludedBuildFiles=[];
  for(const path of buildFiles.filter(path=>!renderer.has(path)))excludedBuildFiles.push({path,...await fingerprint(join(build,path))});
  const next=metadata(base,await readFile(join(source,README_NAME)),renderer);
  const unchanged=base.entries.filter(row=>!row.path.startsWith(rendererPrefix)&&row.path!==README_NAME);
  for(const row of unchanged)assert.deepEqual(next.manifest.entries.find(item=>item.path===row.path),row,'NON_RENDERER_DRIFT');
  const receipt={task:'WB08-UI-INTEGRATION-20261023',status:'staging',sourceCommit,sourceCommitVerification:'caller-supplied-unverified-by-staging',...options,softwareOnly:true,companionNoticesCopied:false,
    noticePolicy:'Only manifest-listed software notices are retained; sibling notice directories and unlisted root files are not merged. No inflection ZIP composition.',
    sourceManifest:digest(baselineRaw),candidateManifest:digest(next.raw),excludedSourceFiles,excludedBuildFiles,
    replacedRenderer:base.entries.filter(row=>row.path.startsWith(rendererPrefix)).map(row=>row.path),
    rendererEntries:next.manifest.entries.filter(row=>row.path.startsWith(rendererPrefix)),unchangedEntries:unchanged.length,
    candidateEntries:next.manifest.declaredEntries,candidateBytes:next.manifest.declaredBytes,
    functionalAcceptance:false,formalAcceptance:false,distributionAllowed:false,productionReady:false};
  await mkdir(dirname(destination),{recursive:true});await plain(dirname(destination));await mkdir(destination);
  try {
    for(const row of next.manifest.entries) {
      const target=join(destination,row.path);await mkdir(dirname(target),{recursive:true});await plain(dirname(target));
      if(row.path.startsWith(rendererPrefix))await writeFile(target,renderer.get(row.path.slice(rendererPrefix.length)),{flag:'wx'});
      else if(row.path===README_NAME)await writeFile(target,next.readme,{flag:'wx'});
      else {await plain(join(source,row.path));await copyFile(join(source,row.path),target,1);}
      assert.deepEqual(await fingerprint(target),{bytes:row.bytes,sha256:row.sha256},'CANDIDATE_PAYLOAD: '+row.path);
    }
    // The manifest is the final candidate payload written, after all carried bytes passed verification.
    await writeFile(join(destination,MANIFEST_NAME),next.raw,{flag:'wx'});
    assert.deepEqual(await readFile(join(source,MANIFEST_NAME)),baselineRaw,'SOURCE_MANIFEST_DRIFT');
    for(const row of base.entries)assert.deepEqual(await fingerprint(join(source,row.path)),{bytes:row.bytes,sha256:row.sha256},'SOURCE_CHANGED: '+row.path);
    assert.deepEqual(await inventory(destination),[...next.manifest.entries.map(row=>row.path),MANIFEST_NAME].sort(),'CANDIDATE_MEMBERS');
    receipt.status='passed';receipt.sourceReverified=true;receipt.candidatePayloadVerified=next.manifest.entries.length;
    await mkdir(dirname(evidence),{recursive:true});await plain(dirname(evidence));await writeFile(evidence,json(receipt),{flag:'wx'});return receipt;
  } catch(error) {
    receipt.status='failed';receipt.error=String(error.message);receipt.partialDestinationPreserved=true;
    if(!(await exists(evidence))){await mkdir(dirname(evidence),{recursive:true});await plain(dirname(evidence));await writeFile(evidence,json(receipt),{flag:'wx'});}throw error;
  }
}

function cli(argv) {
  const names=new Map([['source','source'],['build','build'],['destination','destination'],['evidence','evidence'],['source-commit','sourceCommit']]),options={};
  for(let index=0;index<argv.length;index+=2){const name=argv[index].replace(/^--/u,'');assert.ok(argv[index].startsWith('--')&&names.has(name)&&argv[index+1]&&!Object.hasOwn(options,names.get(name)),'CLI_ARGUMENT');options[names.get(name)]=argv[index+1];}
  assert.equal(Object.keys(options).length,names.size,'CLI_ARGUMENT');return options;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  stageUiCandidate(cli(process.argv.slice(2))).then(receipt=>console.log(JSON.stringify({status:receipt.status,evidence:receipt.evidence,candidateManifest:receipt.candidateManifest}))).catch(error=>{console.error(error);process.exitCode=1;});
}
