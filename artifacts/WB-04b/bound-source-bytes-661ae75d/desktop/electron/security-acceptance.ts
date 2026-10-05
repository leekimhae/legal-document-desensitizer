import { app, BrowserWindow, type BrowserWindow as BrowserWindowType } from 'electron';
import { createHash } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { createMainWindow } from './window';

const repoRoot = resolve(__dirname, '../..');
const artifactRoot = join(repoRoot, 'artifacts', 'T01.2');
const evidenceSources = [
  'desktop/electron/security.ts',
  'desktop/electron/window.ts',
  'desktop/electron/security-acceptance.ts',
  'desktop/electron/security-acceptance-preload.ts',
  'desktop/electron.vite.config.ts',
  'tools/acceptance/run-security-window.mjs',
  'tools/acceptance/security-index.js',
  'package.json',
] as const;
const windowAssets = {
  preloadPath: join(__dirname, '../preload/security-acceptance.js'),
  rendererPath: join(__dirname, '../renderer/index.html'),
};

function resolveArtifact(filename: string): string {
  const target = resolve(artifactRoot, filename);
  const pathFromRoot = relative(artifactRoot, target);
  if (!pathFromRoot || pathFromRoot.startsWith('..') || isAbsolute(pathFromRoot)) {
    throw new Error('Acceptance output escaped artifacts/T01.2.');
  }
  return target;
}

async function sha256(relativePath: string): Promise<string> {
  const content = await readFile(join(repoRoot, relativePath));
  const canonicalSource = content.toString('utf8').replace(/\r\n/g, '\n');
  return createHash('sha256').update(canonicalSource).digest('hex');
}

async function waitForRenderer(window: BrowserWindowType): Promise<void> {
  await new Promise<void>((resolveLoad, rejectLoad) => {
    window.webContents.once('did-finish-load', resolveLoad);
    window.webContents.once('did-fail-load', (_event, code, description) => {
      rejectLoad(new Error(`Production renderer failed to load (${code}): ${description}`));
    });
  });
}

async function waitForFrameNavigationAttempt(
  window: BrowserWindowType,
  expectedMainFrame: boolean,
  triggerScript: string,
): Promise<string> {
  return await new Promise<string>((resolveAttempt, rejectAttempt) => {
    const onAttempt = (details: Electron.Event<Electron.WebContentsWillFrameNavigateEventParams>) => {
      if (details.isMainFrame !== expectedMainFrame) return;
      cleanup();
      resolveAttempt(details.url);
    };
    const cleanup = () => {
      clearTimeout(timeout);
      window.webContents.removeListener('will-frame-navigate', onAttempt);
    };
    const timeout = setTimeout(() => {
      cleanup();
      rejectAttempt(
        new Error(
          `Renderer did not emit a ${expectedMainFrame ? 'main' : 'child'}-frame navigation attempt.`,
        ),
      );
    }, 5_000);
    window.webContents.on('will-frame-navigate', onAttempt);
    void window.webContents.executeJavaScript(triggerScript, true).catch((error: unknown) => {
      cleanup();
      rejectAttempt(error);
    });
  });
}

async function waitForMainFrameToSettle(window: BrowserWindowType): Promise<void> {
  await new Promise<void>((resolveTurn) => setImmediate(resolveTurn));
  const deadline = Date.now() + 5_000;
  while (window.webContents.isLoadingMainFrame()) {
    if (Date.now() >= deadline) {
      throw new Error('Renderer navigation did not settle.');
    }
    await new Promise((resolveTurn) => setTimeout(resolveTurn, 10));
  }
}

async function waitForAllFramesToSettle(window: BrowserWindowType): Promise<void> {
  await new Promise<void>((resolveTurn) => setImmediate(resolveTurn));
  const deadline = Date.now() + 5_000;
  while (window.webContents.isLoading()) {
    if (Date.now() >= deadline) {
      throw new Error('Renderer frames did not settle.');
    }
    await new Promise((resolveTurn) => setTimeout(resolveTurn, 10));
  }
}

async function runAcceptance(): Promise<void> {
  await mkdir(artifactRoot, { recursive: true });
  const window = createMainWindow({
    ...windowAssets,
    show: false,
    width: 1366,
    height: 768,
    useContentSize: true,
  });

  try {
    await waitForRenderer(window);
    const originalUrl = window.webContents.getURL();
    const rendererSecurity = await window.webContents.executeJavaScript(`(() => ({
      ...globalThis.__T012_SECURITY_ACCEPTANCE__,
      processType: typeof process,
      requireType: typeof require,
    }))()`);

    await window.webContents.executeJavaScript(
      'new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))',
      true,
    );
    // The security probe preload intentionally has no business bridge. Capture a
    // second window with the production preload, using the same window policy.
    const image = await (async () => {
      const capture = createMainWindow({ ...windowAssets, preloadPath: join(__dirname, '../preload/index.js'),
        show: false, width: 1366, height: 768, useContentSize: true });
      try {
        await waitForRenderer(capture);
        const deadline = Date.now() + 5000;
        while (await capture.webContents.executeJavaScript(`!document.querySelector('[data-workspace-state]') || document.querySelector('[data-workspace-state]').dataset.workspaceState === 'busy'`)) {
          if (Date.now() > deadline) throw new Error('Production workbench did not settle.');
          await new Promise((done) => setTimeout(done, 20));
        }
        const visible = await capture.webContents.executeJavaScript(`!!document.querySelector('[data-action="select-files"]') && !document.querySelector('.fatal-error') && !document.querySelector('[data-workspace-error]')`);
        if (!visible) throw new Error('Security screenshot requires the actual workbench.');
        return await capture.webContents.capturePage();
      } finally { capture.destroy(); }
    })();
    const workbenchVisible = true;
    const capturedSize = image.getSize();
    if (capturedSize.width !== 1366 || capturedSize.height !== 768) {
      throw new Error(
        `Security screenshot was ${capturedSize.width}x${capturedSize.height}; expected 1366x768.`,
      );
    }
    const screenshotPng = image.toPNG();
    const screenshotPath = resolveArtifact('workbench-1366x768.png');
    await writeFile(screenshotPath, screenshotPng);

    const windowsBefore = BrowserWindow.getAllWindows().length;
    const windowOpenReturnedNull = await window.webContents.executeJavaScript(
      "window.open('about:blank', '_blank') === null",
      true,
    );
    const windowsAfter = BrowserWindow.getAllWindows().length;

    const navigationTarget = new URL(originalUrl);
    navigationTarget.searchParams.set('security-acceptance-navigation', 'blocked');
    const attemptedUrl = await waitForFrameNavigationAttempt(
      window,
      true,
      `location.assign(${JSON.stringify(navigationTarget.href)}); true`,
    );
    await waitForMainFrameToSettle(window);
    const attemptedNavigation = new URL(attemptedUrl);
    const finalUrlUnchanged = window.webContents.getURL() === originalUrl;
    const navigation = {
      attemptedProtocol: attemptedNavigation.protocol,
      attemptedQuery: attemptedNavigation.search,
      finalUrlUnchanged,
      blocked: finalUrlUnchanged,
    };

    const frameId = 't012-security-frame-probe';
    const frameTarget = new URL(originalUrl);
    frameTarget.searchParams.set('security-acceptance-frame-navigation', 'blocked');
    const attemptedFrameUrl = await waitForFrameNavigationAttempt(
      window,
      false,
      `(() => {
        const frame = document.createElement('iframe');
        frame.id = ${JSON.stringify(frameId)};
        frame.src = ${JSON.stringify(frameTarget.href)};
        document.body.append(frame);
        return true;
      })()`,
    );
    await waitForAllFramesToSettle(window);
    const finalFrameUrl = await window.webContents.executeJavaScript(
      `document.getElementById(${JSON.stringify(frameId)})?.contentWindow?.location.href ?? 'missing'`,
    );
    const attemptedFrameNavigation = new URL(attemptedFrameUrl);
    const frameNavigation = {
      attemptedProtocol: attemptedFrameNavigation.protocol,
      attemptedQuery: attemptedFrameNavigation.search,
      finalUrl: finalFrameUrl,
      blocked: finalFrameUrl === 'about:blank',
    };
    await window.webContents.executeJavaScript(
      `document.getElementById(${JSON.stringify(frameId)})?.remove()`,
    );

    const permissions = await window.webContents.executeJavaScript(`(async () => {
      const apiAvailable = typeof navigator.mediaDevices?.getDisplayMedia === 'function';
      const displayCapture = apiAvailable
        ? await navigator.mediaDevices.getDisplayMedia({ video: true }).then((stream) => {
            const trackCount = stream.getTracks().length;
            for (const track of stream.getTracks()) track.stop();
            return { apiAvailable, granted: true, trackCount, errorName: '' };
          }).catch((error) => ({
            apiAvailable,
            granted: false,
            trackCount: 0,
            errorName: error instanceof DOMException ? error.name : 'UnknownError',
          }))
        : { apiAvailable, granted: false, trackCount: 0, errorName: 'Unavailable' };
      return {
        notifications: await Notification.requestPermission(),
        geolocation: (await navigator.permissions.query({ name: 'geolocation' })).state,
        displayCapture,
      };
    })()`, true);

    const sourceSha256 = Object.fromEntries(
      await Promise.all(
        evidenceSources.map(async (relativePath) => [relativePath, await sha256(relativePath)]),
      ),
    );
    const evidence = {
      schemaVersion: 1,
      task: 'T01.2',
      capturedAt: new Date().toISOString(),
      runtime: {
        electron: process.versions.electron,
        chrome: process.versions.chrome,
        node: process.versions.node,
        platform: process.platform,
        arch: process.arch,
      },
      sourceSha256,
      rendererSecurity,
      workbenchVisible,
      windowOpen: {
        returnedNull: windowOpenReturnedNull,
        windowsBefore,
        windowsAfter,
        blocked: windowOpenReturnedNull && windowsAfter === windowsBefore,
      },
      navigation,
      frameNavigation,
      permissions,
      screenshot: {
        file: 'workbench-1366x768.png',
        width: capturedSize.width,
        height: capturedSize.height,
        bytes: screenshotPng.length,
      },
    };

    if (
      rendererSecurity.contextIsolated !== true ||
      rendererSecurity.sandboxed !== true ||
      rendererSecurity.processType !== 'undefined' ||
      rendererSecurity.requireType !== 'undefined' ||
      !evidence.windowOpen.blocked ||
      !navigation.blocked ||
      !frameNavigation.blocked ||
      permissions.notifications !== 'denied' ||
      permissions.geolocation !== 'denied' ||
      permissions.displayCapture.apiAvailable !== true ||
      permissions.displayCapture.granted !== false ||
      permissions.displayCapture.trackCount !== 0 ||
      permissions.displayCapture.errorName !== 'NotAllowedError'
    ) {
      throw new Error(`Security acceptance failed: ${JSON.stringify(evidence)}`);
    }

    const acceptance = { ...evidence, status: 'passed' };
    const evidencePath = resolveArtifact('security-acceptance.json');
    const temporaryPath = `${evidencePath}.tmp`;
    await writeFile(
      temporaryPath,
      `${JSON.stringify(acceptance, null, 2)}\n`,
      'utf8',
    );
    await rename(temporaryPath, evidencePath);
    console.log(JSON.stringify(acceptance));
  } finally {
    window.close();
  }
}

app
  .whenReady()
  .then(runAcceptance)
  .then(() => app.exit(0))
  .catch((error: unknown) => {
    console.error(error instanceof Error ? error.stack : String(error));
    app.exit(1);
  });
