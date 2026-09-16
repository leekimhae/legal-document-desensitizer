"""Offline mutation runner for T08.3.  Not evidence - the tool that produces it.

The acceptance rig *records* mutations rather than applying them: a rig that
mutated the sources while grading them would be grading a tree it had just
changed, and "the source is as it was" is exactly what its digests are for.  This
script is what produces the observations that go into that record.  It is a
diagnostic that a reader can re-run to check the record rather than a claim the
record makes about itself.

For each mutation it: backs the file up byte-for-byte, applies the edit, runs the
rig, reads which checks failed, restores the file, verifies the digest is back to
what it was, and prints the observed failure set.  The control is expected to
produce an empty set.

It refuses to run unless the working tree is clean for the files it is about to
touch.  That guard is not politeness: the restore is a byte-for-byte write from a
backup taken at the start, so a mutation applied on top of somebody's uncommitted
work would restore that work away.  The refusal is checked first, separately from
the mutation, so the failure is "this cannot be run now" rather than a mangled
source.

Usage:  python tools/sensitive/run-audit-mutations.py
"""
import hashlib
import json
import re
import subprocess
import sys
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
AUDIT = REPO / 'python-core/desensitizer_core/sensitive/audit.py'
VAULT = REPO / 'python-core/desensitizer_core/sensitive/vault.py'
CONTRACT = REPO / 'desktop/shared/sensitive-contract.ts'
ARTIFACT = REPO / 'artifacts/T08.3/audit-log-acceptance.json'
NODE = 'node'


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def run_rig():
    """Run the acceptance rig and return the ids of the checks that failed."""
    result = subprocess.run(
        [NODE, '--experimental-strip-types', 'tools/sensitive/run-audit-acceptance.mjs'],
        cwd=REPO, capture_output=True, text=True, encoding='utf-8', timeout=900,
        shell=(sys.platform == 'win32'))
    if result.returncode not in (0, 1):
        return None, (result.stderr or '').strip()[-600:]
    failed = re.findall(r'^  FAILED (\S+):', result.stdout, re.MULTILINE)
    return failed, None


# (id, file, description, list of (old, new) replacements)
#
# A note on what makes a *usable* mutation here.  `sensitive/__init__.py` asserts
# two invariants at import time (the field table matches what `entry()` produces,
# and every field kind is represented).  A mutation that breaks either one makes
# the package unimportable, every suite dies at the import, and the failure set
# becomes a crash cascade - it names forty checks without measuring one of them.
# That is a real property of the engine (it refuses to be silently inconsistent)
# but a worthless mutation, so every row below is chosen to leave the module
# importable while changing what it *does*.
MUTATIONS = [
    # M1: the screen stops looking at actor.  Expressed as "the actor field is
    # passed through unscanned" rather than "actor is not in the field list",
    # because the latter makes the module unimportable.
    ('M1', AUDIT, 'actor 不再过筛（原样落盘）',
     [("    for name in _scrubbable(raw):\n"
       "        result = scrub(raw[name], redactor) if raw[name] is not None else Redaction(None, [], 0, [])",
       "    for name in _scrubbable(raw):\n"
       "        if name == 'actor':\n"
       "            cleaned[name] = raw[name]\n"
       "            continue\n"
       "        result = scrub(raw[name], redactor) if raw[name] is not None else Redaction(None, [], 0, [])")]),
    ('M2', AUDIT, '未知字段即拒绝 -> 忽略未知键',
     [("    if unknown:\n        raise AuditError('SENSITIVE_AUDIT_FIELD_UNKNOWN')",
       "    if unknown:\n        return")]),
    ('M3', AUDIT, '去掉长串兜底那一遍',
     [("    collect(OPAQUE_TOKEN_PATTERN, 'opaque-token', source)", "    pass")]),
    # M4: the redaction marker changes.  The marker is what a reader sees in place
    # of a removed value, and it is the one string in this layer that is *shown*
    # rather than merely stored, so a mismatch here is a display defect that the
    # two languages would disagree about.
    #
    # The earlier candidate for M4 was "run the opaque pass before the structural
    # ones".  It was measured, not assumed: applying it leaves every public reading
    # unchanged, because overlapping hits are merged and their labels union'd, so
    # a resident ID recognised as an opaque token still reports all three
    # structural labels in the end.  The ordering is therefore *not* observable
    # through this layer's readings, and a mutation that cannot be observed does
    # not belong in the table - the fact is recorded as a known limitation instead.
    ('M4', AUDIT, '替换标记改成另一个字符串',
     [("REDACTION = '[已屏蔽]'", "REDACTION = '[REDACTED]'")]),
    ('M5', AUDIT, 'append 不再于写入前重新过筛',
     [("        payloads.append({key: (scrub(value).text if key in _scrubbable({key: None})\n"
       "                                and isinstance(value, str) else value)\n"
       "                         for key, value in record.items()})",
       "        payloads.append(dict(record))")]),
    # M6: the destination rule stops asking whether the path is in the publish
    # area at all.  A faithful re-implementation of the classifier measures
    # nothing - the two orders agree on every vector, because the code is a copy -
    # so the break has to be a *different* answer rather than a different route to
    # the same one.  Dropping the publish branch is the mistake with the worst
    # consequence: a log written into the folder prepared for outside the firm.
    ('M6', VAULT, '落点判定不再拒绝发布区（金库那一支被短路）',
     [("    if is_publish_path(path, publish_root):\n"
       "        raise VaultError('SENSITIVE_VAULT_PUBLISH_FORBIDDEN')",
       "    if False:\n"
       "        raise VaultError('SENSITIVE_VAULT_PUBLISH_FORBIDDEN')")]),
    ('M7', AUDIT, 'entryDigest 只覆盖 action 与 outcome',
     [("    document['entryDigest'] = digest({key: value for key, value in document.items()\n"
       "                                      if key != 'entryDigest'})",
       "    document['entryDigest'] = digest({key: value for key, value in document.items()\n"
       "                                      if key in ('action', 'outcome')})")]),
    # M8: the second append truncates instead of appending.  An audit log that
    # rewrote itself would look identical right up until the second write.
    ('M8', AUDIT, '第二次写入改为覆盖而不是追加',
     [("        with open(target, 'a', encoding='utf-8', newline='\\n') as handle:",
       "        with open(target, 'w', encoding='utf-8', newline='\\n') as handle:")]),
    # M9: the TS twin loses the opaque-token pass.  Only the cross-language table
    # can see this: the Python engine is untouched.
    ('M9', CONTRACT, 'TS 孪生去掉长串兜底那一遍',
     [("for (const [label, pattern] of [...AUDIT_STRUCTURAL_PATTERNS, ['opaque-token', AUDIT_OPAQUE_PATTERN] as const]) {",
       "for (const [label, pattern] of [...AUDIT_STRUCTURAL_PATTERNS]) {")]),
    # M10: the pin loses the field rule that forbids document text.  The schema's
    # superRefine compares the pin's codes and steps but not its rules, so this is
    # a check on whether the rules are compared at all.
    ('M10', CONTRACT, 'TS 声明的过筛字段里删掉 correlationId',
     [("export const SENSITIVE_AUDIT_SCRUBBED_FIELDS = ['actor', 'objectId',\n  'correlationId'] as const;",
       "export const SENSITIVE_AUDIT_SCRUBBED_FIELDS = ['actor', 'objectId'] as const;")]),
]


def dirty_targets():
    """The files this run would touch that git reports as modified.

    Asked before anything is backed up, because the restore writes the file back
    from a snapshot taken at the start of the run: applied on top of uncommitted
    work, the restore would erase that work.  An empty answer means the backup is
    a faithful record of what the file is supposed to be.
    """
    targets = sorted({str(path.relative_to(REPO)).replace('\\', '/')
                      for _, path, _, _ in MUTATIONS})
    result = subprocess.run(['git', 'status', '--porcelain', '--', *targets],
                            cwd=REPO, capture_output=True, text=True, encoding='utf-8')
    if result.returncode != 0:
        return None
    return [line[3:].strip() for line in result.stdout.splitlines() if line.strip()]


def main():
    dirty = dirty_targets()
    if dirty is None:
        print('无法询问 git 状态，拒绝在状态不明的工作区上施加变异。')
        return 2
    if dirty:
        print('以下被变异的目标文件有未提交的改动，拒绝运行：')
        for path in dirty:
            print('  %s' % path)
        print('先提交或还原再跑——还原是「写回运行开始时那份快照」，'
              '在未提交的改动上施加变异会把那份改动一起擦掉。')
        return 2

    baseline, error = run_rig()
    if error is not None:
        print('基线运行失败：%s' % error)
        return 2
    print('基线失败集：%s' % (baseline or '（空）'))
    if baseline:
        print('基线不是全绿，变异对比无意义。先修好再跑。')
        return 2

    report = []
    for mid, path, description, edits in MUTATIONS:
        original = path.read_bytes()
        before = sha(path)
        text = original.decode('utf-8')
        applied = 0
        for old, new in edits:
            if old not in text:
                break
            text = text.replace(old, new, 1)
            applied += 1
        if applied != len(edits):
            missing = edits[applied][0]
            print('%s 找不到锚点，跳过：%r' % (mid, missing[:70]))
            path.write_bytes(original)
            report.append({'id': mid, 'applied': False, 'observed': None})
            continue
        path.write_text(text, encoding='utf-8', newline='')
        observed, error = run_rig()
        path.write_bytes(original)
        restored = sha(path)
        if error is not None:
            print('%s 运行出错：%s' % (mid, error))
            report.append({'id': mid, 'applied': True, 'observed': None, 'error': error})
        else:
            report.append({'id': mid, 'applied': True, 'observed': observed,
                           'restored': restored == before})
            print('%s %s' % (mid, description))
            print('   失败集：%s' % json.dumps(observed, ensure_ascii=False))
        if restored != before:
            print('!!! %s 还原失败，停止' % mid)
            return 3

    # The control: a comment-only edit must produce an empty failure set.
    original = AUDIT.read_bytes()
    before = sha(AUDIT)
    text = original.decode('utf-8').replace(
        'def _scrubbable(entry):', '# mutation control: a comment, changing nothing.\ndef _scrubbable(entry):', 1)
    AUDIT.write_text(text, encoding='utf-8', newline='')
    observed, error = run_rig()
    AUDIT.write_bytes(original)
    restored = sha(AUDIT)
    report.append({'id': 'M11', 'applied': True, 'observed': observed,
                   'restored': restored == before})
    print('M11 对照（只加注释）：失败集 %s' % json.dumps(observed, ensure_ascii=False))

    (REPO / '.runtime/tmp-probe/mutations.json').write_text(
        json.dumps(report, ensure_ascii=False, indent=2), encoding='utf-8')
    print('\n已写出 .runtime/tmp-probe/mutations.json')
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
