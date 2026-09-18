// WB-01 design probe.
//
// This file reports readings, not verdicts.  It has no `status` field and does
// not aggregate its own checks, because the thing it exists to prevent is a
// design document whose numbers can only be checked by re-reading the design
// document.  Every reading below is either taken by *executing* the contract in
// question (zod schemas are imported, not grepped) or by reading a named file at
// a named line, so a reader can recompute any single row without rerunning the
// whole probe.
//
// Two readings are deliberately textual, and both say so in their `detail`:
// panel mounting is read out of App.tsx's JSX, and the ledger window is read out
// of signature.py's line numbers.  For those two the probe pairs the text
// reading with a second, independent measurement (a directory walk, and the
// neighbouring call that makes the window a window) so that the number is not
// the only thing standing behind the claim.
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { IPC_CHANNELS, ERROR_MESSAGES, statusRequestSchema } from '../../desktop/shared/ipc-contract.ts';
import { workspaceRequestSchema, workspaceMessages, matchesWorkspaceResponse, workspaceChannel } from '../../desktop/shared/workspace-contract.ts';
import { agentDataPolicy } from '../../desktop/shared/agent-policy.ts';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const read = (path) => readFileSync(join(ROOT, path), 'utf8').replaceAll('\r\n', '\n');
const lines = (path) => read(path).split('\n');
const checks = [];
const record = (id, subject, detail, measured) => checks.push({ id, subject, detail, measured });

// --- 1. the renderer-facing request channel ---------------------------------
// `app.status` is admitted; anything else on this channel is refused.  The
// second half is the part that matters: a channel that only *documents* its one
// method can still admit others, so the probe asks the schema directly.
{
  const base = { protocolVersion: 1, requestId: '00000000-0000-4000-8000-000000000000', params: {}, timeoutMs: 5000 };
  const admitted = ['app.status', 'workspace.open', 'case.scan', 'release.publish']
    .map((method) => ({ method, admitted: statusRequestSchema.safeParse({ ...base, method }).success }));
  record('renderer-request-surface', 'desktop/shared/ipc-contract.ts',
    `请求信道 ${IPC_CHANNELS.request}；错误码 ${Object.keys(ERROR_MESSAGES).length} 个；` +
    `唯一被接受的方法 ${admitted.filter((row) => row.admitted).map((row) => row.method).join(',') || '(无)'}`,
    { channels: IPC_CHANNELS, errorCodeCount: Object.keys(ERROR_MESSAGES).length, errorCodes: Object.keys(ERROR_MESSAGES), admitted });
}

// --- 2. the workspace channel ----------------------------------------------
// The action list is *tested*, not grepped: each candidate is handed to the real
// union, and the response matcher is asked whether it would accept a response
// describing a different action.  A union whose branches all parse but whose
// matcher ignores the action would let `list-routes` answer a `route-material`
// call, which is the confusion this reading rules out.
{
  const id = '00000000-0000-4000-8000-000000000000';
  const materialId = '11111111-1111-4111-8111-111111111111';
  const candidates = {
    create: { caseLabel: '探针案件' }, open: {}, status: {}, 'import-files': {}, 'import-folder': {},
    'list-imports': {}, 'list-routes': {},
    'route-material': { materialId, mode: 'auto', timeoutMs: 840000 },
  };
  const admitted = Object.entries(candidates).map(([action, extra]) => ({
    action, admitted: workspaceRequestSchema.safeParse({ protocolVersion: 1, requestId: id, action, ...extra }).success,
  }));
  const routeInput = { protocolVersion: 1, requestId: id, action: 'route-material', materialId, mode: 'auto', timeoutMs: 840000 };
  const listInput = { protocolVersion: 1, requestId: id, action: 'list-routes' };
  const routesOnly = { protocolVersion: 1, requestId: id, ok: true, workspace: { workspaceId: id, caseLabel: 'x', revision: 1, publication: 'unpublished' }, cancelled: false, routes: [] };
  const routeOnly = { protocolVersion: 1, requestId: id, ok: true, workspace: { workspaceId: id, caseLabel: 'x', revision: 1, publication: 'unpublished' }, cancelled: false, route: { workspaceId: id, materialId, mode: 'auto' } };
  const crossTalk = workspaceRequestSchema.safeParse(routeInput).success && workspaceRequestSchema.safeParse(listInput).success
    ? { routesAnsweringRouteMaterial: matchesWorkspaceResponse(routeInput, routesOnly), routeAnsweringListRoutes: matchesWorkspaceResponse(listInput, { ...routesOnly, routes: undefined, route: routesOnly.route ? undefined : {} }) }
    : { routesAnsweringRouteMaterial: null, routeAnsweringListRoutes: null };
  record('workspace-surface', 'desktop/shared/workspace-contract.ts',
    `信道 ${workspaceChannel}；动作 ${admitted.filter((row) => row.admitted).length} 个（候选 ${Object.keys(candidates).length} 个）；` +
    `工作区错误码 ${Object.keys(workspaceMessages).length} 个；跨动作应答被拒 ${crossTalk.routesAnsweringRouteMaterial === false}`,
    { channel: workspaceChannel, admitted, workspaceCodeCount: Object.keys(workspaceMessages).length, crossTalk });
}

// --- 3. the preload surface -------------------------------------------------
// Read out of the preload source, then paired with the count of distinct
// channels the preload can invoke.  The pair is the point: two globals each
// calling `invoke` could still be one channel, and one global could reach three.
{
  const text = read('desktop/electron/preload.ts');
  const globals = [...text.matchAll(/exposeInMainWorld\(\s*'([^']+)'/g)].map((match) => match[1]);
  // The channel is not a literal here: each bridge is handed a function that
  // closes over the channel name its own contract module exports.  So the honest
  // reading is the number of invoke call sites, plus the factories that supply
  // their argument, not a set of channel strings this file never spells.
  const invokeSites = text.match(/ipcRenderer\.invoke\(/g)?.length ?? 0;
  const factories = [...text.matchAll(/create([A-Za-z]*Bridge)\(/g)].map((match) => match[1]);
  record('preload-surface', 'desktop/electron/preload.ts',
    `渲染进程可见的全局对象 ${globals.length} 个（${globals.join('、')}）；invoke 调用点 ${invokeSites} 处，由 ${factories.join('、')} 各自封住自己的信道名（本文件不出现信道字面量）`,
    { globals, invokeSites, factories, bytes: Buffer.byteLength(text) });
}

// --- 4. panel mounting -----------------------------------------------------
// Two independent measurements of the same thing: which panels the JSX renders,
// and whether the unrendered ones are reachable from any production file at all.
{
  const panelFiles = readdirSync(join(ROOT, 'desktop/renderer/src')).filter((name) => name.endsWith('Panel.tsx'));
  const jsx = read('desktop/renderer/src/App.tsx');
  const mounted = panelFiles.filter((name) => new RegExp(`<${name.replace('.tsx', '')}\\b`).test(jsx));
  const unmounted = panelFiles.filter((name) => !mounted.includes(name));
  const reach = {};
  for (const name of unmounted) {
    const stem = name.replace('.tsx', '');
    reach[stem] = [];
    for (const dir of ['desktop/electron', 'desktop/shared', 'tools', 'tests/product']) {
      for (const file of walk(join(ROOT, dir))) {
        if (file.endsWith(name) || file.includes(join('renderer', 'src'))) continue;
        if (readFileSync(file, 'utf8').includes(stem)) reach[stem].push(file.slice(ROOT.length).replaceAll('\\', '/'));
      }
    }
    reach[stem] = reach[stem].sort();
  }
  record('panel-mount', 'desktop/renderer/src/App.tsx',
    `面板组件 ${panelFiles.length} 个，App.tsx 渲染 ${mounted.length} 个；未渲染 ${unmounted.length} 个，其生产侧引用点 ${Object.values(reach).flat().length} 个`,
    { panelFiles: panelFiles.sort(), mounted: mounted.sort(), unmounted: unmounted.sort(), productionReach: reach });
}
function walk(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => entry.isDirectory()
    ? walk(join(dir, entry.name)) : [join(dir, entry.name)]);
}

// --- 5. engine modules and their version constants --------------------------
// The engine column of the gap matrix, taken from the modules themselves rather
// than from the task book's prose about them.
{
  const modules = {
    categories: 'python-core/desensitizer_core/sensitive/categories.py',
    scan: 'python-core/desensitizer_core/sensitive/scan.py',
    folding: 'python-core/desensitizer_core/sensitive/folding.py',
    resolution: 'python-core/desensitizer_core/sensitive/resolution.py',
    vault: 'python-core/desensitizer_core/sensitive/vault.py',
    review: 'python-core/desensitizer_core/sensitive/review.py',
    decisions: 'python-core/desensitizer_core/sensitive/decisions.py',
    batch: 'python-core/desensitizer_core/sensitive/batch.py',
    preview: 'python-core/desensitizer_core/sensitive/preview.py',
    manual: 'python-core/desensitizer_core/sensitive/manual.py',
    regions: 'python-core/desensitizer_core/sensitive/regions.py',
    signature: 'python-core/desensitizer_core/sensitive/signature.py',
    recovery: 'python-core/desensitizer_core/sensitive/recovery.py',
    audit: 'python-core/desensitizer_core/sensitive/audit.py',
    verify: 'python-core/desensitizer_core/sensitive/verify.py',
    safe_markdown: 'python-core/desensitizer_core/publish/safe_markdown.py',
    agent_index: 'python-core/desensitizer_core/publish/agent_index.py',
    release_allowlist: 'python-core/desensitizer_core/publish/release_allowlist.py',
    atomic_release: 'python-core/desensitizer_core/publish/atomic_release.py',
    agent_access: 'python-core/desensitizer_core/publish/agent_access.py',
  };
  const inventory = {};
  for (const [name, path] of Object.entries(modules)) {
    // The value has to look like a version, not merely sit next to a name that
    // ends in VERSION: the module also exports refusal *code* constants, and
    // `SENSITIVE_PUBLISH_NO_VERSION` is one of them.
    const found = [...read(path).matchAll(/^([A-Z][A-Z0-9_]*VERSION)\s*=\s*'([^']+)'/gm)]
      .filter(([, , value]) => /-v\d+$/.test(value))
      .map(([, key, value]) => `${key}=${value}`);
    inventory[name] = { path, versions: found };
  }
  const withVersions = Object.values(inventory).filter((row) => row.versions.length).length;
  record('engine-inventory', 'python-core/desensitizer_core/{sensitive,publish}',
    `设计覆盖的引擎模块 ${Object.keys(inventory).length} 个，其中 ${withVersions} 个带可读版本常量`,
    inventory);
}

// --- 5b. the same versions on the TypeScript side ---------------------------
// The design's contract column names files, and a reader checking it needs the
// names the TypeScript side actually exports, not the engine's.  The two must be
// equal; that equality is already fixed by the contract tests, so this reading
// only reports it rather than re-deciding it.
{
  const contracts = ['sensitive-contract', 'review-contract', 'decision-contract', 'batch-contract', 'preview-contract',
    'manual-contract', 'region-contract', 'safe-markdown-contract', 'agent-index-contract', 'release-allowlist-contract',
    'atomic-release-contract', 'agent-access-contract'];
  const versions = {};
  for (const name of contracts) {
    const found = [...read(`desktop/shared/${name}.ts`).matchAll(/^export const ([A-Z][A-Z0-9_]*VERSION)\s*=\s*'([^']+)'/gm)]
      .map(([, key, value]) => `${key}=${value}`);
    versions[name] = found;
  }
  record('ts-contract-versions', 'desktop/shared/*.ts',
    `共享契约 ${contracts.length} 份，导出 ${Object.values(versions).flat().length} 个版本常量`,
    versions);
}

// --- 6. native broker operations -------------------------------------------
// The protected read/write entry point, as it exists.  The reading that matters
// is the *difference* between what the TypeScript client can ask for and what
// the native op allowlist will answer: a client method with no allowlist entry
// could never work, and an allowlist op with no client method is unreachable.
{
  const ts = read('desktop/electron/paths/native-broker.ts');
  const methods = [...ts.matchAll(/async ([a-zA-Z]+)\(/g)].map(([, name]) => name).filter((name) => name !== 'close');
  const requestOps = new Set([...ts.matchAll(/this\.request\('([a-z-]+)'/g)].map(([, op]) => op));
  const cs = read('desktop/native/PathBroker.cs');
  // Two different allowlists live in the native helper and must not be conflated:
  // one bounds the *keys* a frame may carry, the other bounds the *operation*.
  const inputKeys = (cs.match(/var allowed = new HashSet<string> \{([^}]*)\}/)?.[1] ?? '')
    .split(',').map((part) => part.trim().replaceAll('"', '')).filter(Boolean);
  const opNames = new Set([...cs.matchAll(/op\s*[!=]=\s*"([a-z-]+)"/g)].map(([, op]) => op));
  // The dispatch list at the protocol gate is written as one long `op != ...`
  // chain, so it is read out of that line as well rather than trusted to the
  // comparisons above, which sit in the branches that handle each operation.
  const gate = cs.split('\n').find((line) => line.includes('op != "inspect"')) ?? '';
  for (const [, op] of gate.matchAll(/op != "([a-z-]+)"/g)) opNames.add(op);
  const hasAppend = methods.includes('append') || opNames.has('append');
  record('native-broker-ops', 'desktop/electron/paths/native-broker.ts + desktop/native/PathBroker.cs',
    `TypeScript 客户端方法 ${methods.length} 个；原生可执行 op ${opNames.size} 项（${[...opNames].sort().join('、')}）；输入键允许表 ${inputKeys.length} 项；` +
    `「追加」这一操作存在 ${hasAppend}`,
    { methods, requestOps: [...requestOps].sort(), opNames: [...opNames].sort(), inputKeys, hasAppend });
}

// --- 7. the ledger check-to-open window ------------------------------------
// AUD-0918-03's residual risk, expressed as the distance between the last
// check inside `seal()` and the open that follows it.  Both numbers are read off
// the source; the window is their difference, and the neighbouring call (an
// earlier check) is reported too, because "checked twice" and "checked once"
// look the same in a summary and differ here.
{
  const source = lines('python-core/desensitizer_core/sensitive/signature.py');
  const start = source.findIndex((line) => line.startsWith('def seal('));
  const end = start < 0 ? source.length : source.findIndex((line, index) => index > start && line.startsWith('def '));
  const body = source.slice(start, end < 0 ? source.length : end);
  // Every call, including the one written as an assignment: a summary that says
  // "checked twice" without saying one of the two checks is a rebinding would
  // invite the reader to count the same defence twice.
  const checksInside = body.map((line, index) => ({ line: start + index + 1, text: line.trim() }))
    .filter((row) => row.text.includes('_checked_ledger_path('));
  const openAt = body.findIndex((line) => line.includes("open(target, 'a'"));
  const lastCheck = checksInside.at(-1) ?? null;
  const openLine = openAt < 0 ? null : start + openAt + 1;
  record('ledger-check-open-window', 'python-core/desensitizer_core/sensitive/signature.py',
    `seal() 第 ${start + 1}–${(end < 0 ? source.length : end)} 行；检查调用 ${checksInside.length} 次（行 ${checksInside.map((row) => row.line).join('、')}，其中 ${checksInside.filter((row) => row.text.includes('=')).length} 次是重新绑定返回值）；` +
    `打开在第 ${openLine ?? '(未找到)'} 行，与最后一次检查相隔 ${openLine === null || !lastCheck ? '未知' : openLine - lastCheck.line} 行；` +
    `写盘走原生句柄 ${/GetFileInformationByHandle|CreateFileW|os\.open/.test(body.join('\n'))}`,
    { sealStart: start + 1, sealEnd: end < 0 ? source.length : end, checks: checksInside, openLine, hasAtomicHandle: /GetFileInformationByHandle|CreateFileW|os\.open/.test(body.join('\n')) });
}

// --- 8. schema export registry ---------------------------------------------
// `pnpm schema:check` is only as complete as this list, so the reading compares
// the registry against the pins on disk in both directions: a registered schema
// with no pin, and a pin nobody registers, are both design debts.
{
  const text = read('tools/ipc/export-schemas.mjs');
  const body = text.slice(text.indexOf('const schemas = {'), text.indexOf('};', text.indexOf('const schemas = {')));
  const registered = [...body.matchAll(/'([a-z0-9-]+)':/g)].map(([, name]) => name);
  const pins = readdirSync(join(ROOT, 'contracts/ipc')).filter((name) => name.endsWith('.json')).map((name) => name.replace('.json', ''));
  record('schema-export-registry', 'tools/ipc/export-schemas.mjs + contracts/ipc/',
    `登记 ${registered.length} 项、pin ${pins.length} 份；登记无 pin ${registered.filter((name) => !pins.includes(name)).length} 项、pin 未登记 ${pins.filter((name) => !registered.includes(name)).length} 项`,
    { registered: registered.sort(), pins: pins.sort(), registeredWithoutPin: registered.filter((name) => !pins.includes(name)), pinsWithoutRegistration: pins.filter((name) => !registered.includes(name)) });
}

// --- 9. the two boundaries the design must not move -------------------------
{
  const internal = read('desktop/electron/workspace/layout.ts');
  const sections = (internal.match(/const internalDirectories = Object\.freeze\(\[([^\]]*)\]/)?.[1] ?? '')
    .split(',').map((part) => part.trim().replaceAll("'", '')).filter(Boolean);
  const agent = agentDataPolicy;
  record('boundary-constants', 'desktop/electron/workspace/layout.ts + desktop/shared/agent-policy.ts',
    `内部区 ${sections.length} 个分节；Agent 根 ${agent.rootName}，默认判定 ${agent.defaultDecision}，禁止数据 ${agent.forbiddenData.length} 类，白名单规则 ${agent.rules.length} 条`,
    { internalSections: sections, agentRoot: agent.rootName, defaultDecision: agent.defaultDecision, access: agent.access, forbiddenData: agent.forbiddenData, ruleIds: agent.rules.map((rule) => rule.id), requiredChecks: agent.requiredChecks });
}

const document = {
  schemaVersion: 1,
  task: 'WB-01',
  generatedAt: new Date().toISOString(),
  syntheticOnly: true,
  environment: { platform: process.platform, node: process.version, cwdHasSpaces: ROOT.includes(' ') },
  counts: { checks: checks.length, sourcesRead: new Set(checks.map((check) => check.subject)).size },
  checks,
};
process.stdout.write(`${JSON.stringify(document, null, 2)}\n`);
