import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {digest, snapshotTrees} from './local-tools/prepare.mjs';

const artifact = path.dirname(fileURLToPath(import.meta.url));
const wb08 = path.resolve('artifacts/WB-08');
const previous = path.join(wb08, 'p2-sixth-20261118');
const baselineName = path.join(artifact, 'host-before.json');
const read = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const save = (file, value) => fs.writeFileSync(file, JSON.stringify(value, null, 2) + '\n', {flag:'wx'});
const scope = [...new Set([
  ...read(path.join(previous, 'host-before.json')).inventory.trees.map(row => row.root),
  previous,
  path.join(wb08, 'p2-metadata-timing-20261118-01'),
  path.join(wb08, 'p2-metadata-warmup-local-20261118'),
  'tools/wb08/p2-metadata-timing',
].map(p => fs.realpathSync(p)))].sort();
const flat = fs.readdirSync(wb08)
  .filter(name => /^p2-(?:protection-paths|protection-list-fix|fifth|metadata-projection)-20261117-01-/u.test(name))
  .sort().map(name => path.join(wb08, name));

function snapshot() {
  const trees = scope.map(root => {
    const tree = snapshotTrees([root]);
    return {root, directories:tree.directories.length, files:tree.files.length, sha256:digest(JSON.stringify(tree))};
  });
  const evidence = flat.map(file => {
    const st = fs.lstatSync(file);
    assert.ok(st.isFile() && !st.isSymbolicLink(), file);
    return {file, id:String(st.ino), bytes:st.size, mtimeMs:st.mtimeMs, mode:st.mode, sha256:digest(fs.readFileSync(file))};
  });
  return {trees, evidence};
}

const mode = process.argv[2];
assert.ok(mode === 'before' || mode === 'after');
const inventory = snapshot();
const counts = {
  roots:inventory.trees.length,
  directories:inventory.trees.reduce((n, root) => n + root.directories, 0),
  files:inventory.trees.reduce((n, root) => n + root.files, 0),
  flatEvidence:inventory.evidence.length,
};
if (mode === 'before') {
  save(baselineName, {utc:new Date().toISOString(), inventory, counts});
  console.log(JSON.stringify({status:'HOST_OLD_PROTECTION_BASELINE', ...counts}));
} else {
  const baseline = read(baselineName);
  const matches = JSON.stringify(inventory) === JSON.stringify(baseline.inventory);
  save(path.join(artifact, 'host-after.json'), {utc:new Date().toISOString(), matches, inventory, counts});
  console.log(JSON.stringify({status:matches ? 'HOST_OLD_PROTECTION_PASS' : 'HOST_OLD_PROTECTION_FAIL', ...counts}));
  if (!matches) process.exitCode = 1;
}
