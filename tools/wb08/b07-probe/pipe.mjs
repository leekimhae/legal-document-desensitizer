import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { requireFact } from './evidence.mjs';

export function electronPipe(child) {
  const pending = new Map();
  const listeners = new Set();
  const [input, output] = child.stdio.slice(3);
  let serial = 0, stream = '', closed = false;
  const stop = () => {
    closed = true;
    for (const { reject, timer } of pending.values()) {
      clearTimeout(timer);
      reject(new Error('PIPE_CLOSED'));
    }
    pending.clear();
  };
  input.on('error', stop);
  output.on('error', stop);
  output.on('end', stop);
  child.once('exit', stop);
  output.setEncoding('utf8');
  output.on('data', bytes => {
    if (closed) return;
    stream += bytes;
    if (stream.length > 4_000_000) return stop();
    const messages = stream.split('\0');
    stream = messages.pop();
    for (const wire of messages) {
      let message;
      try { message = JSON.parse(wire); } catch { return stop(); }
      if (message.id === undefined) {
        for (const listener of listeners) listener(message);
        continue;
      }
      const request = pending.get(message.id);
      if (!request) continue;
      pending.delete(message.id);
      clearTimeout(request.timer);
      if (message.error) request.reject(new Error('CDP_ERROR'));
      else request.resolve(message.result);
    }
  });
  function send(method, params, sessionId, timeoutMs = 25_000) {
    return new Promise((resolve, reject) => {
      if (closed) return reject(new Error('PIPE_CLOSED'));
      const id = ++serial;
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error('CDP_TIMEOUT'));
      }, timeoutMs);
      pending.set(id, { resolve, reject, timer });
      input.write(JSON.stringify({ id, method, params, sessionId }) + '\0');
    });
  }
  const subscribe = listener => { listeners.add(listener); return () => listeners.delete(listener); };
  return { send, subscribe };
}

const fileEquals = (url, expected) => {
  try { return resolve(fileURLToPath(url)).toLowerCase() === resolve(expected).toLowerCase(); }
  catch { return false; }
};

export async function bindRenderer(pipe, packageRoot, rendererAsset, source) {
  const expectedPage = resolve(packageRoot, 'out/renderer/index.html');
  let target;
  for (let attempt = 0; !target && attempt < 150; attempt++) {
    const { targetInfos } = await pipe.send('Target.getTargets');
    const pages = targetInfos.filter(info => info.type === 'page' && fileEquals(info.url, expectedPage));
    requireFact(pages.length <= 1, 'RENDERER_AMBIGUOUS');
    target = pages[0];
    if (!target) await delay(100);
  }
  requireFact(target, 'RENDERER_UNBOUND');
  const { sessionId } = await pipe.send('Target.attachToTarget', { targetId: target.targetId, flatten: true });
  const send = (method, params, timeoutMs) => pipe.send(method, params, sessionId, timeoutMs);
  const scripts = new Set();
  const pinnedPath = resolve(packageRoot, rendererAsset);
  const stopWatching = pipe.subscribe(message => {
    if (message.sessionId === sessionId && message.method === 'Debugger.scriptParsed'
      && fileEquals(message.params.url, pinnedPath)) scripts.add(message.params.url);
  });
  try {
    await send('Debugger.enable');
    for (let attempt = 0; !scripts.size && attempt < 150; attempt++) await delay(100);
    requireFact(scripts.size === 1, 'ASSET_UNBOUND');
  } finally { stopWatching(); }

  const key = '__wb08B07_' + randomUUID().replaceAll('-', '');
  const lines = publicationProbeLines(source);
  const [url] = scripts;
  for (const [lineNumber, method, args] of [[lines.before, 'tapBefore', 'current'], [lines.after, 'tapAfter', 'current, answer']]) {
    const condition = '(globalThis.' + key + '?.' + method + '(' + args + '), false)';
    const { locations } = await send('Debugger.setBreakpointByUrl', { url, lineNumber, condition });
    requireFact(locations.length === 1 && locations[0].lineNumber === lineNumber, 'PUBLICATION_TAP_UNBOUND');
  }
  async function evaluate(expression, timeoutMs) {
    const reply = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, timeoutMs);
    requireFact(!reply.exceptionDetails && reply.result && Object.hasOwn(reply.result, 'value'), 'RENDERER_EVALUATION');
    return reply.result.value;
  }
  // The local, empty-profile smoke calls the delivered UI's own ask function.
  // A temporary pin at module initialization exposes only this read-only call.
  async function exposeSmokeRead() {
    const lineNumber = source.split(/\r?\n/).findIndex(line => line === 'const root = document.getElementById("root");');
    requireFact(lineNumber >= 0, 'PUBLICATION_TAP_SOURCE');
    const name = key + 'SmokeRead';
    const condition = '(globalThis.' + name + ' = (requestId, workspaceId) => '
      + 'ask({protocolVersion:1, requestId, workspaceId, action:"release.status"}, {parse: x => x}), false)';
    const { breakpointId, locations } = await send('Debugger.setBreakpointByUrl', { url, lineNumber, condition });
    requireFact(locations.length === 1 && locations[0].lineNumber === lineNumber, 'PUBLICATION_TAP_UNBOUND');
    try {
      await send('Page.reload');
      for (let attempt = 0; attempt < 150; attempt++) {
        if (await evaluate('typeof globalThis.' + name + ' === "function"')) return name;
        await delay(100);
      }
      throw new Error('PUBLICATION_TAP_UNBOUND');
    } finally { await send('Debugger.removeBreakpoint', { breakpointId }); }
  }
  return { key, evaluate, exposeSmokeRead };
}

export function publicationProbeLines(source) {
  const lines = source.split(/\r?\n/);
  const call = 'const answer = responseView.parse(await window.caseRelease.request(current));';
  const found = lines.flatMap((line, index) => line.trim() === call ? [index] : []);
  requireFact(found.length === 1 && lines[found[0] + 1]?.trim() === 'if (answer.requestId !== current.requestId)',
    'PUBLICATION_TAP_SOURCE');
  return { before: found[0], after: found[0] + 1 };
}
