import { app } from "electron";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve, join, relative, isAbsolute } from "node:path";
import { c as createMainWindow } from "./chunks/window-ktWJl__-.js";
import "node:url";
import "zod";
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
const approvedSizes = /* @__PURE__ */ new Map([
  ["1366x768", { width: 1366, height: 768 }],
  ["1920x1080", { width: 1920, height: 1080 }]
]);
const artifactRoot = resolve(__dirname, "../../artifacts/T01.1");
const windowAssets = {
  preloadPath: join(__dirname, "../preload/index.js"),
  rendererPath: join(__dirname, "../renderer/index.html")
};
function parseSize() {
  const argument = process.argv.find((value) => value.startsWith("--t011-size="));
  const label = argument?.slice("--t011-size=".length) ?? "";
  const size = approvedSizes.get(label);
  if (!size) throw new Error("Acceptance size must be 1366x768 or 1920x1080.");
  return { label, ...size };
}
function resolveArtifact(filename) {
  const target = resolve(artifactRoot, filename);
  const pathFromRoot = relative(artifactRoot, target);
  if (!pathFromRoot || pathFromRoot.startsWith("..") || isAbsolute(pathFromRoot)) {
    throw new Error("Acceptance output escaped artifacts/T01.1.");
  }
  return target;
}
async function waitForRenderer(window) {
  await new Promise((resolveLoad, rejectLoad) => {
    window.webContents.once("did-finish-load", resolveLoad);
    window.webContents.once("did-fail-load", (_event, code, description) => {
      rejectLoad(new Error(`Production renderer failed to load (${code}): ${description}`));
    });
  });
  await window.webContents.executeJavaScript(
    "new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))",
    true
  );
}
async function runAcceptance() {
  const size = parseSize();
  await mkdir(artifactRoot, { recursive: true });
  const window = createMainWindow({
    ...windowAssets,
    show: false,
    width: size.width,
    height: size.height,
    useContentSize: true
  });
  try {
    await waitForRenderer(window);
    window.webContents.focus();
    window.webContents.sendInputEvent({ type: "keyDown", keyCode: "Tab" });
    window.webContents.sendInputEvent({ type: "keyUp", keyCode: "Tab" });
    await window.webContents.executeJavaScript(
      "new Promise((resolve) => requestAnimationFrame(() => resolve(true)))",
      true
    );
    const probe = await window.webContents.executeJavaScript(`(() => {
      const fileButton = document.querySelector('[data-action="select-files"]');
      const skipLink = document.querySelector('.skip-link');
      return {
        horizontalOverflow: document.documentElement.scrollWidth > window.innerWidth,
        fileButtonDisabled: fileButton?.disabled === true,
        devBadgeVisible: document.body.innerText.includes('开发模式'),
        runtimeStatusVisible: document.body.innerText.includes('核心运行时：尚未连接'),
        landmarksPresent: Boolean(document.querySelector('header') && document.querySelector('aside') && document.querySelector('main')),
        focusVisible: skipLink instanceof HTMLElement && document.activeElement === skipLink && skipLink.matches(':focus-visible'),
      };
    })()`);
    if (probe.horizontalOverflow || !probe.fileButtonDisabled || probe.devBadgeVisible || !probe.runtimeStatusVisible || !probe.landmarksPresent || !probe.focusVisible) {
      throw new Error(`Production renderer probe failed: ${JSON.stringify(probe)}`);
    }
    const captureState = await window.webContents.executeJavaScript(`(() => {
      const activeElement = document.activeElement;
      if (activeElement instanceof HTMLElement) activeElement.blur();
      return new Promise((resolve) => requestAnimationFrame(() => {
        const skipLink = document.querySelector('.skip-link');
        resolve({
          skipLinkHiddenAtCapture: skipLink instanceof HTMLElement &&
            !skipLink.matches(':focus-visible') &&
            skipLink.getBoundingClientRect().bottom <= 0,
        });
      }));
    })()`);
    if (!captureState.skipLinkHiddenAtCapture) {
      throw new Error(`Capture state failed: ${JSON.stringify(captureState)}`);
    }
    const image = await window.webContents.capturePage();
    const capturedSize = image.getSize();
    if (capturedSize.width !== size.width || capturedSize.height !== size.height) {
      throw new Error(
        `Captured ${capturedSize.width}x${capturedSize.height}; expected ${size.label}.`
      );
    }
    const screenshotPath = resolveArtifact(`workbench-${size.label}.png`);
    const resultPath = resolveArtifact(`acceptance-${size.label}.json`);
    await writeFile(screenshotPath, image.toPNG());
    await writeFile(
      resultPath,
      `${JSON.stringify({ size: size.label, capturedSize, probe, captureState }, null, 2)}
`,
      "utf8"
    );
    console.log(JSON.stringify({ event: "t01.1-acceptance", size: size.label, probe }));
  } finally {
    window.close();
  }
}
app.whenReady().then(runAcceptance).then(() => app.exit(0)).catch((error) => {
  console.error(error instanceof Error ? error.stack : String(error));
  app.exit(1);
});
