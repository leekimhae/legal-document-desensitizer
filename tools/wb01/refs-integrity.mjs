#!/usr/bin/env node
// WB-01 收口判据：分支引用完整性——四栏检查。
// 只读：不创建、不覆盖、不删除任何引用文件；不写 reflog。
//
// 为什么是四栏而不是"读一次 HEAD"：本项目出现过提交后 `refs/heads/codex/**`
// 消失的事件（见 docs/verification/WB-01-验收.md §11）。只看 HEAD 只能证明
// 当前分支那一个引用，证明不了其它分支与 worktree 的引用。四栏同时成立才算完整。
//
// 用法：node tools/wb01/refs-integrity.mjs [--json]
// 退出码：0 = 四栏全成立；1 = 引用不完整（逐条打印原因）

import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';

const asJson = process.argv.includes('--json');
const git = (...args) => execFileSync('git', args, { encoding: 'utf8', errors: 'replace' }).trim();

function walk(dir, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = `${dir}/${entry.name}`;
    if (entry.isDirectory()) walk(path, out);
    else out.push(path);
  }
  return out;
}

function reflogTip(ref) {
  const file = `.git/logs/${ref}`;
  if (!existsSync(file)) return null;
  const lines = readFileSync(file, 'utf8').trim().split('\n').filter(Boolean);
  if (lines.length === 0) return null;
  const fields = lines[lines.length - 1].split(/\s+/);
  return fields[1] ?? null; // <old> <new> <name> <email> <ts> <tz>\t<message>
}

// 栏 1：git 自己认得的本地分支
const heads = git('show-ref', '--heads').split('\n').filter(Boolean)
  .map(line => line.split(' ')[1]).sort();

// 栏 2：reflog 层（删除引用若走 git 命令，这里会留下删除记录；见下方 reflogDeletions）
const logsDir = '.git/logs/refs/heads';
const logRefs = existsSync(logsDir)
  ? walk(logsDir).map(p => `refs/heads/${p.slice(logsDir.length + 1)}`).sort()
  : [];
const reflogDeletions = logRefs.flatMap(ref => {
  const lines = readFileSync(`.git/${'logs'}/${ref}`, 'utf8').split('\n').filter(Boolean);
  return lines.filter(line => line.split(/\s+/)[1] === '0'.repeat(40)).map(() => ref);
});

// 栏 3：worktree 的 HEAD 指向的分支必须能解析
const worktrees = git('worktree', 'list', '--porcelain').split('\n\n').filter(Boolean).map(block => {
  const lines = block.split('\n');
  const branch = lines.find(l => l.startsWith('branch '));
  return {
    path: lines[0].replace(/^worktree /, ''),
    branch: branch ? branch.replace(/^branch /, '') : null,
  };
});
const worktreeProblems = worktrees
  .filter(w => w.branch && !heads.includes(w.branch))
  .map(w => `${w.path}: ${w.branch} 无法解析`);
const detached = worktrees.filter(w => !w.branch).map(w => `${w.path}: detached`);

// 栏 4：每个 ref 文件必须是 41 字节（40 位哈希 + LF），且内容等于自己的 reflog 末端
const refProblems = [];
const refDetail = [];
for (const ref of heads) {
  const file = `.git/${ref}`;
  if (!existsSync(file)) { refProblems.push(`${ref}: 文件不存在`); continue; }
  const size = statSync(file).size;
  const content = readFileSync(file, 'utf8').trim();
  const tip = reflogTip(ref);
  if (size !== 41) refProblems.push(`${ref}: ${size} 字节 ≠ 41`);
  if (!/^[0-9a-f]{40}$/.test(content)) refProblems.push(`${ref}: 内容不是 40 位十六进制`);
  if (tip && content !== tip) {
    refProblems.push(`${ref}: 内容 ${content.slice(0, 12)} ≠ reflog 末端 ${tip.slice(0, 12)}`);
  }
  refDetail.push({ ref, bytes: size, oid: content.slice(0, 12), reflogTip: tip ? tip.slice(0, 12) : null });
}

const onlyInHeads = heads.filter(r => !logRefs.includes(r));
const onlyInLogs = logRefs.filter(r => !heads.includes(r));
const consistent = onlyInHeads.length === 0 && onlyInLogs.length === 0;

const report = {
  now: new Date().toISOString(),
  head: existsSync('.git/HEAD') ? readFileSync('.git/HEAD', 'utf8').trim() : null,
  columns: {
    '1-show-ref-heads': heads.length,
    '2-reflog-files': logRefs.length,
    '3-worktrees-resolvable': `${worktrees.length - worktreeProblems.length}/${worktrees.length}`,
    '4-refs-wellformed': `${heads.length - refProblems.length}/${heads.length}`,
  },
  consistent,
  onlyInHeads,
  onlyInLogs,
  reflogDeletions,
  worktreeProblems,
  detached,
  refProblems,
  refDetail,
};
report.verdict = consistent && worktreeProblems.length === 0 && refProblems.length === 0
  ? '引用完整'
  : '引用不完整';

if (asJson) {
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
} else {
  console.log(`时刻: ${report.now}`);
  console.log(`HEAD: ${report.head}`);
  console.log(`[1] show-ref 分支数       : ${heads.length}`);
  console.log(`[2] reflog 文件数         : ${logRefs.length}`);
  console.log(`[3] worktree HEAD 可解析  : ${report.columns['3-worktrees-resolvable']}`);
  console.log(`[4] ref 字节与内容合规    : ${report.columns['4-refs-wellformed']}`);
  console.log(`集合一致性（栏1 vs 栏2）  : ${consistent ? '一致' : `不一致（仅1有 ${onlyInHeads.join(',') || '-'}；仅2有 ${onlyInLogs.join(',') || '-'}）`}`);
  console.log(`reflog 中的引用删除记录   : ${reflogDeletions.length} 条${reflogDeletions.length ? `（${reflogDeletions.join(',')}）` : ''}`);
  if (detached.length) console.log(`detached worktree         : ${detached.join('；')}`);
  for (const line of refProblems) console.log(`  ! ${line}`);
  for (const line of worktreeProblems) console.log(`  ! ${line}`);
  console.log(`结论: ${report.verdict}`);
}

process.exit(report.verdict === '引用完整' ? 0 : 1);
