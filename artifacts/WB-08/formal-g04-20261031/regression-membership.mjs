// Pure one-line test-registration transform. No filesystem or process effects.
export const TEST = 'tests/product/sidecar-prepare-drain.test.mjs';
export function registerPrepareDrain(text) {
  if (typeof text !== 'string' || text.includes(`'${TEST}'`)) throw Error('FRESH_REGISTRATION_REQUIRED');
  const anchor = "    'tests/product/sidecar-protocol.test.mjs',";
  if (text.split(anchor).length !== 2) throw Error('EXACT_SINGLE_UNIT_ANCHOR_REQUIRED');
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  return text.replace(anchor, `    '${TEST}',${eol}${anchor}`);
}
