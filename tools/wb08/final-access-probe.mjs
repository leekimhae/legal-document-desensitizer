import { createHash } from 'node:crypto';
import { readFile, mkdir, writeFile, realpath } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';

/** The browser uses the same function tested here. No Main controller or dependency substitute is shipped. */
export function createAccessProbe(d) {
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
      row.ttlMs = reply.result?.ttlMs;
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
    return { workspaceId: reply.workspace.workspaceId, materialId, scope: d.scope() };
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
    if (busy) return { group, verdict: 'BLOCKED', reason: 'PROBE_BUSY' };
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
      const t = await target(), before = await current(t), g = await grant(t, 1);
      if (g.releaseId !== before.releaseId || g.manifestSha256 !== before.manifestSha256) fail('PUBLICATION_CHANGED_DURING_ISSUE');
      const start = d.clock.mono(); await d.sleep(25);
      const elapsedMs = d.clock.mono() - start;
      if (elapsedMs < 1) fail('CLOCK_DID_NOT_ADVANCE');
      const after = await current(t);
      if (d.scope() !== t.scope || before.releaseId !== after.releaseId || before.manifestSha256 !== after.manifestSha256) fail('EXPIRY_PRECONDITION_CHANGED');
      const code = await deny(g, ['PATH_REVOKED', 'PATH_EXPIRED']); grants.delete(g.grantId);
      return { verdict: 'PASS', code, elapsedMs, ttlMs: 1, preExpiryMaterialRead: false };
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
        const after = await current(t);
        if (after.releaseId === g.releaseId && after.manifestSha256 === g.manifestSha256)
          return { verdict: 'WAIT', reason: 'PUBLICATION_HAS_NOT_CHANGED' };
        const code = await deny(g, ['PUBLICATION_CHANGED']); pendingSwitch = null; grants.delete(g.grantId);
        return { verdict: 'PASS', code, releaseId: after.releaseId, previousReleaseId: g.releaseId };
      } catch (error) { await retireSwitch(g); throw error; }
    }),
    report: () => ({ schemaVersion: 1, probe: 'WB08-FINAL-ACCESS-20261112',
      source: '5c1108ac', events: structuredClone(events), tests: structuredClone(tests),
      note: 'No body, password or active grant is recorded. A2 uses legal API TTL=1ms; no pre-expiry material read is claimed for A2.' }),
  };
}

export function clientScript() {
  return `(() => {
    if (window.__wb08FinalProbe) return;
    let navigationEpoch = 0;
    addEventListener('hashchange', () => navigationEpoch++);
    addEventListener('popstate', () => navigationEpoch++);
    const core = (${createAccessProbe.toString()})({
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
    for(const [text,name] of [['A1 撤销后拒读','revoke'],['A2 1毫秒自然到期','expire'],['A3 保留换版前授权','prepareSwitch'],['A3 换版后核旧授权','finishSwitch']]){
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
  })()`;
}

export async function buildProbe({ softwareRoot, output }) {
  const hashes = {};
  for (const file of ['out/main/index.js', 'out/preload/index.js', 'out/renderer/index.html', '便携清单.json'])
    hashes[file] = createHash('sha256').update(await readFile(join(softwareRoot, file))).digest('hex');
  if (hashes['out/main/index.js'] !== 'ba6936a2a2f98ae362368b1ef4ab89b449e740b0574bc7c0728490350c621731'
    || hashes['便携清单.json'] !== '893ad2cb831c5ff881b55f8cde501c24c610b06e08b741ef86aaf6406d7dd8f4')
    throw Error('FINAL_CANDIDATE_MISMATCH');
  const client = clientScript(), clientHash = createHash('sha256').update(client).digest('hex');
  const main = String.raw`'use strict';
const {app}=require('electron');
const {readFileSync,writeFileSync,mkdirSync}=require('node:fs');
const {join,resolve,isAbsolute}=require('node:path');
const {pathToFileURL}=require('node:url');
const {createHash,randomUUID}=require('node:crypto');
const pins=__PINS__, clientHash='__CLIENT__';
const arg=process.argv.indexOf('--wb08-software-root');
if(arg<0||!process.argv[arg+1]||process.argv.some(x=>x.startsWith('--remote-debugging')))throw Error('PROBE_ARGUMENTS');
const software=resolve(process.argv[arg+1]),smoke=process.argv.includes('--wb08-smoke');
delete process.env.ELECTRON_RENDERER_URL;delete process.env.T011_SMOKE;
if(smoke){const owned=process.env.WB08_PROBE_SMOKE_ROOT;if(!owned||!isAbsolute(owned)||process.env.LOCALAPPDATA!==owned)throw Error('SMOKE_OWNED_ROOT_REQUIRED');app.setPath('userData',join(owned,'probe-user-data'));}
for(const [file,want]of Object.entries(pins)){const actual=createHash('sha256').update(readFileSync(join(software,file))).digest('hex');if(actual!==want)throw Error('PROBE_SOFTWARE_HASH_MISMATCH');}
const client=readFileSync(join(__dirname,'probe-client.js'),'utf8');
if(createHash('sha256').update(client).digest('hex')!==clientHash)throw Error('PROBE_CLIENT_HASH_MISMATCH');
const reports=join(__dirname,'reports');mkdirSync(reports,{recursive:true});
const reportPath=join(reports,'probe-'+randomUUID()+'.json');
let timer;
function save(value){writeFileSync(reportPath,JSON.stringify(value,null,2)+'\n',{encoding:'utf8',flag:'w'});}
function safeReport(value){
 const allowed=new Set(['utc','monotonicMs','elapsedMs','action','requestId','workspaceId','ok','responseSha256','grantSha256','path','ttlMs','code','zeroPayload','releaseId','manifestSha256','materialSha256','group','verdict','reason','previousReleaseId','preExpiryMaterialRead','cleanupReclaimed']);
 const rows=input=>(Array.isArray(input)?input:[]).slice(-1000).map(row=>Object.fromEntries(Object.entries(row).filter(([k,v])=>allowed.has(k)&&(['string','number','boolean'].includes(typeof v)||v===null))));
 return {schemaVersion:1,probe:'WB08-FINAL-ACCESS-20261112',source:'5c1108ac',events:rows(value?.events),tests:rows(value?.tests),noBodiesOrPasswords:true};
}
app.on('browser-window-created',(_event,window)=>{
 if(smoke)window.hide();
 window.webContents.once('did-finish-load',async()=>{
  try{
   await window.webContents.executeJavaScript(client);
   if(smoke){const result=await window.webContents.executeJavaScript("(async()=>{const w=await window.caseWorkspace.request({protocolVersion:1,requestId:crypto.randomUUID(),action:'status'});const requestId=crypto.randomUUID();const r=await window.caseRelease.request({protocolVersion:1,requestId,workspaceId:crypto.randomUUID(),action:'release.status'});return {overlay:window.__wb08FinalProbe?.ready===true,workspaceBridge:typeof window.caseWorkspace?.request==='function',releaseBridge:typeof window.caseRelease?.request==='function',noCase:w.ok&&w.workspace===null,ok:r.ok,code:r.error?.code,correlated:r.requestId===requestId};})()");
    const passed=result.overlay&&result.workspaceBridge&&result.releaseBridge&&result.noCase&&result.correlated&&!result.ok&&result.code==='WORKSPACE_CONFLICT';
    save({scope:'EMPTY_OWNED_PROFILE_BRIDGE_SMOKE_ONLY',source:'5c1108ac',passed,...result,productCasesCreated:0,modelLoads:0,ocrExecutions:0});console.log(JSON.stringify({smokePassed:passed,reportPath}));app.quit();return;}
   timer=setInterval(async()=>{try{if(!window.isDestroyed()){const value=await window.webContents.executeJavaScript('window.__wb08FinalProbe?.report()');save(safeReport(value));const count=Array.isArray(value?.tests)?value.tests.length:0;await window.webContents.executeJavaScript('window.__wb08FinalProbe?.markSaved('+count+')');}}catch{}},1500);
  }catch{save({scope:'PROBE_STARTUP',passed:false,code:'OVERLAY_OR_BRIDGE_FAILED'});console.log('PROBE_STARTUP_FAILED');app.quit();}
 });
});
app.on('before-quit',()=>clearInterval(timer));
import(pathToFileURL(join(software,'out/main/index.js')).href).catch(()=>{save({scope:'PROBE_STARTUP',passed:false,code:'PRODUCTION_MAIN_IMPORT_FAILED'});app.quit();});
`;
  const cmd = '@echo off\r\nchcp 65001 >nul\r\nsetlocal\r\nset "SOFTWARE=%~dp0..\\..\\软件\\法律文书脱敏助手-便携版"\r\nif not exist "%SOFTWARE%\\runtime\\electron\\electron.exe" set "SOFTWARE=%~dp0..\\软件\\法律文书脱敏助手-便携版"\r\nif not exist "%SOFTWARE%\\runtime\\electron\\electron.exe" (echo 找不到同包软件目录，请保留当前目录结构。& pause & exit /b 2)\r\nset "ELECTRON_RUN_AS_NODE="\r\npushd "%SOFTWARE%"\r\n"%SOFTWARE%\\runtime\\electron\\electron.exe" "%~dp0." --wb08-software-root "%SOFTWARE%"\r\nset "PROBE_EXIT=%ERRORLEVEL%"\r\npopd\r\nexit /b %PROBE_EXIT%\r\n';
  const readme = '# 授权后端诊断\n\n先完成普通正例案并正常退出软件，再双击01-启动授权诊断.cmd。这里动态加载原生产Main、preload和IPC；默认启动入口和产品文件均不改，不开放调试端口。打开本轮已经发布的合成案，停在04导出材料，再使用右下角面板。\n\n依次运行A1、A2。A1真实材料读成功后主动撤销，再读同旧grant。A2使用生产契约最短TTL=1ms，自然等待至少25ms，再核发布版未变及旧grant拒读；不声称该1ms授权曾完成到期前材料读取。PATH_REVOKED来自到期定时retire，PATH_EXPIRED来自读时到期检查；都须无返回正文。\n\nA3先点“保留换版前授权”，看到READY后，在同一04发布路由内正常发布另一个版本，或通过高级入口回退到另一已有版本，再点“换版后核旧授权”。未换版显示WAIT，不算通过；离开发布路由、切案或超过14分钟会污染场景，显示BLOCKED。探针不会替你改复核决定、创建版本或伪造指针。\n\n报告自动写在本诊断目录reports，内容仅有请求标识、版本/清单摘要、grant的SHA、时间、ok/错误码及应答摘要；不保存原文、安全正文、口令或活跃grant。请等结果与报告落盘后正常退出，回交reports目录。FAIL/BLOCKED/WAIT都保留，不能只交PASS截图。若软件hash不符或面板未出现，停止并回交报错，不改产品文件绕过检查。\n\n本诊断不是普通业务链、离线、G/full或独立环境通过证据；禁止与普通软件同时运行。新扫描/OCR与恢复口令不由本探针执行。\n';
  await mkdir(output, { recursive: true });
  const files = {
    '01-启动授权诊断.cmd': Buffer.from(cmd, 'utf8'),
    'package.json': JSON.stringify({ name: 'legal-document-desensitizer', version: '0.1.0', productName: '法律文书脱敏助手', main: 'probe-main.cjs', private: true }, null, 2) + '\n',
    'probe-main.cjs': main.replace('__PINS__', JSON.stringify(hashes)).replace('__CLIENT__', clientHash),
    'probe-client.js': client,
    '说明.md': readme + '\n每次结果显示后，必须等面板出现“本次结果已写入reports，可正常退出”，再正常退出或开始下一组；只有Main实际写报告成功才显示该提示。若长时间没有落盘确认，保留窗口和已有reports，不能把界面PASS当成已收证据。A3因导航/切案/到期被BLOCKED时会清理旧凭证并清空准备状态；cleanupReclaimed=false表示清理未获证，须停止并保留报告。\n',
  };
  for (const [name, content] of Object.entries(files)) await writeFile(join(output, name), content);
  return Object.fromEntries(Object.entries(files).map(([name, content]) => [name, createHash('sha256').update(content).digest('hex')]));
}

if (process.argv[1] && import.meta.url === pathToFileURL(await realpath(resolve(process.argv[1]))).href) {
  const args = process.argv.slice(2), option = name => args[args.indexOf(name) + 1];
  if (!args.includes('--software-root') || !args.includes('--out')) throw Error('Use --software-root and --out');
  console.log(JSON.stringify(await buildProbe({ softwareRoot: resolve(option('--software-root')), output: resolve(option('--out')) }), null, 2));
}
