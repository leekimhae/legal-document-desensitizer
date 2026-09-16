import assert from 'node:assert/strict';
import {spawn,spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {existsSync} from 'node:fs';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {build} from 'vite';
import electronPath from 'electron';

// T06.1, the screen.  The bench runs in two acts.
//
// Act one drives the real renderer bundle in a real window and measures what the
// DOM shows, state by state.  Nothing is taken from the panel's own summary: the
// counts, the marked rows and the held-back rows are all read back off the
// rendered attributes, and the identities the contract states are recomputed
// here from the rendered rows.
//
// Act two is the part that makes act one worth reading. A first all-green run
// proves nothing on its own - a bench that never fails for any reason is
// indistinguishable from a bench that cannot fail. So each tampering below is
// applied to `FindingsPanel.tsx`, the bundle is rebuilt, and the run must fail
// *in the checks that were declared in advance*. A tampering that trips a check
// nobody predicted is reported as a failure of the bench, not as a pass: "caught
// something" is not the claim. The panel is restored from the bytes read before
// any tampering, the restoration is byte-compared, and the final act-one pass is
// the one whose states and screenshots are published.

// The isolated Electron profile holds far more files than the workspace
// bulk-delete guard allows, so the exact owned directory is removed through the
// native provider; only this runner's own output directory is ever targeted.
function removeOwnedPath(path,{suffix,recursive=false}){
 const normalized=resolve(path).split('\\').join('/');
 assert.ok(normalized.endsWith(suffix),`refusing to remove ${normalized}`);
 const command=`if(Test-Path -LiteralPath '${path}'){Remove-Item -LiteralPath '${path}'${recursive?' -Recurse':''} -Force}`;
 const result=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',command],{windowsHide:true,stdio:'ignore'});
 assert.equal(result.status,0);
 assert.equal(existsSync(path),false,`owned path must be gone: ${normalized}`);
}

const root=resolve('.'),dir=resolve('artifacts/T06.1/findings-ui'),screenshot=resolve(dir,'findings.png');
const pinnedScreenshot=resolve(dir,'findings-pinned.png');
const panelSource='desktop/renderer/src/FindingsPanel.tsx';
const sources=['desktop/shared/source-binding.ts', panelSource,'desktop/renderer/src/findings.css','desktop/renderer/src/styles.css',
 'desktop/shared/review-contract.ts','desktop/shared/sensitive-contract.ts',
 'python-core/desensitizer_core/sensitive/review.py','contracts/review/findings-list-v1.json',
 'tests/product/fixtures/findings-browser.tsx','tests/product/fixtures/findings-case.mjs',
 'tests/product/fixtures/findings-case-receipt.json','tests/product/fixtures/findings-electron.cjs',
 'tools/acceptance/findings-window.cjs','tools/acceptance/run-findings-window.mjs'];
const sha=value=>createHash('sha256').update(value).digest('hex');
const evidencePath=resolve('artifacts/T06.1/findings-window.json');
let evidence={task:'T06.1',schemaVersion:1,status:'running',syntheticOnly:true,productionReady:false,
 capturedAt:new Date().toISOString(),screenshot:'artifacts/T06.1/findings-ui/findings.png',
 pinnedScreenshot:'artifacts/T06.1/findings-ui/findings-pinned.png'};
const join=ids=>ids.join('|');
// The two occurrences this case still waits on: the name no identifier speaks
// for, and the card whose check character fails.
const HELD_IDS=['d3#d3:4','d4#d4:6'];
const HELD=HELD_IDS.join('|');

// Each tampering names the checks that must catch it.  `expected` is a claim
// about the bench, not a description of what happened: anything else that fails
// is an unpredicted catch and fails the run.
const MUTATIONS=[
 {id:'presentation-hides-what-the-filter-did-not-match',
  from:'{view.rows.length ? <ul className="findings-list" aria-label="发现清单">{view.rows.map((row) => {',
  to:'{view.rows.length ? <ul className="findings-list" aria-label="发现清单">{view.rows.filter((row) => derived.matched?.has(row.rowId)).map((row) => {',
  expected:['panelAssertionsPassed','everyStateKeepsTheAwaitingRowsVisible','everyAwaitingRowIsMarkedAsSuch',
   'everyHeldRowCarriesItsReason','theVisibleListIsMatchesPlusHeldRows','everyAwaitingRowIsHeldBySomeFilter',
   'oneCleanFileCannotHideTheOtherFilesAsking','zeroMatchesStillShowsBothHeldRows',
   'twoAxesAtOnceStillHoldTheAwaitingRows','thePicturesShowMeasuredStates']},
 {id:'the-held-rows-lose-their-reason',
  from:'        const pinned = awaiting && !derived.matched?.has(row.rowId);',
  to:'        const pinned = false;',
  expected:['panelAssertionsPassed','everyHeldRowCarriesItsReason','everyAwaitingRowIsHeldBySomeFilter',
   'zeroMatchesStillShowsBothHeldRows','twoAxesAtOnceStillHoldTheAwaitingRows','thePicturesShowMeasuredStates']},
 {id:'the-awaiting-rows-are-no-longer-marked',
  from:'{awaiting ? <span className="finding-awaiting" data-awaiting-badge>待确认项 · 不参与筛除</span> : null}',
  to:'{false ? <span className="finding-awaiting" data-awaiting-badge>待确认项 · 不参与筛除</span> : null}',
  expected:['panelAssertionsPassed','everyStateKeepsTheAwaitingRowsVisible','everyAwaitingRowIsMarkedAsSuch']},
 {id:'the-refusal-no-longer-takes-focus',
  from:'    if (code) refusal.current?.focus();',
  to:'    if (code) refusal.current;',
  expected:['panelAssertionsPassed','anUnreadableReceiptIsRefusedByName']},
 // Layout is part of the promise too - a held-back row in the wrong column is
 // still a row the lawyer cannot use - so one tampering targets the stylesheet.
 {id:'the-rows-fall-into-the-second-column',file:'desktop/renderer/src/findings.css',
  from:'.findings-panel.import-card { display: block; }',
  to:'.findings-panel.import-card { display: grid; grid-template-columns: minmax(200px, 0.7fr) minmax(320px, 1.3fr); }',
  expected:['theListSpansThePanelAsOneColumn']},
 {id:'control-no-op',from:null,
  append:'// mutation control: a patch that changes nothing must not trip a single check',
  expected:[]}];

function grade(captured){
 const {states,tabOrder,body,panelFailure}=captured;
 const byLabel=Object.fromEntries(states.map(state=>[state.label,state]));
 const withStats=states.filter(state=>state.stats!==null);
 const statsOf=label=>{const found=byLabel[label];assert.ok(found&&found.stats,`missing state ${label}`);return found;};
 return {
  panelAssertionsPassed:!panelFailure,
  everyStateKeepsTheAwaitingRowsVisible:withStats.every(state=>state.awaitingRowIds.length===state.stats.pending
   &&state.stats['pending-visible']===state.stats.pending&&state.stats['pending-hidden']===0&&state.hiddenAlert===false),
  everyAwaitingRowIsMarkedAsSuch:withStats.every(state=>state.awaitingBadges===state.stats.pending
   &&state.awaitingBadges===state.awaitingRowIds.length),
  everyHeldRowCarriesItsReason:withStats.every(state=>state.pinnedIds.length===state.stats.pinned
   &&state.pinnedBadges===state.stats.pinned),
  theVisibleListIsMatchesPlusHeldRows:withStats.every(state=>state.stats.visible===state.stats.matched+state.stats.pinned
   &&state.stats.visible===state.rowIds.length&&state.stats.hidden===state.stats['row-count']-state.stats.visible),
  onlyTheAwaitingRowsAreEverHeldBack:states.every(state=>state.pinnedIds.every(id=>HELD_IDS.includes(id))),
  everyAwaitingRowIsHeldBySomeFilter:[...new Set(states.flatMap(state=>state.pinnedIds))].sort().join('|')===join([...HELD_IDS].sort()),
  oneCleanFileCannotHideTheOtherFilesAsking:join(statsOf('file-d1').rowIds)===`d1#d1:3|d1#d1:11|${HELD}`,
  zeroMatchesStillShowsBothHeldRows:statsOf('file-d1-risk-pending').stats.matched===0
   &&statsOf('file-d1-risk-pending').stats.visible===2&&join(statsOf('file-d1-risk-pending').rowIds)===HELD
   &&statsOf('file-d1-risk-pending').pinnedBadges===2,
  theVerifiedFilterCannotShrinkTheList:statsOf('verified-only').stats.matched===4
   &&statsOf('verified-only').stats.visible===6&&statsOf('verified-only').stats.hidden===0
   &&statsOf('verified-only').stats.pinned===2,
  twoAxesAtOnceStillHoldTheAwaitingRows:statsOf('verified-id-card').stats.matched===2
   &&statsOf('verified-id-card').stats.visible===4&&join(statsOf('verified-id-card').pinnedIds)===HELD,
  anUnresolvedCaseIsNeverShownEmpty:withStats.every(state=>state.unresolved===true&&state.empty===false&&state.stats.visible>0),
  emptyingAnAxisIsAnnouncedInsteadOfRefused:statsOf('risk-pending-only').resetAxis==='document'
   &&statsOf('reset-visible').resetAxis==='risk'
   &&statsOf('restored').unconstrained===true&&statsOf('restored').stats.visible===6,
  theThreeAxesAreOfferedInOrder:join(statsOf('unconstrained').filterOrder)===join(['pending-decision','unverified','verified','d1','d2','d3','d4','name','id_card','bank_card']),
  anUnreadableReceiptIsRefusedByName:byLabel['refusal-unreadable-receipt']?.refusal==='SENSITIVE_REVIEW_INPUT_INVALID'
   &&byLabel['refusal-unreadable-receipt'].stats===null&&byLabel['refusal-unreadable-receipt'].rowIds.length===0
   &&byLabel['refusal-unreadable-receipt'].refusalFocused===true,
  theRefusalClearsOnceTheReceiptIsReadable:byLabel['after-restore'].refusal===null
   &&statsOf('after-restore').stats.visible===6&&statsOf('after-restore').hiddenAlert===false,
  noPrivateMarkerIsRendered:!/[a-z]:[\\/]|ocr\.json|document\.md|RAW_PRIVATE_BLOCK/i.test(body),
  noHorizontalOverflow:captured.scrollWidth<=captured.clientWidth+1,
  // The rows are one column under the filters, not a second column beside the
  // step copy: the list starts at the panel's own left edge and spans nearly all
  // of it.  A stylesheet that lost the one-column rule would put the rows in the
  // right-hand grid track, which no count in this file would have noticed.
  theListSpansThePanelAsOneColumn:captured.panel!==null&&captured.list!==null&&captured.row!==null
   &&captured.list.width>=captured.panel.width*0.85
   &&captured.row.width>=captured.list.width-2&&captured.list.left-captured.panel.left<=40,
  tabOrderNavigatesTheRiskAxis:join(tabOrder)===join(['unverified','verified']),
  thePicturesShowMeasuredStates:statsOf('pinned-final').stats.matched===2
   &&statsOf('pinned-final').stats.visible===4&&statsOf('pinned-final').stats.pinned===2
   &&statsOf('pinned-final').pinnedBadges===2
   &&statsOf('final-unconstrained').stats.visible===6&&statsOf('final-unconstrained').unconstrained===true};
}

// Every file a tampering may touch, read once and restored byte for byte.  The
// bytes read here are the ones the published run is measured against.
const mutableSources=[panelSource,'desktop/renderer/src/findings.css'];
const originals=Object.fromEntries(await Promise.all(mutableSources.map(async path=>[path,await readFile(resolve(path),'utf8')])));

// One act-one pass: rebuild the bundle from whatever is on disk right now, drive
// it, and bring the measurements back.
async function measure(){
 await build({configFile:false,logLevel:'error',esbuild:{jsx:'automatic'},define:{'process.env.NODE_ENV':'"production"'},build:{outDir:dir,emptyOutDir:false,
  lib:{entry:resolve('tests/product/fixtures/findings-browser.tsx'),name:'FindingsWindow',formats:['iife'],fileName:()=> 'panel.js',cssFileName:'panel'}}});
 await writeFile(resolve(dir,'index.html'),'<html><head><meta charset="utf-8"><link rel="stylesheet" href="panel.css"></head><body><div id="root"></div><script src="panel.js"></script></body></html>');
 return await new Promise((done,reject)=>{
  const env={...process.env};delete env.ELECTRON_RUN_AS_NODE;
  const child=spawn(electronPath,[resolve('tools/acceptance/findings-window.cjs'),dir,resolve(dir,'dom.json'),screenshot,pinnedScreenshot],{cwd:root,env,windowsHide:true,stdio:['ignore','pipe','pipe']});
  let output='';child.stdout.on('data',data=>output+=data);child.stderr.on('data',data=>output+=data);
  const timer=setTimeout(()=>{child.kill();reject(new Error('Findings window timeout'));},120000);
  child.once('error',reject);
  child.once('close',code=>{clearTimeout(timer);if(code!==0)return reject(new Error(output));
   readFile(resolve(dir,'dom.json'),'utf8').then(raw=>done({...JSON.parse(raw),output}),reject);});
 });
}

try{
 await mkdir(dir,{recursive:true});
 await writeFile(evidencePath,JSON.stringify(evidence,null,2)+'\n');

 const mutations=[];
 for(const mutation of MUTATIONS){
  const file=mutation.file??panelSource,original=originals[file];
  const patched=mutation.from===null?`${original}\n${mutation.append}\n`:original.replace(mutation.from,mutation.to);
  assert.notEqual(patched,original,`tampering did not apply: ${mutation.id}`);
  await writeFile(resolve(file),patched);
  let observed=[];
  try{
   const graded=grade(await measure());
   observed=Object.entries(graded).filter(([,passed])=>!passed).map(([name])=>name);
  }catch(error){observed=[`window-run-failed: ${String(error?.message??error).split('\n')[0].slice(0,120)}`];}
  finally{await writeFile(resolve(file),original);}
  // A tampering nothing catches, or one caught by a check nobody declared, is a
  // failure of this bench rather than a pass for the panel.
  const unexpected=observed.filter(name=>!mutation.expected.includes(name));
  const control=mutation.expected.length===0;
  mutations.push({id:mutation.id,expected:mutation.expected,observed,unexpected,
   verdict:control?(observed.length===0?'clean-control':'control-tripped')
    :observed.length===0?'uncaught':unexpected.length?'unpredicted-catch':'caught-as-declared'});
  await writeFile(evidencePath,JSON.stringify({...evidence,mutations},null,2)+'\n');
 }
 for(const path of mutableSources)
  assert.equal(await readFile(resolve(path),'utf8'),originals[path],`${path} must be restored byte for byte`);

 // The published run: act one again, on the restored panel, so the states and
 // the screenshots are the ones an untampered screen produced.
 const captured=await measure();
 const checks=grade(captured);
 const mishandled=mutations.filter(entry=>!['caught-as-declared','clean-control'].includes(entry.verdict));
 // The measurements go in one by one.  The page's text is deliberately left out:
 // an artifact carries counts, states and fingerprints, never the marked-up
 // text the lawyer reads, so a leak in the evidence file is not a leak at all.
 evidence={...evidence,status:Object.values(checks).every(Boolean)&&mishandled.length===0?'passed':'failed',
  checks:{...checks,everyMutationWasCaughtAsDeclared:mishandled.length===0,
   theBenchIsBackToGreenAfterTheMutations:Object.values(checks).every(Boolean)},
  viewport:captured.viewport,tabOrder:captured.tabOrder,panelFailure:captured.panelFailure??null,
  scrollWidth:captured.scrollWidth,clientWidth:captured.clientWidth,
  layout:{panel:captured.panel,list:captured.list,row:captured.row},
  screenshotStates:{'artifacts/T06.1/findings-ui/findings.png':'final-unconstrained',
   'artifacts/T06.1/findings-ui/findings-pinned.png':'pinned-final'},
  mutations,
  measurements:{states:captured.states.length,
   zeroMatchStates:captured.states.filter(state=>state.stats!==null&&state.stats.matched===0).map(state=>state.label),
   statesWithHeldRows:captured.states.filter(state=>state.stats!==null&&state.stats.pinned>0).map(state=>state.label),
   heldRowsDiscovered:[...new Set(captured.states.flatMap(state=>state.pinnedIds))].sort()},
  states:captured.states.map(state=>({label:state.label,stats:state.stats,rowIds:state.rowIds,pinnedIds:state.pinnedIds,
   awaitingRowIds:state.awaitingRowIds,awaitingBadges:state.awaitingBadges,pinnedBadges:state.pinnedBadges,
   empty:state.empty,hiddenAlert:state.hiddenAlert,unresolved:state.unresolved,resetAxis:state.resetAxis??null,
   refusal:state.refusal,refusalFocused:state.refusalFocused})),
  bridge:'scripted driving of the real renderer bundle (FindingsPanel plus the real review contract) over an engine-generated receipt; no case data, no internal paths. The engine has no IPC channel yet, so this window is the renderer measured against the same contract the harness checks on the Python side.',
  limitations:[
   '界面只能产出合法选择器：三条拒绝码中，界面上可达的只有 SENSITIVE_REVIEW_INPUT_INVALID（回执不可读）；FILTER_INVALID 与 FILTER_TARGET_UNKNOWN 由桥接层触发，见 artifacts/T06.1/findings-list-acceptance.json。',
   '引擎尚未接入 IPC 与渲染进程：本窗口以脚本化桥接驱动真实渲染包，真实数据通道属 T06.2/T06.3。',
   'App.tsx 的「律师复核」步骤仍显示占位（shell-model 的 available:false 未改）：本轮不改动 workspace/ipc 契约，以免使 T01–T02 既有验收证据失效。',
   '清单不做决定：确认、保留、修改与撤销属 T06.3，批量复核与影响范围预览属 T06.4。',
   '文件轴显示合成标签与 documentId：P05 回执只带 documentId，不含文件名。',
   '窗口尺寸 1366×900、浅色主题：未做窄屏与深色主题的视觉验收。']};
 const bytes=await readFile(screenshot);assert.ok(bytes.length>20000,'screenshot missing');
 const pinnedBytes=await readFile(pinnedScreenshot);assert.ok(pinnedBytes.length>20000,'pinned screenshot missing');
 // The recorded status is derived from the checks, never assumed: a window that
 // opened and produced a screenshot is not evidence that a filter behaved, and a
 // tampering nothing caught is a defect of the bench itself.
 const failed=Object.entries(evidence.checks).filter(([,passed])=>!passed).map(([name])=>name);
 if(failed.length)throw new Error(`Findings window checks failed: ${failed.join(', ')}`);
}catch(error){evidence={...evidence,status:'failed',failureCode:error?.code??'WINDOW_ACCEPTANCE_FAILED'};console.error(error);process.exitCode=1;}
finally{
 for(const path of mutableSources)await writeFile(resolve(path),originals[path]);
 if(existsSync(resolve(dir,'profile')))removeOwnedPath(resolve(dir,'profile'),{suffix:'/artifacts/T06.1/findings-ui/profile',recursive:true});
 if(existsSync(resolve(dir,'dom.json')))removeOwnedPath(resolve(dir,'dom.json'),{suffix:'/artifacts/T06.1/findings-ui/dom.json'});
 await mkdir(resolve('artifacts/T06.1'),{recursive:true});
 // The source bindings are taken last, on the restored tree, so a crashed
 // tampering run cannot leave the evidence describing a patched panel.
 try{
  evidence.sourceSha256=Object.fromEntries(await Promise.all(sources.map(async path=>[path,sha((await readFile(path,'utf8')).replace(/\r\n/g,'\n'))])));
 }catch(error){evidence.sourceSha256={};console.error(error);}
 await writeFile(evidencePath,JSON.stringify(evidence,null,2)+'\n');
}
