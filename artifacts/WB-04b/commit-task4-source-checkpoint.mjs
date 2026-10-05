import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {lstat} from 'node:fs/promises';
const git=args=>execFileSync('git',['-c','core.autocrlf=false','-c','core.longpaths=true',...args],{encoding:'utf8',windowsHide:true});
assert.equal(git(['diff','--cached','--name-only']).trim(),'');
const selected=[
 'desktop/electron.vite.config.ts','desktop/electron/release/release-controller.ts',
 'desktop/electron/release/release-recovery-controller.ts','desktop/renderer/src/ReleasePanel.tsx',
 'desktop/electron/release-sign-recovery-acceptance.ts',
 'tests/product/packaged-release-ui-acceptance-contract.test.mjs',
 'tests/product/release-recovery-controller.test.mjs','tests/product/release-sensitive-budget.test.mjs',
 'tests/product/renderer-secret-surface.test.mjs','tools/regression/categories.mjs',
 'tools/acceptance/packaged-sensitive-agent-probe.py','tools/acceptance/packaged-sensitive-agent.ps1',
 'tools/acceptance/release-sensitive-budget.mjs','tools/acceptance/release-sensitive-controls.mjs',
 'tools/acceptance/release-sign-recovery-index.js','tools/acceptance/run-release-sign-recovery-window.mjs',
 'tools/acceptance/verify-release-sign-recovery-window.mjs',
 'tools/portable/journey/main.mjs','tools/portable/journey/release-ui-main.mjs',
 'tools/portable/run-packaged-release-ui.mjs','tools/portable/journey/packaged-sensitive-agent.mjs',
 'tools/portable/journey/verify-sensitive-bootstrap.mjs','tools/portable/packaged-sensitive-report.mjs',
 'docs/WB-04-发布签署恢复与Agent读取设计与验收矩阵.md','docs/操作日志.md',
 'artifacts/WB-04b/commit-task4-source-checkpoint.mjs','artifacts/WB-04b/audit-post-lock-active-bindings.mjs',
 'artifacts/WB-04b/post-lock-active-binding-audit.json',
 ...['task4-targeted','packaged-checker','node-types','web-types','schema','lint','build'].map(name=>`artifacts/WB-04b/post-lock-${name}.log`)
];
for(const file of selected)assert.equal((await lstat(file)).isFile(),true,file);
git(['add','--',...selected]);
const allowed=new Set(selected);
for(const file of git(['-c','core.quotepath=false','diff','--cached','--name-only']).trim().split(/\r?\n/))assert.ok(allowed.has(file),file);
git(['-c','core.whitespace=cr-at-eol','diff','--cached','--check','--',...selected.filter(file=>!file.startsWith('artifacts/'))]);
process.stdout.write(git(['commit','-m','WB-04b: checkpoint sensitive window and packaged candidate']));
console.log(git(['rev-parse','HEAD']).trim());
