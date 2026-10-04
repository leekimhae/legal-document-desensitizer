import { setTimeout as delay } from 'node:timers/promises';

const regionAlert = `document.querySelector('[data-region-plan] [role="alert"]')?.textContent?.trim() ?? ''`;

/** Observe UI refusal while retaining the driver's existing polling budget. */
export async function waitForUi(expression, { evaluate, stage, budgetMs = 300_000,
  now = Date.now, wait = delay }) {
  const deadline = now() + budgetMs;
  while (now() < deadline) {
    if (await evaluate(expression)) return;
    const message = await evaluate(regionAlert);
    if (message) {
      const error = new Error(`UI rejected ${stage}: ${message}`);
      const code = /[（(]([A-Z][A-Z0-9_]+)[）)]\s*$/u.exec(message)?.[1];
      if (code) error.code = code;
      error.uiMessage = message;
      throw error;
    }
    await wait(100);
  }
  throw new Error(`UI did not reach ${stage}: ${expression.slice(0, 100)}`);
}
