import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {digest, snapshotTrees} from './local-tools/prepare.mjs';

const artifact = path.dirname(fileURLToPath(import.meta.url));
const wb08 = path.resolve('artifacts/WB-08');
const previous = path.join(wb08, 'p2-eleventh-20261119');
const unstagedMeasurement = path.join(wb08, 'p2-snapshot-measurement-20261119-01');
const baselineName = path.join(artifact, 'host-before.json');
const read = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const save = (file, value) => fs.writeFileSync(file, JSON.stringify(value, null, 2) + '\n', {flag:'wx'});
const scope = [...new Set([
  ...read(path.join(previous, 'host-before.json')).inventory.trees.map(row => row.root),
  previous,
  ...(fs.existsSync(unstagedMeasurement) ? [unstagedMeasurement] : []),
  path.join(wb08, 'p2-snapshot-measurement-20261119-02'),
  path.join(wb08, 'p2-snapshot-measurement-20261119-03'),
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
assert.ok(['before','verify','after','network-before','network-check'].includes(mode));
if (mode.startsWith('network-')) {
  const tree = snapshotTrees([path.join(artifact, 'network-prerequisite')]);
  const current = {sha256:digest(JSON.stringify(tree)),directories:tree.directories.length,files:tree.files.length};
  const receipt = path.join(artifact,'host-network-frozen.json');
  if(mode==='network-before') save(receipt,current);
  else assert.deepEqual(current,read(receipt),'P2_NETWORK_MIRROR_DRIFT');
  console.log(JSON.stringify(current));
  process.exit(0);
}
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
  if(mode==='after') save(path.join(artifact,'host-after.json'), {utc:new Date().toISOString(),matches,inventory,counts});
  console.log(JSON.stringify({status:matches ? 'HOST_OLD_PROTECTION_PASS' : 'HOST_OLD_PROTECTION_FAIL', ...counts}));
  if (!matches) process.exitCode = 1;
}
