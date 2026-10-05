import test from 'node:test';
import assert from 'node:assert/strict';
import {model,fragment,page,processState} from './live-dashboard.mjs';
const state={status:'running',steps:[{name:'packaged-sensitive-formal',status:'passed',startedAt:new Date(0).toISOString(),completedAt:new Date(60000).toISOString(),exitCode:0},{name:'adoption-matrix-formal',status:'running',pid:123,startedAt:new Date(0).toISOString()}]};
test('queue state, actual process signal and stale logs stay distinct',()=>{const m=model(state,'new event',0,700000,()=> 'alive');assert.equal(m.passed,1);assert.equal(m.alive,'alive');assert.match(fragment(m),/超过 10 分钟无新日志/);assert.match(fragment(m),/不能据此认定卡死/);assert.match(model(state,'',0,1,()=> 'absent').status,/进程已消失/);assert.equal(processState(-1),'unknown');});
test('no total completion claim from finished gates; failures stay visible',()=>{assert.match(model({...state,status:'passed'},'',0,1).status,/仍需最终复核与提交/);assert.match(model({...state,status:'failed'},'',0,1).status,/队列停止/);});
test('untrusted log text escaped; live page refreshes without writes or scripts',()=>{const m=model(state,'<script>alert(1)</script>',0,1,()=> 'alive');const html=page(m);assert.match(html,/&lt;script&gt;/);assert.doesNotMatch(html,/<script>/);assert.match(html,/http-equiv="refresh" content="15"/);assert.match(html,/○ 未开始/);assert.match(html,/门禁数量不代表耗时百分比/);});
