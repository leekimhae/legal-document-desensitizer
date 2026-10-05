import { setTimeout as delay } from 'node:timers/promises';

export function controlScript({ kind, selector, label, value }) {
  if (!['click', 'navigate', 'input', 'change'].includes(kind)) throw new Error(`unsupported UI control ${kind}`);
  return `(() => {
    const selector=${JSON.stringify(selector)}, label=${JSON.stringify(label ?? null)};
    const node=label === null ? document.querySelector(selector) :
      Array.from(document.querySelectorAll(selector)).find(item => item.textContent?.trim() === label);
    if (!(node instanceof HTMLElement) || node.disabled) return false;
    const state=() => ({found:true,enabled:!node.disabled,tag:node.tagName,hash:location.hash,
      label:node.closest?.('label')?.textContent?.trim() ?? node.textContent?.trim() ?? ''});
    const before=state();
    ${kind === 'click' || kind === 'navigate' ? 'node.click();' : `
      const prototype=${kind === 'change' ? 'HTMLSelectElement' : 'HTMLInputElement'}.prototype;
      if (!(node instanceof ${kind === 'change' ? 'HTMLSelectElement' : 'HTMLInputElement'})) return false;
      Object.getOwnPropertyDescriptor(prototype,'value').set.call(node,${JSON.stringify(value)});
      ${kind === 'input' ? "node.dispatchEvent(new Event('input',{bubbles:true}));" : ''}
      node.dispatchEvent(new Event('change',{bubbles:true}));`}
    return {before,after:state()};
  })()`;
}

export async function waitForDeliveredUi(expression, { evaluate, stage, budgetMs = 300_000,
  now = Date.now, wait = delay }) {
  const deadline = now() + budgetMs;
  while (now() < deadline) {
    const value = await evaluate(expression);
    if (value) return value;
    const message = await evaluate(`Array.from(document.querySelectorAll(
      '[data-region-plan] [role="alert"], [data-release-panel] [role="alert"]'))
      .map(node => node.textContent?.trim()).filter(Boolean).join('\\n')`);
    if (message) {
      const error = new Error(`UI rejected ${stage}: ${message}`);
      error.uiMessage = message;
      error.code = /[（(]([A-Z][A-Z0-9_]+)[）)]/u.exec(message)?.[1] ?? null;
      throw error;
    }
    await wait(100);
  }
  throw new Error(`UI timeout ${stage}: ${expression}`);
}
