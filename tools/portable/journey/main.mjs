/**
 * T09.4 packaged journey - the driving entry, first session (建档／导入／OCR) and
 * second session (重启) are the same file selected by `T094_SESSION`.
 *
 * The task's sentence is "在全新目录完成导入、OCR、复核、发布、重启与 Agent 读取",
 * and the test system adds "必须在生产包而非开发环境完成一次完整用户旅程".  So the
 * three steps this entry owns are driven through the *shipped* code: it imports
 * the package's own `out/main/index.js`, which builds the real window, installs
 * the real IPC handlers and the real document routing service, and then speaks to
 * them over the renderer bridge exactly as the shipped screen does.  Nothing here
 * re-implements a product decision, and nothing here reaches into the repository.
 *
 * Three things are arranged rather than measured, and each is reported so a
 * reader can tell it apart from the measured part:
 *
 * **The window is real and its modal is scripted.**  `create` and `import-files`
 * both ask the operating system for a directory through `dialog.showOpenDialog`,
 * which cannot be answered on an unattended machine.  The script arrives as data,
 * each rule is single-use, and every observed modal is written into the transcript
 * with the rule that answered it - so a modal nobody scripted is recorded as
 * `matched: false` rather than silently cancelled.  Everything downstream of the
 * answer is the product's own.
 *
 * **The identity this app presents is a copy.**  Electron takes the application
 * name and version from the `package.json` of the directory it is pointed at, and
 * this entry lives in the repository rather than in the package, so its own
 * `package.json` declares the same three fields.  The copy is not trusted: it is
 * compared field by field against the package's own `package.json` and recorded
 * as `identityMatchesPackage`.  What the product reads from it is
 * `app.getVersion()`; the workspace root comes from `LOCALAPPDATA`, which the
 * board points at a fresh directory so the journey runs where a new user's would
 * and the real machine is left alone.
 *
 * **Nothing here awaits the ready promise at the top level.**  Electron does not
 * emit `ready` until the ESM main entry finishes evaluating, so a top-level
 * `await app.whenReady()` waits for an event that is waiting for the await -
 * a deadlock that looks exactly like a slow start-up.  The journey runs inside a
 * `whenReady().then(...)` callback, and a watchdog registered before it turns any
 * future hang into a `phase` in the transcript instead of a silent child.
 */
import { app, dialog, BrowserWindow } from 'electron';
import { randomUUID } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { verifySensitiveBootstrap } from './verify-sensitive-bootstrap.mjs';

process.noAsar = true;

const PACKAGE = process.env.T094_PACKAGE;
const RESULT = process.env.T094_RESULT;
const SESSION = process.env.T094_SESSION ?? 'first';
const CASE_DIR = process.env.T094_CASE_DIR ?? '';
const WORKSPACE_ID = process.env.T094_WORKSPACE_ID ?? '';
const MATERIALS = JSON.parse(process.env.T094_MATERIALS ?? '[]');
const ROUTE_MODE = process.env.T094_ROUTE_MODE ?? 'force-mineru';
const WATCHDOG_MS = Number(process.env.T094_WATCHDOG_MS ?? 1500000);
const SELF = JSON.parse(await readFile(new URL('./package.json', import.meta.url), 'utf8'));

const transcript = {
  session: SESSION,
  identity: null,
  identityMatchesPackage: null,
  electron: {
    version: process.versions.electron ?? null,
    node: process.versions.node ?? null,
    runAsNode: process.env.ELECTRON_RUN_AS_NODE ?? null,
  },
  app: {},
  dialogs: [],
  steps: [],
  errors: [],
  phase: 'module-evaluated',
};

const flush = async () => {
  if (!RESULT) return;
  await writeFile(RESULT, JSON.stringify(transcript, null, 2), 'utf8');
};
const record = async (name, detail) => {
  transcript.steps.push({ step: name, ...detail });
  await flush();
};

/**
 * A hang and a pass are the same shape to whoever is waiting, so the child owns a
 * deadline: without it the board's `spawnSync` timeout would be the only thing
 * that ever reported the difference, and it cannot say where the run stopped.
 */
let finished = false;
const watchdog = setTimeout(() => {
  if (finished) return;
  transcript.phase = 'watchdog-expired';
  transcript.errors.push(`no completion within ${WATCHDOG_MS} ms`);
  void flush().then(() => app.exit(6));
}, WATCHDOG_MS);
const stop = (code) => {
  finished = true;
  clearTimeout(watchdog);
  void flush().then(() => app.exit(code));
};

// Each rule answers at most one modal, so a title that shows up twice cannot be
// answered twice by one line of script and hide a call site nobody expected.
const rules = JSON.parse(process.env.T094_DIALOGS ?? '[]').map((rule) => ({ ...rule, used: false }));
dialog.showOpenDialog = async (_window, options) => {
  const title = String(options?.title ?? '');
  const rule = rules.find((candidate) => !candidate.used && title.includes(candidate.when));
  if (rule) rule.used = true;
  const entry = {
    title,
    properties: [...(options?.properties ?? [])],
    matched: Boolean(rule),
    when: rule?.when ?? null,
    answer: rule ? { canceled: false, filePaths: [...rule.filePaths] } : { canceled: true, filePaths: [] },
  };
  transcript.dialogs.push(entry);
  await flush();
  return { canceled: entry.answer.canceled, filePaths: [...entry.answer.filePaths] };
};

process.on('uncaughtException', (error) => {
  transcript.errors.push(`uncaughtException: ${String((error && error.stack) || error)}`);
  transcript.phase = 'threw';
  stop(4);
});
process.on('unhandledRejection', (reason) => {
  transcript.errors.push(`unhandledRejection: ${String((reason && reason.stack) || reason)}`);
  transcript.phase = 'threw';
  stop(4);
});

async function bridge(window, action, extra = {}, budgetMs = 300000) {
  const request = { protocolVersion: 1, requestId: randomUUID(), action, ...extra };
  await window.webContents.executeJavaScript(
    'window.__t094 = { done: false };\n'
    + 'try {\n'
    + `  window.caseWorkspace.request(${JSON.stringify(request)})\n`
    + '    .then((r) => { window.__t094 = { done: true, ok: r.ok, response: r }; })\n'
    + '    .catch((e) => { window.__t094 = { done: true, threw: String((e && e.message) || e) }; });\n'
    + '} catch (e) { window.__t094 = { done: true, threw: String((e && e.message) || e), synchronous: true }; }\n',
  );
  const until = Date.now() + budgetMs;
  for (;;) {
    const state = await window.webContents.executeJavaScript('window.__t094');
    if (state?.done) {
      transcript.steps.push({
        step: action,
        request: { action, ...Object.fromEntries(Object.entries(extra).filter(([key]) => key !== 'materialId')) },
        ok: state.ok ?? false,
        ...(state.threw ? { threw: state.threw } : {}),
        ...(state.ok ? { response: state.response } : { error: state.response?.error ?? null }),
      });
      await flush();
      return state;
    }
    if (Date.now() > until) {
      transcript.steps.push({ step: action, request, ok: false, timeoutAfterMs: budgetMs });
      await flush();
      return { done: false, timeout: true };
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
}

/**
 * The window the product builds, captured at construction time.
 *
 * `createMainWindow` makes the `BrowserWindow` and *then* loads the renderer, so a
 * driver that waits for `BrowserWindow.getAllWindows()` and attaches its listeners
 * afterwards has already missed `did-start-loading` - and, on a fast machine,
 * `did-finish-load` too.  Hooking `browser-window-created` is the only place where
 * every lifecycle event can be observed from before the first byte is requested,
 * which is what makes "the renderer never finished loading" explainable.
 */
const created = [];
const lifecycle = [];
app.on('browser-window-created', (_event, window) => {
  created.push(window);
  const contents = window.webContents;
  contents.on('did-start-loading', () => lifecycle.push('did-start-loading'));
  contents.on('did-finish-load', () => lifecycle.push('did-finish-load'));
  contents.on('did-fail-load', (_e, code, description, url) => lifecycle.push(`did-fail-load ${code} ${description} ${url}`));
  contents.on('render-process-gone', (_e, details) => lifecycle.push(`render-process-gone ${details.reason} exitCode=${details.exitCode}`));
  contents.on('preload-error', (_e, path, error) => lifecycle.push(`preload-error ${path} ${String(error && error.message)}`));
  contents.on('console-message', (_e, level, message) => lifecycle.push(`console ${level} ${String(message).slice(0, 300)}`));
});

async function journey() {
  if(process.env.WB04B_UI==='1')transcript.bootstrap=await verifySensitiveBootstrap(process.env.WB04B_BOOT_MANIFEST,process.env.WB04B_BOOT_SHA);
  // The *package's* own entry, not a build of this repository: the two are told
  // apart by the digest the board takes of both, and the identity comparison
  // below is what keeps the copy in `./package.json` honest.
  await import(new URL(`file:///${join(PACKAGE, 'out/main/index.js').replace(/\\/g, '/')}`).href);
  transcript.packageMain = JSON.parse(await readFile(join(PACKAGE, 'package.json'), 'utf8')).main;
  await record('package-entry-imported', { main: transcript.packageMain });

  transcript.app = {
    version: app.getVersion(),
    name: app.getName(),
    appPath: app.getAppPath(),
    isPackaged: app.isPackaged,
    localAppData: process.env.LOCALAPPDATA ?? null,
  };
  await record('app-ready', { version: transcript.app.version, name: transcript.app.name });

  const deadline = Date.now() + 60000;
  while (Date.now() < deadline && created.length === 0) {
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  const window = created[0] ?? null;
  if (!window) throw new Error('no-window');
  await record('window-created', { count: BrowserWindow.getAllWindows().length });

  // What the web contents does between construction and the first paint is where
  // an unattended run loses its only witness - and the listeners have to be
  // attached in a `browser-window-created` handler, not after the window is
  // found, or the events they are meant to explain are already over.
  //
  // The verdict is read out of those events and never out of
  // `webContents.isLoading()`: measured on this machine, the page fired
  // `did-start-loading` and `did-finish-load` in 52 ms while `isLoading()` still
  // answered `true`, so a driver that trusted the flag would have declared a
  // perfectly loaded renderer dead - and a *later* read of the same flag returned
  // `false`, which is the same trap wearing the opposite sign.
  const settled = () => lifecycle.some((event) => event === 'did-finish-load' || event.startsWith('render-process-gone'));
  const observedAt = Date.now();
  while (!settled() && Date.now() - observedAt < 30000) await new Promise((resolve) => setTimeout(resolve, 50));
  transcript.renderer = {
    loaded: lifecycle.includes('did-finish-load'),
    settled: settled(),
    url: window.webContents.getURL(),
    observedAfterMs: Date.now() - observedAt,
    lifecycle,
  };
  await record('renderer-observed', transcript.renderer);
  if (!transcript.renderer.loaded) throw new Error('renderer-never-finished-loading');
  transcript.renderer.bridge = await window.webContents.executeJavaScript(
    'Object.keys(window.caseWorkspace ?? {}).concat(Object.keys(window.caseRedactor ?? {}))',
  );
  await record('renderer-bridge-reachable', { bridge: transcript.renderer.bridge });

  if (SESSION === 'restart') {
    // "重启" means a second process, not a second call: this file is launched
    // again and has to find the workspace the first launch left behind, which is
    // why the id travels in on the command environment rather than in memory.
    if (!WORKSPACE_ID) throw new Error('restart-needs-a-workspace-id');
    const internalRoot = join(process.env.LOCALAPPDATA ?? '', 'CaseRedactor', 'workspaces');
    const selected = join(internalRoot, WORKSPACE_ID);
    rules.push({ when: '内部工作区', filePaths: [selected], used: false });
    const opened = await bridge(window, 'open', {}, 60000);
    const status = await bridge(window, 'status', {}, 60000);
    const imports = await bridge(window, 'list-imports', {}, 60000);
    const routes = await bridge(window, 'list-routes', {}, 60000);
    transcript.restart = {
      selectedDirectoryIsTheWorkspacesOwn: selected.startsWith(internalRoot),
      workspaceRecovered: opened.ok === true && opened.response?.workspace?.workspaceId === WORKSPACE_ID,
      caseLabelRecovered: status.response?.workspace?.caseLabel ?? null,
      documentsRecovered: imports.response?.imports?.documents?.length ?? null,
      routesRecovered: routes.response?.routes?.length ?? null,
    };
    await record('restart-opened', transcript.restart);
  } else {
    if (!CASE_DIR) throw new Error('first-session-needs-a-case-directory');
    if (MATERIALS.length === 0) throw new Error('first-session-needs-materials');
    rules.push({ when: '发布父目录', filePaths: [CASE_DIR], used: false });
    rules.push({ when: '案件材料', filePaths: MATERIALS, used: false });

    const created = await bridge(window, 'create', { caseLabel: 'T09.4 全新目录旅程' }, 60000);
    if (!created.ok) throw new Error(`create-failed: ${JSON.stringify(created.response?.error ?? created)}`);
    transcript.workspaceId = created.response.workspace.workspaceId;

    const imported = await bridge(window, 'import-files', {}, 120000);
    if (!imported.ok) throw new Error(`import-failed: ${JSON.stringify(imported.response?.error ?? imported)}`);
    const documents = imported.response.imports.documents;
    transcript.imported = documents.map((document) => ({
      materialId: document.materialId, name: document.name, bytes: document.bytes,
      sha256: document.sha256, extension: document.extension,
    }));
    if (documents.length !== MATERIALS.length) throw new Error(`imported-${documents.length}-of-${MATERIALS.length}`);

    // Every imported material is routed, not just the first: the board's sentence
    // is one journey, and a journey that parsed one of three materials would leave
    // the other two in `01_原始材料` with nothing downstream able to name them.
    // The mode is chosen per extension rather than passed in, because the two
    // engines read different things - `force-markitdown` on a PDF would be a
    // measurement of the wrong engine, and `auto` would make the engine a
    // reading rather than a decision, which is the one thing a journey must fix.
    transcript.routes = [];
    for (const document of documents) {
      const mode = document.extension === '.pdf' ? ROUTE_MODE : 'force-markitdown';
      const routed = await bridge(window, 'route-material', {
        materialId: document.materialId, mode, timeoutMs: 840000,
      }, 900000);
      if (!routed.ok) throw new Error(`route-failed(${document.name}): ${JSON.stringify(routed.response?.error ?? routed)}`);
      const route = routed.response.route;
      transcript.routes.push({
        name: document.name,
        materialId: document.materialId,
        mode,
        status: route.status,
        finalEngine: route.finalEngine,
        sourceSha256: route.sourceSha256,
        durationMs: route.durationMs,
        attempts: route.attempts.map((attempt) => ({
          engine: attempt.engine, engineVersion: attempt.engineVersion,
          status: attempt.status, jobId: attempt.jobId, durationMs: attempt.durationMs,
        })),
        quality: route.quality
          ? { pageCount: route.quality.pageCount, pagesScored: route.quality.pages?.length ?? null }
          : null,
      });
    }
    await record('materials-routed', { count: transcript.routes.length, routes: transcript.routes });
  }

  transcript.phase = 'completed';
  stop(0);
}

transcript.identity = null;
const packageIdentity = JSON.parse(await readFile(join(PACKAGE, 'package.json'), 'utf8'));
transcript.identity = {
  declared: { name: SELF.name, version: SELF.version, productName: SELF.productName },
  package: { name: packageIdentity.name, version: packageIdentity.version, productName: packageIdentity.productName },
};
transcript.identityMatchesPackage = ['name', 'version', 'productName']
  .every((field) => SELF[field] === packageIdentity[field]);
await record('identity-compared', { matches: transcript.identityMatchesPackage });

// No top-level await past this point: `ready` is what the callback below waits
// for, and module evaluation is what `ready` waits for.
app.whenReady().then(() => {
  journey().catch((error) => {
    transcript.errors.push(`journey: ${String((error && error.stack) || error)}`);
    transcript.phase = 'failed';
    stop(4);
  });
});
