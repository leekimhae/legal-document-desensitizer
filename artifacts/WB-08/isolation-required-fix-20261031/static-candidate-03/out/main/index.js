import { app } from "electron";
import { join } from "node:path";
import { W as WorkspaceStore, z as installationRoot, n as nativeCaseChannel, a as nativeSecretPrompt, A as nativeReleaseChannel, c as createMainWindow } from "./chunks/window-ktWJl__-.js";
import "node:url";
import "zod";
import "node:fs/promises";
import "node:crypto";
import "node:child_process";
import "node:timers/promises";
import "node:util";
import "node:events";
import "node:perf_hooks";
import __cjs_mod__ from "node:module";
const __filename = import.meta.filename;
const __dirname = import.meta.dirname;
const require2 = __cjs_mod__.createRequire(import.meta.url);
const windowAssets = {
  preloadPath: join(__dirname, "../preload/index.js"),
  rendererPath: join(__dirname, "../renderer/index.html")
};
app.whenReady().then(() => {
  const store = new WorkspaceStore(join(process.env.LOCALAPPDATA ?? ".", "CaseRedactor", "workspaces"), app.getVersion());
  const roots = {
    installRoot: installationRoot(),
    recoveryRoot: join(app.getPath("userData"), "engine", "recovery")
  };
  const caseChannel = nativeCaseChannel(store, {
    ...roots,
    scanTimeoutMs: 6e4,
    collectSecret: nativeSecretPrompt
  });
  const releaseChannel = nativeReleaseChannel(store, caseChannel, roots);
  const mainWindow = createMainWindow({
    ...windowAssets,
    workspaceStore: store,
    caseChannel,
    releaseChannel,
    collectSecret: nativeSecretPrompt
  });
  if (process.env.T011_SMOKE === "1") {
    mainWindow.webContents.once("did-finish-load", () => {
      const mode = process.env.ELECTRON_RENDERER_URL ? "development" : "production";
      console.log(JSON.stringify({ event: "t01.1-ready", mode }));
      mainWindow.close();
      app.quit();
    });
    return;
  }
  app.on("activate", () => {
    if (process.platform === "darwin") createMainWindow(windowAssets);
  });
});
app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
