(() => {
    if (window.__wb08FinalProbe) return;
    let navigationEpoch = 0;
    addEventListener('hashchange', () => navigationEpoch++);
    addEventListener('popstate', () => navigationEpoch++);
    const core = (function createAccessProbe(d) {
  const events = [], tests = [], grants = new Set();
  let pendingSwitch = null, busy = false;
  const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;
  const digestPattern = /^[a-f0-9]{64}$/u;
  const denialMessages = {
    PATH_EXPIRED: '该授权已到期，请重新授权。',
    PATH_REVOKED: '该授权已被撤权或会话已关闭。',
    PUBLICATION_CHANGED: '发布版本已变化，本次授权已失效，请重新申请授权。',
  };
  const encode = value => new TextEncoder().encode(value);
  const hash = value => d.digest(typeof value === 'string' ? encode(value) : value);
  const fail = code => { throw Object.assign(Error(code), { code }); };
  const codeOf = value => typeof value === 'string' && /^[A-Z0-9_]{1,80}$/u.test(value) ? value : 'PROBE_ERROR';
  async function ask(action, workspaceId, fields = {}) {
    const input = { protocolVersion: 1, requestId: d.uuid(), workspaceId, action, ...fields };
    const started = d.clock.mono(), utc = d.clock.utc();
    let reply;
    try { reply = await d.release.request(input); } catch { fail('BRIDGE_THROW'); }
    if (!reply || reply.protocolVersion !== 1 || reply.requestId !== input.requestId || typeof reply.ok !== 'boolean')
      fail('INVALID_PROBE_RESPONSE');
    const row = { utc, monotonicMs: started, elapsedMs: d.clock.mono() - started, action,
      requestId: input.requestId, workspaceId, ok: reply.ok,
      responseSha256: await hash(JSON.stringify(reply)) };
    if (input.grantId) row.grantSha256 = await hash(input.grantId);
    if (input.path) row.path = input.path;
    if (input.ttlMs) row.ttlMs = input.ttlMs;
    if (!reply.ok) {
      row.code = codeOf(reply.error?.code);
      const allowed = ['protocolVersion', 'requestId', 'ok', 'error'];
      row.zeroPayload = Object.keys(reply).length === 4 && Object.keys(reply).every(key => allowed.includes(key)) && !!reply.error
        && Object.keys(reply.error).length === 2 && Object.keys(reply.error).every(key => ['code', 'message'].includes(key))
        && Object.hasOwn(denialMessages, reply.error.code) && reply.error.message === denialMessages[reply.error.code];
    } else if (action === 'access.grant') {
      row.ttlMs = reply.result?.ttlMs; if(uuidPattern.test(reply.result?.grantId ?? '')) row.grantSha256=await hash(reply.result.grantId);
      row.releaseId = uuidPattern.test(reply.result?.releaseId ?? '') ? reply.result.releaseId : null;
      row.manifestSha256 = digestPattern.test(reply.result?.manifestSha256 ?? '') ? reply.result.manifestSha256 : null;
    } else if (action === 'release.status' && reply.result?.current) {
      row.releaseId = uuidPattern.test(reply.result.current.releaseId ?? '') ? reply.result.current.releaseId : null;
      row.manifestSha256 = digestPattern.test(reply.result.current.manifestSha256 ?? '') ? reply.result.current.manifestSha256 : null;
    } else if (action === 'access.read') {
      row.materialSha256 = digestPattern.test(reply.result?.material?.digest ?? '') ? reply.result.material.digest : null;
    }
    events.push(row);
    if (!reply.ok && !row.zeroPayload) fail('REFUSAL_HAS_PAYLOAD');
    return reply;
  }
  const requireOk = reply => { if (!reply.ok) fail(codeOf(reply.error?.code)); return reply.result; };
  async function target() {
    const input = { protocolVersion: 1, requestId: d.uuid(), action: 'list-imports' };
    const reply = await d.workspace.request(input);
    if (!reply?.ok || reply.requestId !== input.requestId || !uuidPattern.test(reply.workspace?.workspaceId ?? '')) fail('OPEN_PUBLISHED_CASE_FIRST');
    const materialId = reply.imports?.documents?.[0]?.materialId;
    if (!uuidPattern.test(materialId ?? '')) fail('NO_IMPORTED_MATERIAL');
    if(reply.workspace.workspaceId!==expected.workspaceId||!expected.materialIds.includes(materialId))fail('WRONG_TEST_WORKSPACE');return {workspaceId:expected.workspaceId,materialId,scope:d.scope()};
  }
  async function current(t) {
    const result = requireOk(await ask('release.status', t.workspaceId));
    if (!uuidPattern.test(result.current?.releaseId ?? '') || !digestPattern.test(result.current?.manifestSha256 ?? '')) fail('NO_PUBLISHED_VERSION');
    return result.current;
  }
  async function grant(t, ttlMs) {
    const result = requireOk(await ask('access.grant', t.workspaceId, { ttlMs, clientToken: d.uuid() }));
    if (!uuidPattern.test(result.grantId ?? '') || !uuidPattern.test(result.releaseId ?? '')
      || !digestPattern.test(result.manifestSha256 ?? '') || result.ttlMs !== ttlMs) fail('INVALID_GRANT');
    grants.add(result.grantId);
    const prefix = encode(`WB04a-safe-document-v1\0${result.releaseId}`), source = encode(t.materialId);
    const data = new Uint8Array(prefix.length + 4 + source.length);
    data.set(prefix); new DataView(data.buffer).setUint32(prefix.length, source.length, false); data.set(source, prefix.length + 4);
    const hex = await hash(data), id = Uint8Array.from(hex.slice(0, 32).match(/../gu), value => parseInt(value, 16));
    id[6] = (id[6] & 15) | 64; id[8] = (id[8] & 63) | 128;
    const s = [...id].map(value => value.toString(16).padStart(2, '0')).join('');
    return { ...t, ...result, receivedMono: d.clock.mono(),
      path: `versions/${result.releaseId}/documents/${s.slice(0, 8)}-${s.slice(8, 12)}-${s.slice(12, 16)}-${s.slice(16, 20)}-${s.slice(20)}.md` };
  }
  async function readPositive(g) {
    const result = requireOk(await ask('access.read', g.workspaceId, { grantId: g.grantId, path: g.path }));
    if (!result?.material || !Array.isArray(result.material.paragraphs)) fail('NOT_A_MATERIAL_READ');
  }
  async function deny(g, allowed) {
    const reply = await ask('access.read', g.workspaceId, { grantId: g.grantId, path: g.path });
    if (reply.ok || !allowed.includes(reply.error?.code)) fail(reply.ok ? 'OLD_GRANT_STILL_READABLE' : codeOf(reply.error?.code));
    return reply.error.code;
  }
  async function retireSwitch(g) {
    pendingSwitch = null;
    grants.delete(g.grantId);
    try {
      const reply = await ask('access.revoke', g.workspaceId, { grantId: g.grantId, clientToken: d.uuid() });
      return reply.ok ? reply.result?.revoked === true : reply.error.code === 'PATH_REVOKED';
    } catch { return false; }
  }
  async function run(group, body) {
    if(tests.some(t=>t.group===group))return {group,verdict:'BLOCKED',reason:'GROUP_ALREADY_RUN'};if (busy) return { group, verdict: 'BLOCKED', reason: 'PROBE_BUSY' };
    busy = true;
    try {
      const result = await body(); tests.push({ group, utc: d.clock.utc(), ...result }); return { group, ...result };
    } catch (error) {
      const result = { group, utc: d.clock.utc(), verdict: 'FAIL', reason: codeOf(error?.code) };
      tests.push(result); return result;
    } finally { busy = false; }
  }
  return {
    revoke: () => run('A1', async () => {
      const t = await target(); await current(t); const g = await grant(t, 300000);
      try {
        await readPositive(g);
        if (d.scope() !== g.scope || d.clock.mono() - g.receivedMono >= g.ttlMs) fail('INVALID_REVOKE_PRECONDITION');
        const result = requireOk(await ask('access.revoke', g.workspaceId, { grantId: g.grantId, clientToken: d.uuid() }));
        if (result?.revoked !== true) fail('REVOKE_NOT_CONFIRMED');
        grants.delete(g.grantId);
        return { verdict: 'PASS', code: await deny(g, ['PATH_REVOKED']) };
      } finally {
        if (grants.has(g.grantId)) {
          await ask('access.revoke', g.workspaceId, { grantId: g.grantId, clientToken: d.uuid() }).catch(() => {});
          grants.delete(g.grantId);
        }
      }
    }),
    expire: () => run('A2', async () => {
      const t = await target(), before = await current(t), g = await grant(t, 300000);
      try {
        if (g.releaseId !== before.releaseId || g.manifestSha256 !== before.manifestSha256) fail('PUBLICATION_CHANGED_DURING_ISSUE');
        await readPositive(g);
        const start = d.clock.mono(); await d.sleep(g.ttlMs + 2000);
        const elapsedMs = d.clock.mono() - start;
        if (elapsedMs < g.ttlMs) fail('CLOCK_DID_NOT_ADVANCE');
        const after = await current(t);
        if (d.scope() !== t.scope || before.releaseId !== after.releaseId || before.manifestSha256 !== after.manifestSha256) fail('EXPIRY_PRECONDITION_CHANGED');
        const code = await deny(g, ['PATH_REVOKED', 'PATH_EXPIRED']); grants.delete(g.grantId);
        return { verdict: 'PASS', code, elapsedMs, ttlMs: g.ttlMs, preExpiryMaterialRead: true };
      } finally {
        if (grants.has(g.grantId)) {
          await ask('access.revoke', g.workspaceId, { grantId: g.grantId, clientToken: d.uuid() }).catch(() => {});
          grants.delete(g.grantId);
        }
      }
    }),
    prepareSwitch: () => run('A3_PREPARE', async () => {
      if (pendingSwitch) return { verdict: 'BLOCKED', reason: 'OLD_SWITCH_GRANT_ALREADY_PREPARED' };
      const t = await target(); await current(t); const g = await grant(t, 840000);
      try { await readPositive(g); }
      catch (error) {
        await ask('access.revoke', g.workspaceId, { grantId: g.grantId, clientToken: d.uuid() }).catch(() => {});
        grants.delete(g.grantId); throw error;
      }
      pendingSwitch = g;
      return { verdict: 'READY', releaseId: g.releaseId, ttlMs: g.ttlMs };
    }),
    finishSwitch: () => run('A3', async () => {
      const g = pendingSwitch; if (!g) return { verdict: 'BLOCKED', reason: 'PREPARE_SWITCH_FIRST' };
      try {
        const t = await target();
        if (t.workspaceId !== g.workspaceId || t.scope !== g.scope || d.clock.mono() - g.receivedMono >= g.ttlMs)
          return { verdict: 'BLOCKED', reason: 'NAVIGATION_CASE_OR_TTL_CHANGED', cleanupReclaimed: await retireSwitch(g) };
        const waitingSince = d.clock.mono();
let after = await current(t);
while (after.releaseId === g.releaseId && after.manifestSha256 === g.manifestSha256) {
  if (d.clock.mono() - waitingSince + 2000 >= 300000) fail('V2_PUBLICATION_TIMEOUT');
  if (d.scope() !== g.scope || d.clock.mono() - g.receivedMono + 2000 >= g.ttlMs) fail('SWITCH_SCOPE_CHANGED');
  await d.sleep(2000);
  after = await current(t);
}
if (d.scope() !== g.scope || d.clock.mono() - g.receivedMono >= g.ttlMs) fail('SWITCH_SCOPE_CHANGED');

        const code = await deny(g, ['PUBLICATION_CHANGED']); pendingSwitch = null; grants.delete(g.grantId);
        const fresh = await grant(t, 300000);
try {
  if (fresh.releaseId !== after.releaseId || fresh.manifestSha256 !== after.manifestSha256 ||
      fresh.grantId === g.grantId || after.manifestSha256 === g.manifestSha256) fail('V2_BINDING');
  await readPositive(fresh);
} finally {
  requireOk(await ask('access.revoke', fresh.workspaceId, {grantId:fresh.grantId,clientToken:d.uuid()}));
  grants.delete(fresh.grantId);
}
return {verdict:'PASS',code,releaseId:after.releaseId,previousReleaseId:g.releaseId};


      } catch (error) { await retireSwitch(g); throw error; }
    }),
    report: () => ({ schemaVersion: 1, probe: 'WB08-FINAL-ACCESS-20261112',
      source: '5c1108ac', events: structuredClone(events), tests: structuredClone(tests),
      note: 'No body, password or active grant is recorded. A2 uses normal TTL=300000ms; a pre-expiry material read precedes the real TTL+2000ms wait and same-grant refusal.' }),
  };
})({
      release: window.caseRelease, workspace: window.caseWorkspace,
      uuid: () => crypto.randomUUID(), clock: {utc: () => new Date().toISOString(), mono: () => performance.now()},
      scope: () => location.href + '/' + navigationEpoch,
      sleep: ms => new Promise(done => setTimeout(done, ms)),
      digest: async bytes => [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map(x => x.toString(16).padStart(2,'0')).join('')
    });
    const panel = document.createElement('aside'); panel.id='wb08-access-probe';
    panel.style.cssText='position:fixed;right:12px;bottom:12px;z-index:2147483647;width:320px;padding:12px;background:#fff;border:2px solid #1856a2;border-radius:8px;box-shadow:0 4px 18px #0003;color:#172b4d;font:14px sans-serif';
    const title=document.createElement('b');title.textContent='授权后端诊断（独立grant）';panel.append(title);
    const tip=document.createElement('p');tip.textContent='先打开已发布合成案，停在04导出材料。A3准备后在同页签内真实发布/回退，再核旧授权。';panel.append(tip);
    const state=document.createElement('p');state.textContent='尚未执行；报告仅记录元数据。';
    const saved=document.createElement('p');saved.textContent='报告：尚无本次结果';let runningButton=false;
    const buttons=[];
    for(const [text,name] of [['A1 撤销后拒读','revoke'],['A2 正常授权自然到期','expire'],['A3 保留换版前授权','prepareSwitch'],['A3 换版后核旧授权','finishSwitch']]){
      const button=document.createElement('button');button.textContent=text;button.style.cssText='margin:3px;padding:6px;color:#174d91;background:#eef4ff;border:1px solid #174d91';
      button.onclick=async()=>{runningButton=true;buttons.forEach(x=>x.disabled=true);saved.textContent='报告：等待本次结果落盘';state.textContent='正在调用真实生产IPC，请等结果…';
        try{const r=await core[name]();state.textContent=r.group+' / '+r.verdict+' / '+(r.code||r.reason||r.releaseId||'');}
        catch{state.textContent='诊断异常，未记通过';}finally{runningButton=false;buttons.forEach(x=>x.disabled=false);}};
      buttons.push(button);panel.append(button);
    }
    panel.append(state,saved);document.body.append(panel);
    window.__wb08FinalProbe=Object.freeze({report:core.report,ready:true,markSaved:count=>{
      if(!runningButton&&count>0&&count===core.report().tests.length)saved.textContent='本次结果已写入reports，可正常退出';
    }});
  })()