// Independent QA driver: critical publication/access actions use the delivered
// React controls. Only synthetic review preparation and the revoked-grant probe
// use the unchanged bridge; every handler request/response is observed in Main.
import assert from 'node:assert/strict';
import { app, dialog, ipcMain } from 'electron';
import { createHash, randomUUID } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { capturePagePng } from './capture-page.mjs';
import { observeIpcRegistrations } from './ui-ipc-observer.mjs';
import { controlScript, waitForDeliveredUi } from './ui-controls.mjs';
import { verifySensitiveBootstrap } from './verify-sensitive-bootstrap.mjs';
import {wb05ReplyBudgetMs} from './wb05-reply-budget.mjs';

const packageRoot = process.env.WB04A_UI_PACKAGE, resultPath = process.env.WB04A_UI_RESULT;
const savedPath = process.env.WB04A_UI_SAVED, session = process.env.WB04A_UI_SESSION;
const workspaceId = process.env.WB04A_UI_WORKSPACE, caseRoot = process.env.WB04A_UI_CASE;
const materialIds = JSON.parse(process.env.WB04A_UI_MATERIALS ?? '[]');
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
const canonical = (value) => JSON.stringify(value, (_key, item) => item && typeof item === 'object'
  && !Array.isArray(item) ? Object.fromEntries(Object.entries(item).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)) : item);
const digest = (value) => sha(Buffer.from(canonical(value)));
const transcript = { session, pid: process.pid, workspaceId, materialIds, status: 'running', steps: [], controls: [],
  dialogs: [], dom: {}, checks: {}, directEngineInvocation: false, identity: null,
  ipcObservation: { mode: 'transparent-main-handler', forwardedUnchanged: true, recordedRealResponses: true, registeredChannels: [] } };
const flush = () => writeFile(resultPath, JSON.stringify(transcript, null, 2) + '\n');
let currentOrigin = null, currentStage = 'load delivered application', window, loaded = false;
const record = (row) => {
  transcript.steps.push(row);
  if (!transcript.ipcObservation.registeredChannels.includes(row.ipcChannel))
    transcript.ipcObservation.registeredChannels.push(row.ipcChannel);
};
const registered = (channel) => {
  if (!transcript.ipcObservation.registeredChannels.includes(channel)) transcript.ipcObservation.registeredChannels.push(channel);
};
const restores = [observeIpcRegistrations(ipcMain, { origin: () => currentOrigin, record, registered })];
app.on('browser-window-created', (_event, created) => {
  restores.push(observeIpcRegistrations(created.webContents.ipc, { origin: () => currentOrigin, record, registered }));
  window ??= created; created.webContents.on('did-finish-load', () => { loaded = true; });
});
dialog.showOpenDialog = async (_window, options) => {
  const matched = String(options?.title).includes('已有的内部工作区');
  transcript.dialogs.push({ kind: 'open-case', title: options?.title, matched, caseRoot: matched ? caseRoot : null });
  return { canceled: !matched, filePaths: matched ? [caseRoot] : [] };
};
function confirmDialog(...args) {
  const options = args.at(-1);
  assert.equal(options.message, '确认发布当前已复核的安全材料？发布后 Agent 可按授权读取。');
  assert.equal(currentOrigin?.id, 'publish');
  assert.ok(Array.isArray(options.buttons) && options.buttons.length >= 2);
  transcript.dialogs.push({ kind: 'native-confirm', message: options.message, buttons: options.buttons,
    response: 0, confirmed: true, origin: { ...currentOrigin } });
  return 0;
}
dialog.showMessageBoxSync = confirmDialog;
dialog.showMessageBox = async (...args) => ({ response: confirmDialog(...args), checkboxChecked: false });
const evaluate = (script) => window.webContents.executeJavaScript(script, true);
const until = (expression, budgetMs = 300_000) => waitForDeliveredUi(expression,
  { evaluate, stage: currentStage, budgetMs });
async function stage(name) { currentStage = name; transcript.stage = name; console.log(`[packaged UI] ${name}`); await flush(); }
async function control(id, kind, selector, options = {}) {
  await stage(id);
  const item = { seq: transcript.controls.length + 1, id, kind, selector, ...options };
  currentOrigin = { seq: item.seq, id, kind, selector };
  const receipt = await until(controlScript(item)); Object.assign(item, receipt);
  item.label ??= receipt.before.label;
  transcript.controls.push(item); await flush(); return item;
}
const click = (id, selector, label) => control(id, 'click', selector, label ? { label } : {});
async function response(id, action, allowFailure = false) {
  const sequence = transcript.controls.findLast((item) => item.id === id)?.seq;
  assert.ok(sequence, `control receipt absent for ${id}`);
  const budget=process.env.WB05_UI==='1'?wb05ReplyBudgetMs(action):process.env.WB04B_UI==='1'&&/^(?:release\.|recovery\.|audit\.|access\.)|^list-imports$/u.test(action)
    ?(await import('./release-sensitive-budget.mjs')).replyBudgetMs(action):300000;
  const started=Date.now();let row;
  try{row = await waitForDeliveredUi('observed IPC', { stage: `${id}/${action}`,budgetMs:budget,
    evaluate: (script) => script === 'observed IPC' ? transcript.steps.findLast((s) => s.origin?.id === id
      && s.origin.seq === sequence && s.action === action
      && (s.response || s.error)) : evaluate(script) });
  }finally{(transcript.replyTimings??=[]).push({id,action,budgetMs:budget,waitedMs:Date.now()-started});await flush();}
  if (row.error) throw row.error;
  if (!allowFailure) assert.equal(row.response.ok, true, `${action}: ${JSON.stringify(row.response.error)}`);
  await flush(); return row.response;
}
async function snapshot(name, selector) {
  transcript.dom[name] = await evaluate(`(() => { const panel=document.querySelector(${JSON.stringify(selector)});
    return {hash:location.hash,panelPresent:panel!==null,visibleText:panel?.textContent ?? '',
      badgeText:panel?.querySelector('.task-badge')?.textContent ?? null,
      publicationHintText:Array.from(panel?.querySelectorAll('.workspace-summary > span') ?? [])
        .find(node=>(node.textContent?.trim() ?? '').startsWith('发布状态：'))?.textContent ?? null,
      workspaceIdText:panel?.querySelector('.workspace-summary > small')?.textContent ?? null,
      readText:panel?.querySelector('.release-read-result')?.textContent ?? null,
      readControlPresent:Array.from(panel?.querySelectorAll('button') ?? []).some(b=>b.textContent.trim()==='读取授权材料')}; })()`);
  await flush(); return transcript.dom[name];
}
async function ask(channel, action, fields = {}, allowFailure = false, probe = false) {
  await stage(`${probe ? 'negative probe' : 'synthetic preparation'} ${action}`);
  currentOrigin = { kind: probe ? 'revocation-probe' : 'synthetic-preparation', id: probe ? 'revoked-read-probe' : action };
  const input = { protocolVersion: 1, requestId: randomUUID(), workspaceId, action, ...fields };
  let reply;
  for (let attempt = 1; attempt <= 4; attempt += 1) {
    reply = await evaluate(`window.${channel}.request(${JSON.stringify({ ...input, requestId: randomUUID() })})`);
    await flush();
    if (reply.ok || reply.error?.code !== 'BUSY' || attempt === 4) break;
    await delay(500 * attempt);
  }
  if (!allowFailure) assert.equal(reply.ok, true, `${action}: ${JSON.stringify(reply.error)}`);
  return allowFailure ? reply : reply.result;
}
async function navigate(id, hash) {
  await control(id, 'navigate', `aside.workflow-rail a[href="${hash}"]`);
  await until(`location.hash === ${JSON.stringify(hash)}`);
}
async function showPublication() {
  await click('publish-tab', '[data-release-panel] .release-tabs button', '发布');
  await click('read-status', '[data-release-tab="publish"] .release-actions button', '读取发布状态');
  const status = (await response('read-status', 'release.status')).result;
  assert.deepEqual(status.current, transcript.publicationCurrent);
  const currentLabel = `当前版本：${transcript.publicationCurrent.releaseId}`;
  await until(`document.querySelector('[data-release-tab="publish"]')?.textContent?.includes(${JSON.stringify(currentLabel)}) === true`);
  transcript.publicationPage = await snapshot('publication', '[data-release-tab="publish"]');
  transcript.checks.currentVersionDisplayed = true;
}
async function journey() {
  const identity = JSON.parse(await readFile(join(packageRoot, 'package.json'), 'utf8'));
  assert.equal(app.getName(), identity.name); assert.equal(app.getVersion(), identity.version);
  transcript.identity = { name: app.getName(), version: app.getVersion(), matches: true };
  const entry = join(packageRoot, 'out/main/index.js');
  transcript.packageEntry = { path: entry, sha256: sha(await readFile(entry)) };
  if(process.env.WB04B_UI==='1'){
    transcript.bootstrap=await verifySensitiveBootstrap(process.env.WB04B_BOOT_MANIFEST,process.env.WB04B_BOOT_SHA);await flush();
  }
  await import(pathToFileURL(entry).href);
  const deadline = Date.now() + 60_000;
  while ((!window || !loaded) && Date.now() < deadline) await delay(50);
  assert.ok(window && loaded, 'delivered renderer did not load');
  for (const restore of restores) restore();
  transcript.renderer = { url: window.webContents.getURL(), preload: window.webContents.getLastWebPreferences().preload };
  await click('open-case', '[data-action="open-workspace"]');
  await until(`document.querySelector('.workspace-summary')?.textContent?.includes(${JSON.stringify(workspaceId)}) === true`);
  transcript.checks.openedSameCase = true;
  if (session === 'publish') {
    const policy = await ask('caseActions', 'policy.get');
    const catalog = JSON.parse(process.env.WB04A_UI_CATALOG);
    const updated = await ask('caseActions', 'policy.set', { expectedPolicyDigest: policy.policyDigest,
      policy: { policyVersion: catalog.policyVersion, enabled: catalog.categories.map((item) => item.id) }, clientToken: randomUUID() });
    const scan = await ask('caseActions', 'scan.run', { policyDigest: updated.policyDigest, materialIds,
      timeoutMs: 180_000, clientToken: randomUUID() });
    const { policyDigest: _policyDigest, ...receipt } = scan;
    await ask('caseActions', 'resolve.run', { scanReceiptDigest: digest(receipt), clientToken: randomUUID() });
    const listing = await ask('caseActions', 'review.list'); assert.ok(listing.rows.length > 0);
    const reviewContextDigest = digest({ reviewVersion: listing.reviewVersion, resolutionVersion: listing.resolutionVersion, rows: listing.rows });
    for (const row of listing.rows) {
      const decisions = await ask('caseActions', 'decisions.state');
      await ask('caseActions', 'review.decide', { kind: row.suggestedToken ? 'confirm' : 'keep', rowId: row.rowId,
        actor: 'wb04a-synthetic-ui-reviewer', reviewContextDigest,
        expectedDecisionDigest: decisions.records.at(-1)?.digest ?? '0'.repeat(64), clientToken: randomUUID() });
    }
    transcript.checks.realOcrReviewed = true;
    await navigate('review-navigation', '#review'); await until("document.querySelector('[data-region-plan]') !== null");
    await click('final-region-plan', '[data-region-plan] .region-actions button', '重算最终遮挡计划');
    await response('final-region-plan', 'region.final-plan'); await until("document.querySelector('[data-final-region-plan]') !== null");
    await click('safe-render', '[data-region-plan] .region-actions button', '生成安全图片');
    await until("document.querySelector('[data-safe-render]') !== null", 900_000);
    const pageCount = await evaluate("document.querySelectorAll('[data-safe-render] button').length"); assert.equal(pageCount, 2);
    transcript.safePagesDisplayed = []; transcript.safePageDisplays = [];
    for (let index = 1; index <= pageCount; index += 1) {
      const selector = `[data-safe-render] button:nth-of-type(${index})`;
      const label = await evaluate(`document.querySelector(${JSON.stringify(selector)})?.textContent`);
      const expectedPage = /第 (\d+) 页/u.exec(label)?.[1]; assert.ok(expectedPage);
      await click(`safe-page-${index}`, selector);
      const pageReply = (await response(`safe-page-${index}`, 'region.page')).result;
      await until(`(() => {const image=document.querySelector('[data-safe-picture]'); return image instanceof HTMLImageElement
        && image.complete && image.naturalWidth>0 && image.getAttribute('data-safe-picture')===${JSON.stringify(expectedPage)};})()`);
      const displayed = await evaluate(`(() => { const image=document.querySelector('[data-safe-picture]');
        return {page:Number(image.getAttribute('data-safe-picture')),hash:location.hash,complete:image.complete,
          naturalWidth:image.naturalWidth,naturalHeight:image.naturalHeight,src:image.src}; })()`);
      assert.equal(displayed.src, `data:image/png;base64,${pageReply.image}`);
      const imageBytes = Buffer.from(pageReply.image, 'base64');
      assert.equal(imageBytes.length, pageReply.bytes); assert.equal(sha(imageBytes), pageReply.sha256);
      delete displayed.src;
      transcript.safePagesDisplayed.push(displayed.page);
      transcript.safePageDisplays.push({ ...displayed, documentId: pageReply.documentId, sha256: pageReply.sha256,
        renderDigest: pageReply.renderDigest, domSha256: sha(imageBytes) });
    }
    assert.deepEqual(transcript.safePagesDisplayed, [1, 2]); transcript.safePageCount = pageCount; transcript.checks.safePagesDisplayed = true;
    await click('inspect-preview', '[data-region-plan] .region-actions button', '核对当前文本预览');
    await until("document.querySelector('[data-review-preview]') !== null");
    await click('confirm-preview', '[data-region-plan] .region-actions button', '确认当前文本预览');
    const confirmation = (await response('confirm-preview', 'review.confirm-preview')).result;
    await until("document.querySelector('[data-region-plan]')?.textContent?.includes('已记录这版文本预览的人工确认') === true");
    await snapshot('previewConfirmed', '[data-region-plan]');
    await click('check-readiness', '[data-region-plan] .region-actions button', '复核就绪检查');
    await until("document.querySelector('[data-review-readiness][data-ready=\"true\"]') !== null"); transcript.checks.ready = true;
    await navigate('publication-navigation', '#publish');
    await click('inspect-plan', '[data-release-tab="publish"] .release-actions button', '检查发布计划');
    const plan = (await response('inspect-plan', 'release.plan')).result; assert.equal(plan.publishable, true);
    await until(`document.querySelector('[data-release-tab="publish"]')?.textContent?.includes(${JSON.stringify(plan.releaseId)}) === true`);
    await snapshot('plan', '[data-release-tab="publish"]');
    await control('reviewer', 'input', '[data-release-tab="publish"] input', { value: 'wb04a-synthetic-ui-reviewer' });
    await click('publish', '[data-release-tab="publish"] button', '发布当前计划');
    const published = (await response('publish', 'release.publish')).result;
    assert.equal(published.current.releaseId, plan.releaseId); transcript.publicationCurrent = published.current;
    await writeFile(savedPath, JSON.stringify({ current: published.current, previewDigest: confirmation.previewDigest }) + '\n');
    transcript.checks.publishedThroughIpc = true;
    if(process.env.WB05_UI==='1'){
      await click('sign-tab','[data-release-panel] .release-tabs button','签署');
      await click('sign-status','[data-release-tab="sign"] button','读取当前版本');
      const signing=(await response('sign-status','release.status')).result.signing;assert.ok(signing);
      await click('sign-current','[data-release-tab="sign"] button','签署当前版本');
      const signed=(await response('sign-current','release.sign')).result;
      assert.equal(signed.releaseId,published.current.releaseId);assert.equal(signed.manifestSha256,published.current.manifestSha256);
      transcript.checks.signedThroughUi=true;transcript.signature=signed;
      const saved=JSON.parse(await readFile(savedPath,'utf8'));saved.signature=signed;await writeFile(savedPath,JSON.stringify(saved)+'\n');
    }
    if(process.env.WB04B_UI==='1'){
      const {sensitiveActions}=await import('./release-sensitive-controls.mjs');
      const sensitiveStages=[];
      transcript.sensitive=await sensitiveActions({repo:process.env.WB04B_QA_REPO,caseRoot,token:randomUUID,click,response,ask,
        assertDisabled:(selector,label)=>until(`Array.from(document.querySelectorAll(${JSON.stringify(selector)})).some(node=>node.textContent?.trim()===${JSON.stringify(label)}&&node.disabled)`),
        input:(id,selector,value)=>control(id,'input',selector,{value}),
        assertNoPrivate:async(values)=>{const visible=await evaluate(`document.querySelector('[data-release-panel]').textContent`);
          const sample=JSON.stringify(transcript.steps.filter(row=>row.channel==='caseRelease'))+visible;
          for(const value of values)assert.equal(sample.includes(value),false,'recovered plaintext on release surface');},
        requestFor:(id,action)=>transcript.steps.findLast(row=>row.origin?.id===id&&row.action===action)?.request,
        stage:async(name,body)=>{const startedAt=new Date().toISOString();await stage(`sensitive/${name}`);const result=await body();sensitiveStages.push({name,startedAt,completedAt:new Date().toISOString()});return result;}});
      transcript.sensitive.stages=sensitiveStages;
      const shotPath=process.env.WB04A_UI_SCREENSHOT.replace(/\.png$/u,'-sensitive.png');
      const shot=await capturePagePng(window.webContents);await writeFile(shotPath,shot);transcript.sensitive.screenshot={path:shotPath,sha256:sha(shot)};
      const saved=JSON.parse(await readFile(savedPath,'utf8'));saved.sensitive=transcript.sensitive;await writeFile(savedPath,JSON.stringify(saved)+'\n');
    }
  } else {
    assert.equal(session, 'restart'); const saved = JSON.parse(await readFile(savedPath, 'utf8'));
    transcript.publicationCurrent = saved.current;
    if(process.env.WB04B_UI==='1'){
      assert.ok(saved.sensitive);const old=saved.sensitive;
      assert.equal(sha(await readFile(join(caseRoot,'04_审计与恢复/release-signatures.jsonl'))),old.signatureSha256);
      assert.equal(sha(await readFile(join(caseRoot,'04_审计与恢复/recovered-mapping.json'))),old.recoveredSha256);
      const refused=await ask('caseRelease','recovery.run',{grantId:old.grant.grantId,clientToken:randomUUID()},true,true);
      assert.equal(refused.ok,false);assert.equal(refused.error.code,'SENSITIVE_RECOVERY_GRANT_UNKNOWN');
      const replay=await ask('caseRelease','recovery.run',{grantId:old.runIntent.grantId,clientToken:old.runIntent.clientToken});assert.deepEqual(replay,old.recovered);
      transcript.sensitiveRestart={oldGrantRefused:true,signatureSha256:old.signatureSha256,recoveredSha256:old.recoveredSha256};
    }
    await navigate('publication-navigation', '#publish'); await showPublication(); transcript.checks.persistedPublication = true;
    await click('access-tab', '[data-release-panel] .release-tabs button', '授权读取');
    await click('grant-access', '[data-release-tab="access"] button', '授权读取当前版本');
    const grant = (await response('grant-access', 'access.grant')).result;
    assert.equal(grant.releaseId, saved.current.releaseId); assert.equal(grant.manifestSha256, saved.current.manifestSha256);
    await until(`document.querySelector('[data-release-tab="access"]')?.textContent?.includes(${JSON.stringify(grant.releaseId)}) === true`);
    await snapshot('accessGranted', '[data-release-tab="access"]');
    await click('list-materials', '[data-release-tab="access"] button', '列出已导入材料');
    await response('list-materials', 'list-imports');
    const manifest = JSON.parse(await readFile(join(process.env.WB04A_UI_PUBLISH_ROOT, 'versions', saved.current.releaseId, 'manifest.json'), 'utf8'));
    const file = manifest.entries.find((entry) => entry.path.startsWith('documents/')); assert.ok(file);
    const path = `versions/${saved.current.releaseId}/${file.path}`;
    if(process.env.WB04B_UI==='1'){
      const {probeSensitiveAgent}=await import('./packaged-sensitive-agent.mjs');
      transcript.sensitiveRestart.agentIsolation=await probeSensitiveAgent({packageRoot,caseRoot,workspaceId,
        ownedRoot:process.env.WB04B_OWNED_ROOT,qaRepo:process.env.WB04B_QA_REPO,
        document:join(process.env.WB04A_UI_PUBLISH_ROOT,path)});await flush();
    }
    await until(`Array.from(document.querySelector('[data-release-tab="access"] select')?.options ?? []).some(o=>o.value===${JSON.stringify(path)})`);
    await control('select-material', 'change', '[data-release-tab="access"] select', { value: path });
    await click('read-access', '[data-release-tab="access"] button', '读取授权材料');
    const display = (await response('read-access', 'access.read')).result;
    assert.deepEqual(Object.keys(display ?? {}).sort(), ['headingOrigin', 'material']);
    const material = display.material;
    assert.deepEqual(Object.keys(material ?? {}).sort(), ['byteSize', 'digest', 'documentId', 'heading', 'paragraphs', 'path']);
    assert.ok(Array.isArray(material.paragraphs) && material.paragraphs.length <= 512
      && material.paragraphs.every((paragraph) => typeof paragraph === 'string'));
    assert.ok(display.headingOrigin === 'none' ? material.heading === null && material.paragraphs.length === 0
      : display.headingOrigin === 'markdown' ? typeof material.heading === 'string'
        : display.headingOrigin === 'first-paragraph' && material.paragraphs.length > 0
          && material.paragraphs[0].length > 0 && material.heading === material.paragraphs[0]);
    assert.equal(material.digest, file.digest); assert.equal(material.byteSize, file.byteSize);
    transcript.materialRead = { path, documentId: material.documentId, digest: file.digest, byteSize: file.byteSize };
    await until("document.querySelector('[data-release-tab=\"access\"] .release-read-result') !== null");
    await snapshot('materialRead', '[data-release-tab="access"]'); transcript.checks.isolatedMaterialRead = true;
    await click('revoke-access', '[data-release-tab="access"] button', '撤销授权'); await response('revoke-access', 'access.revoke');
    await until("document.querySelector('[data-release-panel] [role=\"status\"]')?.textContent?.trim() === '授权已撤销。'");
    const revokedDom = await snapshot('revoked', '[data-release-panel]'); assert.equal(revokedDom.readControlPresent, false);
    const refused = await ask('caseRelease', 'access.read', { grantId: grant.grantId, path }, true, true);
    assert.equal(refused.ok, false); assert.equal(refused.error.code, 'PATH_REVOKED'); transcript.checks.revokedLeaseRefused = true;
  }
  await showPublication();
  await snapshot('workspacePublication', '.workspace-panel');
  const imagePath = process.env.WB04A_UI_SCREENSHOT; await delay(100);
  const bytes = await capturePagePng(window.webContents); await writeFile(imagePath, bytes);
  transcript.screenshot = { path: imagePath, sha256: sha(bytes) };
  transcript.status = 'passed'; await flush(); app.exit(0);
}
app.whenReady().then(journey).catch(async (error) => {
  transcript.status = 'failed'; transcript.error = String(error?.stack ?? error); await flush(); app.exit(1);
});
