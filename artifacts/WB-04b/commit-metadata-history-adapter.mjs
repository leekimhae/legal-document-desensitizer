import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFile, lstat } from 'node:fs/promises';
import { resolve, relative, isAbsolute } from 'node:path';
const repo = resolve('.');
const git = (args, options = {}) => execFileSync('git', ['-c', 'core.autocrlf=false', '-c', 'core.longpaths=true', ...args], {cwd:repo,encoding:'utf8',windowsHide:true,...options});
const descriptorPath='artifacts/WB-04b/historical/metadata-before-case-lock-fix/fixture.json';
const descriptor=JSON.parse(await readFile(descriptorPath));
assert.equal(descriptor.historicalUnitFixtureOnly,true); assert.equal(descriptor.formalPass,false);
const selected=new Set([descriptorPath,descriptor.windowPath,descriptor.packagedPath,
 'tests/product/helpers/metadata-history-fixture.mjs','tests/product/release-sign-recovery-metadata-history.test.mjs',
 'tests/product/release-sign-recovery-acceptance-contract.test.mjs','docs/操作日志.md',
 'artifacts/WB-04b/prepare-metadata-history-fixture.mjs','artifacts/WB-04b/commit-metadata-history-adapter.mjs',
 'artifacts/WB-04b/metadata-history-contracts.log','artifacts/WB-04b/metadata-history-prepare.log',
 'artifacts/WB-04b/metadata-history-prepare-2.log','artifacts/WB-04b/metadata-history-lint-direct.log',
 'artifacts/WB-04b/post-lock-candidate-membership.log']);
for(const record of Object.values(descriptor.files))if(!record.archive)selected.add(record.path.replaceAll('\\','/'));
for(const file of selected){const rel=relative(repo,resolve(file));assert.ok(!isAbsolute(rel)&&!rel.startsWith('..'));assert.ok(!file.startsWith('releases/'));assert.equal((await lstat(file)).isFile(),true);}
const category='tools/regression/categories.mjs';
// Permit resuming only this script's explicit staging after a stopped assertion.
const allowed=new Set([...selected,category]);
const prior=git(['-c','core.quotepath=false','diff','--cached','--name-only']).trim();
if(prior)for(const file of prior.split(/\r?\n/))assert.ok(allowed.has(file),`Unexpected prior staged path: ${file}`);
const head=git(['show',`HEAD:${category}`]);
const anchor="    'tests/product/release-status-lock-regression.test.mjs',";
assert.equal(head.split(anchor).length,2);
const content=head.replace(anchor,anchor+"\n    'tests/product/release-sign-recovery-metadata-history.test.mjs',");
const blob=git(['hash-object','-w',`--path=${category}`,'--stdin'],{input:content}).trim();
git(['update-index','--add','--cacheinfo',`100644,${blob},${category}`]);
// A bounded explicit path list; the preserved 2.3 GB ZIP is never staged.
for(const file of selected)git(['add','--',file]);
for(const file of git(['-c','core.quotepath=false','diff','--cached','--name-only']).trim().split(/\r?\n/))assert.ok(allowed.has(file),file);
git(['-c','core.whitespace=cr-at-eol','diff','--cached','--check','--','tests/product/helpers/metadata-history-fixture.mjs','tests/product/release-sign-recovery-metadata-history.test.mjs','tests/product/release-sign-recovery-acceptance-contract.test.mjs',category,'docs/操作日志.md']);
process.stdout.write(git(['commit','-m','WB-04b: isolate historical metadata counterexamples from current gates']));
console.log(git(['rev-parse','HEAD']).trim());
