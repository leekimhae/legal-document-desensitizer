import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';

// Captured source for the T03.2–T04.4 acceptance receipts still tracked in Git.
export function shaFrozenSource(path, revision = 'd3eeb9c2c214f5bf69c67c9d84a5e1cdbf225516') {
  const text = execFileSync('git', ['show', revision + ':' + path], {encoding:'utf8', windowsHide:true});
  return createHash('sha256').update(text.replaceAll('\r\n','\n')).digest('hex');
}
