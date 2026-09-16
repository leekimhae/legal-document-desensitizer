# T01.1 Engineering Skeleton Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a startable, locally rendered Windows Electron/React/TypeScript shell plus a fixed embedded-Python self-check that is proven inside a disposable AppContainer.

**Architecture:** electron-vite is the only development/build coordinator. Electron Main owns only the window lifecycle, Preload exposes no capabilities, and the Renderer presents the approved A “卷宗工作台” without business behavior. Python verification is a separate developer acceptance path; it never falls back to PATH Python or an ordinary child process.

**Tech Stack:** Electron 44.1.1, electron-vite 5.0.0, Vite 7.2.6, React 19.2.8, TypeScript 5.9.3, CPython embedded x64 3.12.10, Node built-in test runner, PowerShell/C# Windows interop.

**Spec:** `docs/superpowers/specs/2026-09-04-t01-1-engineering-skeleton-design.md`

## Global Constraints

- Work only on T01.1; file import, parsing, OCR, entity recognition, mappings, business IPC, Job Object supervision and packaging remain out of scope.
- Pin every package dependency to an exact version. Do not use `^`, `~`, `latest` or `*`.
- Python artifact is `python-3.12.10-embed-amd64.zip`, 11,133,606 bytes, SHA-256 `4acbed6dd1c744b0376e3b1cf57ce906f9dc9e95e68824584c8099a63025a3c3`.
- Renderer has no Node/file/process/network capability. Preload exports nothing.
- Main never uses `child_process` for Python. AppContainer verification has no unisolated fallback.
- Each command gets one initial run. After a confirmed root cause, allow one targeted correction and one rerun; stop after a second failure.
- Add or update tests for every change, run the applicable full verification, and create one local commit per task.
- Do not configure a remote, push, or synchronize with GitHub.

## File Map

| Area | Files | Responsibility |
|---|---|---|
| Product commands | `package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml`, `.npmrc`, `.gitignore` | Exact tools, root commands, product/demo separation, generated-file exclusions |
| Electron build | `desktop/electron.vite.config.ts`, `desktop/tsconfig.node.json`, `desktop/tsconfig.web.json` | Fixed Main/Preload/Renderer entrypoints and separate typechecking |
| Desktop authority | `desktop/electron/main.ts`, `desktop/electron/window.ts`, `desktop/electron/preload.ts` | Lifecycle, hardened minimum window settings, empty bridge |
| Renderer | `desktop/renderer/index.html`, `desktop/renderer/src/main.tsx`, `desktop/renderer/src/App.tsx`, `desktop/renderer/src/styles.css` | Approved A “卷宗工作台” and honest disabled state |
| Python core | `python-core/desensitizer_core/__main__.py`, `python-core/tests/test_self_check.py` | Fixed standard-library self-check and negative CLI test |
| Runtime identity | `references/runtime/python-3.12.10-embed-amd64.json`, `references/runtime/python-3.12.10-embed-amd64.files.json`, `tools/windows/prepare-python-runtime.ps1` | Trusted artifact identity, extracted-file inventory and explicit developer-only preparation |
| AppContainer | `tools/windows/AppContainerHarness.cs`, `tools/windows/verify-python-appcontainer.ps1`, `python-core/tests/appcontainer_deny_probe.py` | Disposable profile, fixed launches, boundary proof and cleanup |
| Acceptance | `desktop/electron/acceptance.ts`, `tools/acceptance/capture-workbench.mjs`, `artifacts/T01.1/*`, `README.md`, `docs/产品设计与分阶段任务书.md` | Production Renderer screenshots, machine results and final task status |
| Tests | `tests/product/*.test.mjs`, existing `demo/tests/*.test.mjs` | Contracts, negative cases and P00 regression coverage |

---

### Task 1: Locked Electron product skeleton

**Files:**
- Create: `package.json`
- Create: `pnpm-workspace.yaml`
- Create: `.npmrc`
- Modify: `.gitignore`
- Create: `pnpm-lock.yaml`
- Create: `desktop/electron.vite.config.ts`
- Create: `desktop/tsconfig.node.json`
- Create: `desktop/tsconfig.web.json`
- Create: `desktop/electron/main.ts`
- Create: `desktop/electron/window.ts`
- Create: `desktop/electron/preload.ts`
- Create: `desktop/renderer/index.html`
- Create: `desktop/renderer/src/main.tsx`
- Create: `desktop/renderer/src/App.tsx`
- Test: `tests/product/config-contract.test.mjs`

**Interfaces:**
- Consumes: accepted T00.5 window boundary and the exact versions in the approved spec.
- Produces: `createMainWindow(options?: { show?: boolean; width?: number; height?: number }): BrowserWindow`; root `dev`, `build`, `start`, `test`, `lint`, `typecheck`, `prepare:python`, `verify:python`, and `acceptance:ui` commands.

- [ ] **Step 1: Write the failing configuration contract**

```js
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const pkg = JSON.parse(await readFile(new URL('../../package.json', import.meta.url), 'utf8'));
const exact = {
  electron: '44.1.1',
  'electron-vite': '5.0.0',
  vite: '7.2.6',
  react: '19.2.8',
  'react-dom': '19.2.8',
  typescript: '5.9.3',
};

test('product dependencies and commands are exact', () => {
  const all = { ...pkg.dependencies, ...pkg.devDependencies };
  for (const [name, version] of Object.entries(exact)) assert.equal(all[name], version);
  for (const version of Object.values(all)) assert.doesNotMatch(version, /^[~^*]|latest/);
  for (const name of ['dev', 'build', 'start', 'test', 'lint', 'typecheck', 'prepare:python', 'verify:python', 'acceptance:ui']) {
    assert.equal(typeof pkg.scripts[name], 'string');
  }
});
```

- [ ] **Step 2: Run the focused test and confirm the red state**

Run: `node --test tests/product/config-contract.test.mjs`

Expected: FAIL because the root `package.json` does not exist.

- [ ] **Step 3: Add exact product metadata and scripts**

Create `package.json` with this dependency set and command shape:

```json
{
  "name": "legal-document-desensitizer",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "main": "./out/main/index.js",
  "packageManager": "pnpm@11.19.0",
  "engines": { "node": "24.19.0" },
  "scripts": {
    "dev": "electron-vite dev --config desktop/electron.vite.config.ts",
    "build": "pnpm typecheck && electron-vite build --config desktop/electron.vite.config.ts",
    "start": "electron-vite preview --config desktop/electron.vite.config.ts",
    "test": "node --test tests/product/*.test.mjs && pnpm --dir demo test",
    "lint": "oxlint desktop tools tests/product",
    "typecheck": "tsc --noEmit -p desktop/tsconfig.node.json --composite false && tsc --noEmit -p desktop/tsconfig.web.json --composite false",
    "prepare:python": "powershell -NoProfile -ExecutionPolicy Bypass -File tools/windows/prepare-python-runtime.ps1",
    "verify:python": "powershell -NoProfile -ExecutionPolicy Bypass -File tools/windows/verify-python-appcontainer.ps1",
    "acceptance:ui": "node tools/acceptance/capture-workbench.mjs"
  },
  "dependencies": {
    "react": "19.2.8",
    "react-dom": "19.2.8"
  },
  "devDependencies": {
    "@types/node": "22.19.1",
    "@types/react": "19.2.7",
    "@types/react-dom": "19.2.3",
    "@vitejs/plugin-react": "5.1.1",
    "electron": "44.1.1",
    "electron-vite": "5.0.0",
    "oxlint": "1.76.0",
    "typescript": "5.9.3",
    "vite": "7.2.6"
  }
}
```

Set `pnpm-workspace.yaml` to `packages: ['.']`, `.npmrc` to `save-exact=true`, and ignore `/node_modules/`, `/out/`, `/.runtime/` and `/.t01.1-smoke/`. Do not change the nested `demo` dependency graph.

- [ ] **Step 4: Add the minimal build entries**

`desktop/electron.vite.config.ts` uses named inputs so the package main path is stable:

```ts
import react from '@vitejs/plugin-react';
import { defineConfig } from 'electron-vite';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const desktopRoot = dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  main: { build: { rollupOptions: { input: { index: resolve(desktopRoot, 'electron/main.ts') } } } },
  preload: { build: { rollupOptions: { input: { index: resolve(desktopRoot, 'electron/preload.ts') } } } },
  renderer: { root: resolve(desktopRoot, 'renderer'), plugins: [react()] },
});
```

`desktop/electron/preload.ts` contains only `export {};`. `window.ts` creates a `BrowserWindow` with `contextIsolation: true`, `sandbox: true`, `nodeIntegration: false`, default size `1200 × 780`, minimum `960 × 640`, and the compiled preload path. In development it loads only `ELECTRON_RENDERER_URL`; otherwise it loads `../renderer/index.html`. `main.ts` calls this factory after `app.whenReady()` and contains no filesystem, network or Python process code.

The initial Renderer only mounts `<main>工程骨架准备中</main>` so the first build is independently executable.

- [ ] **Step 5: Install once and create the exact lock**

Run: `pnpm install`

Expected: exit 0, exact direct versions in `pnpm-lock.yaml`, and no changes below `demo/`. This is the only dependency-resolution run for this task unless the failure-budget rule permits one targeted rerun.

- [ ] **Step 6: Verify the skeleton**

Run: `node --test tests/product/config-contract.test.mjs`

Expected: PASS.

Run: `pnpm typecheck && pnpm build && pnpm test`

Expected: all commands exit 0 and `out/main/index.js`, `out/preload/index.js`, and `out/renderer/index.html` exist.

- [ ] **Step 7: Commit**

```powershell
git add package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc .gitignore desktop tests/product/config-contract.test.mjs
git commit -m "build(T01.1): add locked Electron product skeleton"
```

---

### Task 2: A “卷宗工作台” Renderer and real Electron smoke

**Files:**
- Modify: `desktop/renderer/src/App.tsx`
- Create: `desktop/renderer/src/styles.css`
- Modify: `desktop/renderer/src/main.tsx`
- Modify: `desktop/renderer/index.html`
- Modify: `desktop/electron/main.ts`
- Test: `tests/product/renderer-shell.test.mjs`
- Test: `tests/product/electron-window-contract.test.mjs`

**Interfaces:**
- Consumes: `createMainWindow()` from Task 1 and the approved visual hierarchy from the spec.
- Produces: static shell DOM labels; `T011_SMOKE=1` makes Main print `{"event":"t01.1-ready","mode":"development|production"}` after `did-finish-load` and exit without exposing a Renderer bridge.

- [ ] **Step 1: Write failing Renderer and window tests**

```js
test('A workbench has honest disabled actions', async () => {
  const app = await readFile('desktop/renderer/src/App.tsx', 'utf8');
  for (const text of ['卷宗工作台', '导入材料', '解析与识别', '律师复核', '发布给 Agent', '从案件材料开始', '本机离线', '核心运行时：尚未连接']) {
    assert.ok(app.includes(text));
  }
  assert.match(app, /<button[^>]*disabled/);
  assert.doesNotMatch(app, /张三|李四|识别完成|处理进度/);
});

test('window boundary stays local and isolated', async () => {
  const source = await readFile('desktop/electron/window.ts', 'utf8');
  for (const rule of ['contextIsolation: true', 'sandbox: true', 'nodeIntegration: false']) assert.ok(source.includes(rule));
  assert.doesNotMatch(source, /child_process|https?:\/\//);
});
```

- [ ] **Step 2: Run the focused tests and confirm the red state**

Run: `node --test tests/product/renderer-shell.test.mjs tests/product/electron-window-contract.test.mjs`

Expected: FAIL because the approved shell and smoke behavior are absent.

- [ ] **Step 3: Implement the semantic shell**

Use this component shape in `App.tsx`:

```tsx
const stages = ['导入材料', '解析与识别', '律师复核', '发布给 Agent'];

export function App(): React.JSX.Element {
  return (
    <div className="app-shell">
      <header className="titlebar"><strong>卷宗工作台</strong><span>本机离线</span></header>
      <aside aria-label="案件处理流程">
        <ol>{stages.map((stage, index) => <li aria-current={index === 0 ? 'step' : undefined} key={stage}>{stage}</li>)}</ol>
        {import.meta.env.DEV ? <small>开发模式</small> : null}
      </aside>
      <main>
        <section aria-labelledby="start-title">
          <p className="eyebrow">材料导入</p>
          <h1 id="start-title">从案件材料开始</h1>
          <p>材料仅在本机处理，不会上传互联网。</p>
          <p role="status">核心运行时：尚未连接</p>
          <button type="button" disabled aria-describedby="future-file-picker">选择文件</button>
          <span id="future-file-picker">文件选择将在后续任务开放</span>
        </section>
      </main>
    </div>
  );
}
```

`styles.css` defines navy `#142238`, warm gray `#f3f0ea`, dark red `#8f2430`, visible `:focus-visible`, a 248 px workflow rail, and a single-column layout below 1050 px. Do not add icons, UI frameworks, mock case records or animations.

- [ ] **Step 4: Add the bounded smoke exit**

In `main.ts`, when `process.env.T011_SMOKE === '1'`, wait for `did-finish-load`, emit the fixed JSON line with `process.env.ELECTRON_RENDERER_URL ? 'development' : 'production'`, close the window, and quit. The branch must not accept paths, commands or Renderer input.

- [ ] **Step 5: Verify source contracts and both real modes**

Run: `node --test tests/product/renderer-shell.test.mjs tests/product/electron-window-contract.test.mjs`

Expected: PASS.

Run once each from PowerShell:

```powershell
$env:T011_SMOKE='1'; pnpm dev
$env:T011_SMOKE='1'; pnpm start
Remove-Item Env:T011_SMOKE
```

Expected: each mode prints one ready record and exits; Task Manager shows no Electron process whose executable path belongs to this repository.

Run: `pnpm lint && pnpm typecheck && pnpm build && pnpm test`

Expected: all commands exit 0.

- [ ] **Step 6: Commit**

```powershell
git add desktop tests/product/renderer-shell.test.mjs tests/product/electron-window-contract.test.mjs
git commit -m "feat(T01.1): add the dossier workbench shell"
```

---

### Task 3: Fixed embedded-Python core

**Files:**
- Create: `references/runtime/python-3.12.10-embed-amd64.json`
- Create: `references/runtime/python-3.12.10-embed-amd64.files.json`
- Create: `tools/windows/prepare-python-runtime.ps1`
- Create: `python-core/desensitizer_core/__main__.py`
- Create: `python-core/tests/test_self_check.py`
- Test: `tests/product/python-runtime-contract.test.mjs`

**Interfaces:**
- Consumes: the official artifact identity frozen in Global Constraints.
- Produces: `.runtime/python/python.exe`; CLI `python.exe python-core/desensitizer_core/__main__.py --self-check`; one-line JSON `{"protocol":"t01.1-self-check.v1","python":"3.12.10","status":"ok"}`; exit 2 for any other arguments.

- [ ] **Step 1: Write the failing runtime contract**

```js
test('embedded runtime manifest is immutable', async () => {
  const manifest = JSON.parse(await readFile('references/runtime/python-3.12.10-embed-amd64.json', 'utf8'));
  const files = JSON.parse(await readFile('references/runtime/python-3.12.10-embed-amd64.files.json', 'utf8'));
  assert.equal(manifest.bytes, 11133606);
  assert.equal(manifest.sha256, '4acbed6dd1c744b0376e3b1cf57ce906f9dc9e95e68824584c8099a63025a3c3');
  assert.equal(manifest.url, 'https://www.python.org/ftp/python/3.12.10/python-3.12.10-embed-amd64.zip');
  assert.ok(files.entries.length > 10);
  assert.deepEqual(files.entries.map((entry) => entry.path), files.entries.map((entry) => entry.path).toSorted());
});
```

Also assert that Main does not contain `python`, `child_process`, `PATH` lookup or runtime-download code.

- [ ] **Step 2: Run the contract and confirm the red state**

Run: `node --test tests/product/python-runtime-contract.test.mjs`

Expected: FAIL because the manifest and core are absent.

- [ ] **Step 3: Add the immutable manifest and preparation script**

The manifest contains only reviewed identity data:

```json
{
  "schemaVersion": 1,
  "artifact": "python-3.12.10-embed-amd64.zip",
  "version": "3.12.10",
  "architecture": "x64",
  "url": "https://www.python.org/ftp/python/3.12.10/python-3.12.10-embed-amd64.zip",
  "signatureBundleUrl": "https://www.python.org/ftp/python/3.12.10/python-3.12.10-embed-amd64.zip.sigstore",
  "bytes": 11133606,
  "sha256": "4acbed6dd1c744b0376e3b1cf57ce906f9dc9e95e68824584c8099a63025a3c3"
}
```

`prepare-python-runtime.ps1` resolves the repository root, downloads only `manifest.url` to a unique child of `.runtime/staging`, verifies byte count and SHA-256 before extraction, expands into another staging child, and checks `python.exe` and `python312._pth`. It builds `python-3.12.10-embed-amd64.files.json` as a path-sorted array of `{ path, bytes, sha256 }`, rejects unsafe ZIP paths, and on later runs verifies the extracted tree against that committed inventory. Only after all checks pass does it atomically rename staging to `.runtime/python`. Its `finally` removes only the two resolved staging children. It refuses a pre-existing mismatched runtime and never edits the artifact identity manifest.

- [ ] **Step 4: Implement the standard-library CLI and tests**

```py
import json
import sys

PAYLOAD = {"protocol": "t01.1-self-check.v1", "python": "3.12.10", "status": "ok"}

def main(argv: list[str]) -> int:
    if argv != ["--self-check"]:
        print("usage: python __main__.py --self-check", file=sys.stderr)
        return 2
    print(json.dumps(PAYLOAD, ensure_ascii=True, separators=(",", ":"), sort_keys=True))
    return 0

if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
```

`test_self_check.py` uses `unittest` and `subprocess.run([sys.executable, CORE, '--self-check'], shell=False, check=False, capture_output=True, text=True)`. It asserts exact JSON, no stderr, exit 0, and exit 2 for `--self-check extra`.

- [ ] **Step 5: Prepare and verify once**

Run: `pnpm prepare:python`

Expected: `.runtime/python/python.exe` exists and the logged byte count/hash match the manifest.

Run: `.runtime\python\python.exe python-core\tests\test_self_check.py`

Expected: 2 tests pass.

Run: `node --test tests/product/python-runtime-contract.test.mjs && pnpm test`

Expected: all tests pass.

- [ ] **Step 6: Commit**

```powershell
git add references/runtime/python-3.12.10-embed-amd64.json references/runtime/python-3.12.10-embed-amd64.files.json tools/windows/prepare-python-runtime.ps1 python-core tests/product/python-runtime-contract.test.mjs .gitignore
git commit -m "feat(T01.1): pin the embedded Python self-check"
```

Do not add `.runtime/` or the downloaded ZIP.

---

### Task 4: Disposable AppContainer acceptance harness

**Files:**
- Create: `tools/windows/AppContainerHarness.cs`
- Create: `tools/windows/verify-python-appcontainer.ps1`
- Create: `python-core/tests/appcontainer_deny_probe.py`
- Create: `artifacts/T01.1/appcontainer-smoke.json`
- Test: `tests/product/appcontainer-contract.test.mjs`

**Interfaces:**
- Consumes: fixed Python path and core CLI from Task 3.
- Produces: `[T011.AppContainerHarness]::Run(SmokeRequest): SmokeResult`; fields `ProfileName`, `SelfCheckExitCode`, `SelfCheckJson`, `DenyProbeExitCode`, `DenyProbeDenied`, `CapabilitiesGranted`, `ProfileDeleted`, `AclRestored`.
- `SmokeRequest` contains only repository-derived absolute paths and a generated profile name; it accepts no shell command.

- [ ] **Step 1: Write failing source and live contracts**

```js
test('AppContainer harness is fail closed', async () => {
  const source = await readFile('tools/windows/AppContainerHarness.cs', 'utf8');
  for (const token of ['CreateAppContainerProfile', 'SECURITY_CAPABILITIES', 'CapabilityCount = 0', 'DeleteAppContainerProfile', 'finally']) {
    assert.ok(source.includes(token));
  }
  assert.doesNotMatch(source, /cmd\.exe|UseShellExecute\s*=\s*true|Process\.Start/);
});
```

The live PowerShell test must assert self-check exit 0 and exact JSON, deny-probe nonzero with access denied, zero capabilities, deleted profile, restored ACL and no remaining temporary directory.

- [ ] **Step 2: Run the contract and confirm the red state**

Run: `node --test tests/product/appcontainer-contract.test.mjs`

Expected: FAIL because the harness is absent.

- [ ] **Step 3: Implement the fixed denial probe**

```py
from pathlib import Path
import sys

try:
    Path(sys.argv[1]).read_bytes()
except PermissionError:
    raise SystemExit(13)
raise SystemExit(0)
```

The script is invoked only by the harness with its freshly generated outside sentinel. It is not copied into product resources.

- [ ] **Step 4: Implement the Windows interop boundary**

`AppContainerHarness.cs` defines these exact internal operations:

```csharp
private static SecurityIdentifier CreateUniqueProfile(string profileName);
private static void DeleteProfile(string profileName);
private static AclLease GrantReadExecute(string path, SecurityIdentifier packageSid);
private static AclLease GrantModify(string path, SecurityIdentifier packageSid);
private static ProcessResult LaunchAppContainer(string executable, string[] arguments, string workingDirectory, SecurityIdentifier packageSid);
private static bool ProfileStillExists(string profileName);
public static SmokeResult Run(SmokeRequest request);
```

Use `CreateAppContainerProfile`, `GetAppContainerFolderPath`, `DeleteAppContainerProfile`, `InitializeProcThreadAttributeList`, `UpdateProcThreadAttribute(PROC_THREAD_ATTRIBUTE_SECURITY_CAPABILITIES)`, and `CreateProcessW` with `EXTENDED_STARTUPINFO_PRESENT`, a quoted fixed executable, separately quoted fixed arguments, `CapabilityCount = 0`, `Capabilities = IntPtr.Zero`, and an allowlisted environment containing only `SystemRoot`, the AppContainer profile `LOCALAPPDATA`, profile-local `TEMP`/`TMP`, and `PYTHONNOUSERSITE=1`. Use the profile directory as `lpCurrentDirectory`. Capture stdout/stderr with explicitly inherited anonymous-pipe handles; inherit no unrelated handles.

`Run` creates one profile, obtains its OS-managed storage directory, grants RX only to the fixed runtime/core/probe paths, launches self-check and denial probe with profile-local writable storage, then disposes every ACE lease and deletes the profile in `finally`. It returns failure if cleanup verification fails even when both child processes behaved correctly. It never calls `Process.Start`, a shell or PATH lookup.

- [ ] **Step 5: Add the PowerShell orchestration**

`verify-python-appcontainer.ps1` resolves all inputs beneath the repository, refuses missing/mismatched runtime identity, generates the profile name `T011-<GUID>`, creates one outside-sentinel directory under a fresh temp child, compiles only the checked-in C# source with `Add-Type`, invokes `Run`, validates every `SmokeResult` field, and removes the exact sentinel directory in `finally`. The harness obtains and deletes the OS-managed profile storage. After cleanup verification the script atomically writes the non-sensitive result to `artifacts/T01.1/appcontainer-smoke.json`. It must not install a compiler or run Python outside the harness.

- [ ] **Step 6: Run the focused and live proof once**

Run: `node --test tests/product/appcontainer-contract.test.mjs`

Expected: PASS.

Run: `pnpm verify:python`

Expected: exit 0 with one JSON result proving exact self-check, denied sentinel read, zero capabilities, profile deletion and ACL restoration.

Expected: the same run's cleanup audit reports that no matching profile, explicit package-SID ACE or task temp directory exists.

Run: `pnpm lint && pnpm typecheck && pnpm build && pnpm test`

Expected: all commands exit 0.

- [ ] **Step 7: Commit**

```powershell
git add tools/windows/AppContainerHarness.cs tools/windows/verify-python-appcontainer.ps1 python-core/tests/appcontainer_deny_probe.py tests/product/appcontainer-contract.test.mjs artifacts/T01.1/appcontainer-smoke.json
git commit -m "feat(T01.1): prove Python AppContainer startup"
```

---

### Task 5: Production visual acceptance and task completion record

**Files:**
- Modify: `desktop/electron.vite.config.ts`
- Create: `desktop/electron/acceptance.ts`
- Create: `tools/acceptance/capture-workbench.mjs`
- Create: `tests/product/acceptance-contract.test.mjs`
- Create: `artifacts/T01.1/workbench-1366x768.png`
- Create: `artifacts/T01.1/workbench-1920x1080.png`
- Create: `artifacts/T01.1/acceptance.json`
- Modify: `README.md`
- Modify: `docs/产品设计与分阶段任务书.md`

**Interfaces:**
- Consumes: production Renderer build and `createMainWindow()`.
- Produces: two PNGs with exact content dimensions; `acceptance.json` records overflow, disabled button, status text, focus visibility, process exit and AppContainer results.

- [ ] **Step 1: Write the failing acceptance contract**

```js
test('T01.1 has real production acceptance evidence', async () => {
  const result = JSON.parse(await readFile('artifacts/T01.1/acceptance.json', 'utf8'));
  assert.deepEqual(result.sizes, ['1366x768', '1920x1080']);
  assert.equal(result.horizontalOverflow, false);
  assert.equal(result.fileButtonDisabled, true);
  assert.equal(result.productionDevBadgeVisible, false);
  assert.equal(result.appContainer.status, 'passed');
  assert.equal(result.leftoverProcessCount, 0);
});
```

Read each PNG IHDR and assert its width/height match its filename. Assert the task book marks T01.1 complete only when this JSON says every gate passed.

- [ ] **Step 2: Run the contract and confirm the red state**

Run: `node --test tests/product/acceptance-contract.test.mjs`

Expected: FAIL because production evidence is absent and T01.1 remains pending.

- [ ] **Step 3: Add the separate acceptance entry**

Add `acceptance` as a second named Main input in `electron.vite.config.ts`; keep package `main` pointing to `index.js`. `acceptance.ts` accepts only `1366x768` or `1920x1080`, creates the real production window with `show: false` and `useContentSize: true`, waits for `did-finish-load` plus two animation frames, and evaluates this fixed Renderer probe:

```js
({
  horizontalOverflow: document.documentElement.scrollWidth > window.innerWidth,
  fileButtonDisabled: document.querySelector('button')?.disabled === true,
  devBadgeVisible: document.body.innerText.includes('开发模式'),
  runtimeStatusVisible: document.body.innerText.includes('核心运行时：尚未连接'),
  landmarksPresent: Boolean(document.querySelector('header') && document.querySelector('aside') && document.querySelector('main')),
})
```

It calls `webContents.capturePage()`, writes PNG/JSON only beneath resolved `artifacts/T01.1`, closes the window and exits nonzero if overflow, semantics or output-path validation fails. `capture-workbench.mjs` merges both size results and the existing `appcontainer-smoke.json` into fields named `sizes`, `horizontalOverflow`, `fileButtonDisabled`, `productionDevBadgeVisible`, `runtimeStatusVisible`, `landmarksPresent` and `appContainer`. This entry is an acceptance tool, not the package main and not a Renderer capability.

- [ ] **Step 4: Capture both production sizes and inspect the visible app**

Run: `pnpm build && pnpm acceptance:ui`

Expected: two exact-size PNGs and a passing partial acceptance JSON.

Run: `pnpm start`, inspect the visible Electron window against the approved A mockup, tab through focusable elements, confirm “选择文件” cannot activate, then close it normally.

Expected: recognizable navy/warm-gray/dark-red dossier workbench, no clipping, no development badge and no residual Electron process.

- [ ] **Step 5: Run the final fixed verification sequence**

Run each command once, in this order:

```powershell
pnpm test
pnpm lint
pnpm typecheck
pnpm build
$env:T011_SMOKE='1'; pnpm dev; Remove-Item Env:T011_SMOKE
$env:T011_SMOKE='1'; pnpm start; Remove-Item Env:T011_SMOKE
pnpm verify:python
node tools/verify-upstream-lock.mjs
node tools/verify-license-baseline.mjs
node tools/verify-security-baseline.mjs
node tools/verify-test-baseline.mjs
node tools/verify-architecture-decisions.mjs
pnpm acceptance:ui
```

Expected: all commands exit 0; root tests include all existing Demo regressions; both screenshots pass; no task-owned Electron process, AppContainer profile, explicit ACE or temp directory remains.

- [ ] **Step 6: Record completion only after every gate passes**

Write final command outcomes, timestamp, exact dependency/runtime versions and cleanup results to `artifacts/T01.1/acceptance.json`. Update README with product commands and the task book current milestone from pending T01.1 to the next numbered item. Do not claim packaging, business IPC, file import or full offline-journey completion.

- [ ] **Step 7: Commit**

```powershell
git add desktop/electron.vite.config.ts desktop/electron/acceptance.ts tools/acceptance tests/product/acceptance-contract.test.mjs artifacts/T01.1 README.md docs/产品设计与分阶段任务书.md
git commit -m "test(T01.1): record production skeleton acceptance"
```

Finally run `git status --short` and require no output. Do not push.
