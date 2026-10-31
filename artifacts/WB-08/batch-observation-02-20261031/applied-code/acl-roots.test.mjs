import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {createHash} from 'node:crypto';
import * as module from './acl-roots.mjs';
const roots={ordinary:'E:\\owned\\ordinary',mineru:'E:\\owned\\mineru'};
const raw=Buffer.from([2,0,8,0,0,0,0,0]);
const digest=createHash('sha256').update(raw).digest('hex');
function harness(){
  const children=[],timers=[],packets=[],faults=[];
  function spawn(){const child=new EventEmitter();child.pid=100+children.length;child.stdout=new EventEmitter();child.stderr=new EventEmitter();child.stdin=new EventEmitter();child.writes=[];child.stdin.write=(value)=>{child.writes.push(value);return true;};child.stdin.end=(value)=>{child.writes.push(value);};child.kill=()=>{child.killed=true;};children.push(child);return child;}
  const api=module.startAclRoots({roots,onPacket:(role,packet)=>packets.push({role,packet}),onFault:fault=>faults.push(fault)}, {spawn,setTimeout:fn=>{timers.push(fn);return fn;},clearTimeout:fn=>{const i=timers.indexOf(fn);if(i>=0)timers.splice(i,1);}});
  const counts={ordinary:0,mineru:0};
  function send(role,kind,extra={}){const packet={schema:'acl-roots-v1',role,root:roots[role],kind,sequence:++counts[role],utc:'2026-10-31T00:00:00.0000000Z',observerTicks:String(counts[role]),observerFrequency:'10000000',...(['baseline','notification','checkpoint','stopped'].includes(kind)?{daclBase64:raw.toString('base64'),daclSha256:digest,daclSddl:'D:',daclPresent:true,daclNull:false,aces:[]}:{}),...extra};children[role==='ordinary'?0:1].stdout.emit('data',Buffer.from(JSON.stringify(packet)+'\n'));return packet;}
  function arm(role){send(role,'baseline');send(role,'ready',{baselineSequence:1});}
  function close(){for(const child of children)child.emit('close',0,null);}
  return {api,children,timers,packets,faults,send,arm,close};
}
test('exports inert readonly roots launcher',()=>assert.equal(typeof module.startAclRoots,'function'));
test('does not grant readiness or accept launch checkpoint with only one ready root',async()=>{const h=harness();let resolved=false;h.api.ready.then(()=>resolved=true,()=>{});h.arm('ordinary');await Promise.resolve();assert.equal(resolved,false);assert.equal(h.api.checkpoint('before-ui'),false);await assert.rejects(h.api.ready,/NOT_READY/);assert.equal(h.faults[0].code,'NOT_READY');});
test('retains full baseline so later unknown SID can be checked absent; worker clocks stay separate',async()=>{const h=harness();h.arm('ordinary');h.arm('mineru');await h.api.ready;const p=h.packets[0].packet;assert.equal(p.daclBase64,'AgAIAAAAAAA=');assert.equal(p.daclSha256,'d2b884fe824d62a59e91b77a2c383f049834e86292f4999d0d094fabdce635f2');assert.deepEqual(p.aces,[]);assert.equal(p.observerTicks,'1');assert.equal('monotonicNs' in p,false);assert.equal('jobId' in p,false);});
test('rejects ready without baseline and fails both root readiness',async()=>{const h=harness();h.send('ordinary','ready',{baselineSequence:1});await assert.rejects(h.api.ready,/BASELINE/);assert.equal(h.faults.length,1);});
test('duplicate ready after dual-ready poisons checkpoints',async()=>{const h=harness();h.arm('ordinary');h.arm('mineru');await h.api.ready;h.send('ordinary','ready',{baselineSequence:1});assert.equal(h.api.checkpoint('launch'),false);assert.equal(h.faults.length,1);});
test('startup timeout followed by late ready cannot restore readiness',async()=>{const h=harness();h.timers[0]();h.arm('ordinary');h.arm('mineru');await assert.rejects(h.api.ready,/READY_TIMEOUT/);assert.equal(h.api.checkpoint('launch'),false);});
test('disconnect after ready marks missing evidence',async()=>{const h=harness();h.arm('ordinary');h.arm('mineru');await h.api.ready;h.children[0].emit('close',0,null);assert.equal(h.api.checkpoint('launch'),false);assert.equal(h.faults[0].code,'UNEXPECTED_CLOSE');});
test('checkpoint pairs acknowledgements and stop waits for final snapshots and process close',async()=>{const h=harness();h.arm('ordinary');h.arm('mineru');await h.api.ready;const cp=h.api.checkpoint('before-ui');assert.deepEqual(h.children.map(c=>JSON.parse(c.writes[0])),[{command:'checkpoint',label:'before-ui'},{command:'checkpoint',label:'before-ui'}]);h.send('ordinary','checkpoint',{label:'before-ui'});h.send('mineru','checkpoint',{label:'before-ui'});assert.equal(cp,true);assert.equal(h.packets.filter(p=>p.packet.kind==='checkpoint').length,2);const stopped=h.api.stop();h.send('ordinary','stopped');h.send('mineru','stopped');let done=false;stopped.then(()=>done=true);await Promise.resolve();assert.equal(done,false);h.close();await stopped;assert.equal(h.faults.length,0);});
test('DACL hash mismatch and sequence gap fail closed',async()=>{for(const extra of [{daclSha256:'0'.repeat(64)},{sequence:4}]){const h=harness();h.send('ordinary','baseline',extra);await assert.rejects(h.api.ready,/DACL_HASH|SEQUENCE/);}});
test('observer ticks cannot be smuggled into parent-clock evidence',async()=>{const h=harness();h.send('ordinary','baseline',{monotonicNs:'999'});await assert.rejects(h.api.ready,/PACKET_KEYS/);});
test('notification after baseline is retained without selected SID or product wait',async()=>{const h=harness();h.arm('ordinary');h.send('ordinary','notification',{notificationPath:roots.ordinary,changeType:'Changed'});h.arm('mineru');await h.api.ready;assert.equal(h.packets.filter(p=>p.packet.kind==='notification').length,1);assert.equal(h.children[0].writes.length,0);});
test('checkpoint timeout poisons evidence and malformed UTF8 fails closed',async()=>{const h=harness();h.arm('ordinary');h.arm('mineru');await h.api.ready;const p=h.api.checkpoint('after');h.timers[0]();assert.equal(p,true);assert.equal(h.faults[0].code,'CHECKPOINT_TIMEOUT');const g=harness();g.children[0].stdout.emit('data',Buffer.from([0xff,10]));await assert.rejects(g.api.ready,/INVALID_PACKET/);});



test('complete nonempty DACL ties decoded SID and mask to raw ACE bytes',async()=>{
  const bytes=Buffer.from('02001c000100000000001400a9001200010100000000000512000000','hex');
  const fields={daclBase64:bytes.toString('base64'),daclSha256:createHash('sha256').update(bytes).digest('hex'),daclSddl:'D:(A;;0x1200a9;;;SY)',aces:[{index:0,aceType:0,aceFlags:0,sid:'S-1-5-18',accessMask:1179817,rawBase64:bytes.subarray(8).toString('base64')}]};
  const h=harness();h.arm('ordinary');h.arm('mineru');await h.api.ready;h.send('ordinary','notification',{...fields,notificationPath:roots.ordinary,changeType:'Changed'});assert.equal(h.faults.length,0);assert.equal(h.packets.at(-1).packet.aces[0].sid,'S-1-5-18');
  for(const incorrect of [{sid:'S-1-5-19'},{accessMask:0}]){const g=harness();g.send('ordinary','baseline',{...fields,aces:[{...fields.aces[0],...incorrect}]});assert.equal(g.faults[0]?.code,'ACE_DECODE');await assert.rejects(g.api.ready,/ACE_DECODE/);}
});
test('closing without an outstanding checkpoint acknowledgement is missing evidence',async()=>{const h=harness();h.arm('ordinary');h.arm('mineru');await h.api.ready;assert.equal(h.api.checkpoint('requested'),true);const done=h.api.stop();h.send('ordinary','stopped');h.send('mineru','stopped');h.close();await assert.rejects(done,/MISSING_CHECKPOINT/);});
test('raw recorder callback failure becomes sticky evidence loss',async()=>{let child;const api=module.startAclRoots({roots,onPacket:()=>{throw Error('recording unavailable');},onFault:()=>{}},{spawn:()=>{const c=new EventEmitter();c.pid=15;c.stdout=new EventEmitter();c.stderr=new EventEmitter();c.stdin=new EventEmitter();c.stdin.end=()=>{};c.kill=()=>{};child??=c;return c;},setTimeout:()=>0,clearTimeout:()=>{}});child.stdout.emit('data',Buffer.from(JSON.stringify({schema:'acl-roots-v1',role:'ordinary',root:roots.ordinary,kind:'baseline',sequence:1,utc:'2026-10-31T00:00:00Z',observerTicks:'1',observerFrequency:'10',daclBase64:raw.toString('base64'),daclSha256:digest,daclSddl:'D:',daclPresent:true,daclNull:false,aces:[]})+'\n'));await assert.rejects(api.ready,/INVALID_PACKET/);assert.equal(api.checkpoint('later'),false);});

for(const fixture of [
  {name:'standard allow',type:0,hex:'02001c000100000000001400a9001200010100000000000512000000'},
  {name:'object allow',type:5,hex:'040020000100000005001800a900120000000000010100000000000512000000'}
])test(`missing decoded fields in known ${fixture.name} ACE reject readiness and stay faulted`,async()=>{
  const bytes=Buffer.from(fixture.hex,'hex');const h=harness();
  h.send('ordinary','baseline',{daclBase64:bytes.toString('base64'),daclSha256:createHash('sha256').update(bytes).digest('hex'),aces:[{index:0,aceType:fixture.type,aceFlags:0,sid:null,accessMask:null,rawBase64:bytes.subarray(8).toString('base64')}]});
  assert.equal(h.faults[0]?.code,'ACE_DECODE');assert.equal(h.faults[0].missingEvidence,true);
  await assert.rejects(h.api.ready,/ACE_DECODE/);h.send('ordinary','ready',{baselineSequence:1});h.arm('mineru');
  assert.equal(h.api.checkpoint('later'),false);assert.equal(h.faults.length,1);await assert.rejects(h.api.ready,/ACE_DECODE/);
});
test('unsupported raw ACE may retain nullable decoded fields without hiding its bytes',async()=>{
  const bytes=Buffer.from('02000c000100000042000400','hex');const h=harness();
  h.send('ordinary','baseline',{daclBase64:bytes.toString('base64'),daclSha256:createHash('sha256').update(bytes).digest('hex'),aces:[{index:0,aceType:66,aceFlags:0,sid:null,accessMask:null,rawBase64:bytes.subarray(8).toString('base64')}]});
  h.send('ordinary','ready',{baselineSequence:1});h.arm('mineru');await h.api.ready;
  assert.equal(h.faults.length,0);assert.equal(h.packets[0].packet.aces[0].rawBase64,'QgAEAA==');
});
