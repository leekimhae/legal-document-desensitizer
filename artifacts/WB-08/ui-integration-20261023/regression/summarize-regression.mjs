// Run only after run-full.mjs has produced both terminal result files.
// This script never launches tests and never reads current Git HEAD or product files.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';

const defaultDirectory=dirname(fileURLToPath(import.meta.url));
const hash=raw=>createHash('sha256').update(raw).digest('hex');
const jsonRaw=value=>Buffer.from(JSON.stringify(value,null,2)+'\n');
const ansi=/\u001b\[[0-?]*[ -/]*[@-~]/gu;
const plain=line=>line.replace(ansi,'').replace(/[\r\n]+$/u,'');
const countKeys=['tests','suites','pass','fail','cancelled','skipped','todo'];

/** Pure text parsing. Summary groups and raw failure blocks retain their original line ranges. */
export function parseCompletedLog(text) {
  const lines=text.match(/[^\n]*(?:\n|$)/gu)??[];
  if(lines.at(-1)==='')lines.pop();
  const markers=[];
  for(let index=0;index<lines.length;index++)if(/^\s*✖ failing tests:\s*$/u.test(plain(lines[index])))markers.push(index);
  const marker=markers.at(-1)??-1,summaryLimit=marker<0?lines.length:marker;
  const summaries=[],issues=[];
  for(let index=0;index<summaryLimit;index++) {
    if(!/^(?:ℹ|#)\s+tests\s+\d+\s*$/u.test(plain(lines[index])))continue;
    const start=index,values={};let end=index,complete=false;
    for(;end<summaryLimit;end++) {
      const match=/^(?:ℹ|#)\s+(tests|suites|pass|fail|cancelled|skipped|todo|duration_ms)\s+(\d+(?:\.\d+)?)\s*$/u.exec(plain(lines[end]));
      if(!match)break;
      if(Object.hasOwn(values,match[1]))break;
      values[match[1]]=Number(match[2]);
      if(match[1]==='duration_ms'){end++;complete=countKeys.every(key=>Number.isSafeInteger(values[key]));break;}
    }
    const raw=lines.slice(start,end).join('');
    summaries.push({ordinal:summaries.length+1,lineStart:start+1,lineEnd:end,complete,counts:Object.fromEntries(countKeys.map(key=>[key,values[key]??null])),reportedDurationMs:values.duration_ms??null,rawSummary:raw});
    if(!complete)issues.push(`Incomplete summary group at stdout line ${start+1}; missing counts are null, not zero.`);
    index=Math.max(index,end-1);
  }
  const failureDetails=[];
  if(marker>=0) {
    const starts=[];
    for(let index=marker+1;index<lines.length;index++)if(/^\s*test at\s+\S/u.test(plain(lines[index])))starts.push(index);
    for(let number=0;number<starts.length;number++) {
      const start=starts[number],end=starts[number+1]??lines.length;
      const locationText=plain(lines[start]).replace(/^\s*test at\s+/u,''),location=/^(.*):(\d+):(\d+)$/u.exec(locationText);
      let titleIndex=-1,title=null;
      for(let index=start+1;index<end;index++)if(/^\s*✖\s+/u.test(plain(lines[index]))){titleIndex=index;title=plain(lines[index]).replace(/^\s*✖\s+/u,'');break;}
      const titleMatch=title===null?null:/^(.*?)(?:\s+\((\d+(?:\.\d+)?)(ms|s)\))?$/u.exec(title);
      const rawBlock=lines.slice(start,end).join(''),rawErrorBlock=lines.slice(titleIndex<0?start+1:titleIndex+1,end).join('');
      failureDetails.push({ordinal:number+1,lineStart:start+1,lineEnd:end,location:{raw:locationText,path:location?.[1]??null,line:location?Number(location[2]):null,column:location?Number(location[3]):null},name:titleMatch?.[1]??null,rawTitle:title,reportedDurationMs:titleMatch?.[2]?Number(titleMatch[2])*(titleMatch[3]==='s'?1000:1):null,rawFailureBlock:rawBlock,rawErrorBlock,rawFailureBlockSha256:hash(Buffer.from(rawBlock,'utf8'))});
      if(!title)issues.push(`Failure block at stdout line ${start+1} has no recognized title; raw bytes are retained as UTF-8 text.`);
    }
    if(starts.length===0)issues.push('The final failing-tests section contains no recognized test-at blocks; its full raw text is retained.');
  }
  const complete=summaries.filter(row=>row.complete),totals=complete.length?Object.fromEntries(countKeys.map(key=>[key,complete.reduce((n,row)=>n+row.counts[key],0)])):null;
  if(summaries.length===0)issues.push('No final Node test summary group was recorded; test counts are unavailable, not zero.');
  if((totals?.fail??0)>0&&marker<0)issues.push('Reported failed tests are nonzero but the final failing-tests section is absent.');
  return {summaryGroups:summaries,observedTotals:totals,reportedTestDurationMs:complete.length?complete.reduce((n,row)=>n+row.reportedDurationMs,0):null,
    countScope:'Sum of complete Node summary groups in this completed command stdout; these are reported counts, not deduplicated test identities.',
    finalFailingSection:marker<0?null:{lineStart:marker+1,lineEnd:lines.length,earlierMarkers:markers.length-1,raw:lines.slice(marker).join('')},
    failureDetails,extractedFailureBlocks:failureDetails.length,parseIssues:issues};
}

function terminalRecord(record,label) {
  assert.ok(record&&typeof record==='object'&&!Array.isArray(record),`${label}: terminal record required`);
  assert.ok(Number.isInteger(record.exitCode)||(record.exitCode===null&&typeof record.signal==='string'&&record.signal),`${label}: terminal exitCode/signal required`);
  const start=Date.parse(record.startedAt),end=Date.parse(record.finishedAt);
  assert.ok(Number.isFinite(start)&&Number.isFinite(end)&&end>=start,`${label}: valid start and finish timestamps required`);
  assert.ok(typeof record.command==='string'&&record.command,`${label}: command required`);
  assert.ok(Number.isInteger(record.pid)&&record.pid>0,`${label}: owned process id required`);
  return {startedAt:record.startedAt,finishedAt:record.finishedAt,durationMs:end-start,exitCode:record.exitCode,signal:record.signal??null,command:record.command,pid:record.pid};
}
function fence(text){const runs=text.match(/`+/gu)??[];const mark='`'.repeat(Math.max(3,...runs.map(run=>run.length+1)));return mark+'text\n'+text+(text.endsWith('\n')?'':'\n')+mark;}
function escapeMarkdown(text){return String(text??'(unparsed test name)').replace(/[\\`*_{}\[\]<>]/gu,'\\$&');}

export function summarizeRegression(directory=defaultDirectory) {
  const root=resolve(directory),inputPins=[];
  // Check both terminal files before reading any stdout/stderr, including a previous run's logs.
  for(const name of ['full-test-result.json','regression-result.json'])assert.ok(existsSync(join(root,name)),`RESULTS_NOT_COMPLETE: ${name} is missing; do not parse an active log stream`);
  const read=name=>{const raw=readFileSync(join(root,name));inputPins.push({path:name,bytes:raw.length,sha256:hash(raw)});return raw;};
  const readJson=name=>JSON.parse(read(name));
  const full=readJson('full-test-result.json'),regression=readJson('regression-result.json');
  terminalRecord(full,'full-test');assert.ok(isDeepStrictEqual(regression.full,full),'RESULT_GENERATION_MISMATCH: regression.full differs from full-test-result.json');
  assert.ok(Object.hasOwn(regression,'demo'),'REGRESSION_INCOMPLETE: explicit demo result or null required');
  const records=[['full-test',full]];
  if(regression.demo!==null){assert.ok(existsSync(join(root,'demo-test-result.json')),'REGRESSION_INCOMPLETE: separate Demo result missing');const demo=readJson('demo-test-result.json');terminalRecord(demo,'demo-test');assert.ok(isDeepStrictEqual(demo,regression.demo),'RESULT_GENERATION_MISMATCH: Demo receipt differs');records.push(['demo-test',demo]);}
  const starts=new Map();
  // Start receipts must match terminal receipts, so stale result files cannot authorize live-log parsing.
  for(const [label,record]of records){const start=readJson(label+'-start.json');assert.equal(start.startedAt,record.startedAt,'RESULT_GENERATION_MISMATCH: '+label);assert.equal(start.pid,record.pid,'RESULT_GENERATION_MISMATCH: '+label);assert.equal(start.command,record.command,'RESULT_GENERATION_MISMATCH: '+label);assert.match(start.sourceCommit??'',/^[a-f0-9]{40}$/u);starts.set(label,start);}
  const sourceContextRecord=readJson('full-run-input-stability.json');
  const sourceContextPin=inputPins.find(row=>row.path==='full-run-input-stability.json');
  assert.match(sourceContextRecord.CurrentHead??'',/^[a-f0-9]{40}$/u,'SOURCE_CONTEXT_HEAD');
  const sourceContext={...sourceContextPin,record:sourceContextRecord,
    runStartCommit:starts.get('full-test').sourceCommit,runStartCwd:starts.get('full-test').cwd,
    fullTreePinnedForEntireRun:false,
    interpretation:'The saved stability record concerns product/test/tool inputs. Documentation and fixed evidence were committed during the run; the entire tree was not held at the run-start commit. This parser preserves that assertion and its raw hash without independently replaying Git checks.'};
  const commands=[];
  for(const [label,record]of records){
    const stdout=read(label+'.stdout.log'),stderr=read(label+'.stderr.log');
    assert.ok(Buffer.from(stdout.toString('utf8'),'utf8').equals(stdout),`INVALID_UTF8: ${label}.stdout.log; retain original bytes for manual parsing`);
    commands.push({label,...terminalRecord(record,label),sourceCommit:starts.get(label).sourceCommit,cwd:starts.get(label).cwd,startReceiptPath:label+'-start.json',stdout:{path:label+'.stdout.log',...inputPins.find(row=>row.path===label+'.stdout.log')},stderr:{path:label+'.stderr.log',bytes:stderr.length,sha256:hash(stderr)},...parseCompletedLog(stdout.toString('utf8'))});
  }
  const observedGroups=commands.flatMap(command=>command.summaryGroups.filter(group=>group.complete));
  const first=commands[0],last=commands.at(-1);
  const summary={schemaVersion:1,task:'WB08-UI-INTEGRATION-20261023',scope:'Completed command logs only; factual counts and raw final failure blocks, with no cause classification or gate promotion',
    terminalReceiptsValidated:true,startAndFinishGenerationsMatched:true,regressionScope:regression.scope??null,
    sourceCommit:first.sourceCommit,sourceCommitMeaning:'full-test run-start commit only, not a whole-tree pin for the entire run',fullRunStart:{sourceCommit:first.sourceCommit,cwd:first.cwd,command:first.command,startedAt:first.startedAt,pid:first.pid},sourceContext,allCommandsExitZero:commands.every(command=>command.exitCode===0),
    elapsedWallMs:Date.parse(last.finishedAt)-Date.parse(first.startedAt),summedCommandDurationMs:commands.reduce((n,command)=>n+command.durationMs,0),
    separateDemoRun:regression.demo!==null,demoAbsentMeaning:regression.demo===null?'No separate Demo fallback run is recorded; inspect full command summary groups for its actual coverage.':null,
    observedTotals:observedGroups.length?Object.fromEntries(countKeys.map(key=>[key,observedGroups.reduce((n,group)=>n+group.counts[key],0)])):null,
    countScope:'Reported complete summary groups across these terminal commands; no inferred missing counts and no test identity deduplication.',
    extractedFailureBlocks:commands.reduce((n,command)=>n+command.extractedFailureBlocks,0),
    functionalAcceptance:false,formalAcceptance:false,cleanEnvironmentVerified:false,distributionAllowed:false,productionReady:false,wb09HandoffReady:false,
    parser:{path:'summarize-regression.mjs',sha256:hash(readFileSync(fileURLToPath(import.meta.url)))},inputs:inputPins,commands};
  const markdown=['# Completed regression failure details','',`Run-start source commit: ${summary.sourceCommit}`,'',`Command exit codes: ${commands.map(command=>command.label+'='+String(command.exitCode)).join(', ')}`,'',
    'This file preserves factual final failure blocks. It does not classify causes, rerun tests, or promote functional, clean-machine, distribution or freeze gates.','',
    'Documentation and fixed evidence were committed during the run. The saved source context reports product/test/tool input stability; it does not pin the entire tree to the run-start commit.','',
    'Source context: '+sourceContext.path+'; raw SHA-256: '+sourceContext.sha256+'.',
    'Saved source-context note: '+escapeMarkdown(sourceContextRecord.Note??''),''];
  for(const command of commands){
    markdown.push('## '+command.label,'',`Exit code: ${command.exitCode}; signal: ${command.signal??'none'}; elapsed: ${command.durationMs} ms.`,
      'Command cwd from its start receipt: '+escapeMarkdown(command.cwd)+'.',
      `Stdout SHA-256: ${command.stdout.sha256}; stderr SHA-256: ${command.stderr.sha256}.`,'',
      'Complete reported summary groups: '+command.summaryGroups.filter(group=>group.complete).length+'. Extracted final failure blocks: '+command.extractedFailureBlocks+'.','');
    for(const issue of command.parseIssues)markdown.push('- Parser observation: '+escapeMarkdown(issue));
    if(command.parseIssues.length)markdown.push('');
    if(!command.finalFailingSection)markdown.push('No final “✖ failing tests:” section was recorded. This is a parsing fact, not an inferred pass.','');
    for(const failure of command.failureDetails){markdown.push('### '+failure.ordinal+'. '+escapeMarkdown(failure.name),'',`Source stdout lines: ${failure.lineStart}–${failure.lineEnd}.`,'',fence(failure.rawFailureBlock),'');}
    if(command.finalFailingSection&&command.failureDetails.length===0)markdown.push(fence(command.finalFailingSection.raw),'');
  }
  // Re-read all selected inputs before writing, so modifications during parsing fail closed.
  for(const pin of inputPins){const raw=readFileSync(join(root,pin.path));assert.equal(raw.length,pin.bytes,'INPUT_CHANGED: '+pin.path);assert.equal(hash(raw),pin.sha256,'INPUT_CHANGED: '+pin.path);}
  const outputs=[['regression-summary.json',jsonRaw(summary)],['failure-details.md',Buffer.from(markdown.join('\n'))]];
  for(const [name,raw]of outputs)if(existsSync(join(root,name)))assert.ok(readFileSync(join(root,name)).equals(raw),'EXISTING_OUTPUT_DIFFERS: '+name);
  for(const [name,raw]of outputs)if(!existsSync(join(root,name)))writeFileSync(join(root,name),raw,{flag:'wx'});
  return {outputDirectory:root,commands:commands.map(command=>({label:command.label,exitCode:command.exitCode,durationMs:command.durationMs,observedTotals:command.observedTotals,extractedFailureBlocks:command.extractedFailureBlocks,parseIssues:command.parseIssues})),outputs:outputs.map(([path,raw])=>({path,bytes:raw.length,sha256:hash(raw)}))};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  assert.ok(process.argv.length===2||(process.argv.length===4&&process.argv[2]==='--directory'),'Usage: node summarize-regression.mjs [--directory <completed-run-directory>]');
  try{console.log(JSON.stringify(summarizeRegression(process.argv[3]??defaultDirectory),null,2));}catch(error){console.error(error);process.exitCode=1;}
}
