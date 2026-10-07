import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {runInNewContext} from 'node:vm';
import {wb05ReplyBudgetMs} from '../../tools/portable/journey/wb05-reply-budget.mjs';

test('WB05 packaged plan publication and signing have bounded time for sequential isolated jobs',()=>{
 for(const action of ['release.plan','release.publish','release.sign'])assert.equal(wb05ReplyBudgetMs(action),900_000,action);
});
test('WB05 packaged ordinary operations keep their existing five minute deadline',()=>{
 for(const action of ['review.readiness','region.render','access.read','release.status','release.plan.extra','unknown'])assert.equal(wb05ReplyBudgetMs(action),300_000,action);
});
test('WB05 packaged driver actually uses and records the action deadline',async()=>{
 const source=await readFile(new URL('../../tools/portable/journey/release-ui-main.mjs',import.meta.url),'utf8');
 const start=source.indexOf('async function response('),end=source.indexOf('async function snapshot(',start);
 assert.ok(start>=0&&end>start);
 const transcript={controls:[{id:'inspect-plan',seq:1}],steps:[]};let actualBudget;
 const response=runInNewContext(`(${source.slice(start,end).trim()})`,{assert,transcript,process:{env:{WB05_UI:'1'}},wb05ReplyBudgetMs,
  flush:async()=>{},evaluate:async()=>{},Date,waitForDeliveredUi:async(_expression,options)=>{actualBudget=options.budgetMs;return {response:{ok:true}};}});
 await response('inspect-plan','release.plan');
 assert.equal(actualBudget,900_000);assert.equal(transcript.replyTimings[0].budgetMs,900_000);
 assert.equal(transcript.replyTimings[0].action,'release.plan');assert.ok(transcript.replyTimings[0].waitedMs>=0);
});

test('WB05 packaged deadline is recorded when the observed IPC wait fails',async()=>{
 const source=await readFile(new URL('../../tools/portable/journey/release-ui-main.mjs',import.meta.url),'utf8');
 const start=source.indexOf('async function response('),end=source.indexOf('async function snapshot(',start);
 const transcript={controls:[{id:'inspect-plan',seq:1}],steps:[]};let flushed=false;
 const response=runInNewContext(`(${source.slice(start,end).trim()})`,{assert,transcript,process:{env:{WB05_UI:'1'}},wb05ReplyBudgetMs,
  flush:async()=>{flushed=true;},evaluate:async()=>{},Date,waitForDeliveredUi:async()=>{throw Error('bounded deadline');}});
 await assert.rejects(response('inspect-plan','release.plan'),/bounded deadline/u);
 assert.equal(flushed,true);assert.equal(transcript.replyTimings[0].budgetMs,900_000);assert.ok(transcript.replyTimings[0].waitedMs>=0);
});
