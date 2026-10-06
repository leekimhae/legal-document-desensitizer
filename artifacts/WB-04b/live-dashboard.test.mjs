import test from 'node:test';
import assert from 'node:assert/strict';
import {model,fragment,page,processState,gates,closeoutVerified} from './live-dashboard.mjs';
const state={status:'running',steps:[{name:'packaged-sensitive-formal',status:'passed',startedAt:new Date(0).toISOString(),completedAt:new Date(60000).toISOString(),exitCode:0},{name:'adoption-matrix-formal',status:'running',pid:123,startedAt:new Date(0).toISOString()}]};
test('queue state, actual process signal and stale logs stay distinct',()=>{const m=model(state,'new event',0,700000,()=> 'alive');assert.equal(m.passed,1);assert.equal(m.alive,'alive');assert.match(fragment(m),/超过 10 分钟无新日志/);assert.match(fragment(m),/不能据此认定卡死/);assert.match(model(state,'',0,1,()=> 'absent').status,/进程已消失/);assert.equal(processState(-1),'unknown');});
test('no total completion claim from finished gates; failures stay visible',()=>{assert.match(model({...state,status:'passed'},'',0,1).status,/仍需最终复核与提交/);assert.match(model({...state,status:'failed'},'',0,1).status,/队列停止/);});
test('explicit user pause is distinguished from stale or failed execution',()=>{const paused={...state,status:'paused',steps:state.steps.map(s=>s.status==='running'?{...s,status:'paused'}:s)};const m=model(paused,'last event',0,900000,()=> 'absent');assert.equal(m.passed,1);assert.match(m.status,/按用户要求暂停/);assert.match(fragment(m),/已暂停 · 未计通过/);assert.doesNotMatch(fragment(m),/超过 10 分钟无新日志/);});
test('untrusted log text escaped; live page refreshes without writes or scripts',()=>{const m=model(state,'<script>alert(1)</script>',0,1,()=> 'alive');const html=page(m);assert.match(html,/&lt;script&gt;/);assert.doesNotMatch(html,/<script>/);assert.match(html,/http-equiv="refresh" content="15"/);assert.match(html,/○ 未开始/);assert.match(html,/门禁数量不代表耗时百分比/);});
test('completed closeout requires the matching passed queue and final verification receipt',()=>{
 const done={id:'current',status:'passed',formalPass:true,steps:gates.map(([name])=>({name,status:'passed',exitCode:0,signal:null}))};
 const receipt={queueId:'current',task:'WB-04b',status:'passed',taskCloseoutComplete:true,productionReady:false,documentVerificationPassed:true,finalContractsPassed:63,independentReviewPassed:true};
 assert.equal(closeoutVerified(done,receipt),true);
 for(const r of [{...receipt,queueId:'old'},{...receipt,documentVerificationPassed:false},{...receipt,productionReady:true}])assert.equal(closeoutVerified(done,r),false);
 assert.equal(closeoutVerified({...done,status:'running'},receipt),false);
 assert.equal(closeoutVerified({...done,steps:done.steps.slice(1)},receipt),false);
 const html=fragment(model({...done,closeoutComplete:true},'',0,900000));
 assert.match(html,/WB-04b 已收口/);assert.match(html,/✓ 复核与登记完成/);assert.doesNotMatch(html,/整体尚未收口|剩余粗估|超过 10 分钟无新日志/);
 assert.match(model({...state,closeoutComplete:true},'',0,1,()=> 'unknown').status,/进程状态未确认/);
});
