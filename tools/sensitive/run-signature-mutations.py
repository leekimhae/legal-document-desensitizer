"""Offline mutation runner for T08.4.  Not evidence - the tool that produces it.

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
touch.  That guard is about *concurrency*, not about correctness: the backup is
taken per mutation from the working tree as it is at that moment, so restoring it
writes back whatever was there - including somebody else's uncommitted work.  What
the guard really buys is that nothing was mid-edit when the run began, because a
write to a target *during* the run would be overwritten by the restore.

`--allow-dirty` therefore exists and is deliberately narrow: it prints exactly
which targets are dirty and proceeds anyway, on the understanding that the
uncommitted changes in those files *are* part of the snapshot and will be restored
intact.  It does not widen what a mutation may touch; it only says that no other
writer is expected while the run is in progress.

Usage:  python tools/sensitive/run-signature-mutations.py [--allow-dirty]
"""
import hashlib
import json
import re
import subprocess
import sys
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
SIGNATURE = REPO / 'python-core/desensitizer_core/sensitive/signature.py'
VAULT = REPO / 'python-core/desensitizer_core/sensitive/vault.py'
CONTRACT = REPO / 'desktop/shared/sensitive-contract.ts'
WRITER = REPO / 'tools/sensitive/signature-native-writer.mjs'
NODE = 'node'

# The checks that are *about* the mutation table rather than about the engine, and
# therefore cannot appear in any failure set the table reports.  A table cannot
# measure itself: while it is being filled these four fire on an empty table, and
# leaving them in would make every row's set carry this file's stage instead of the
# mutation's effect.  The rig excludes the same three from contaminating a row
# (`SELF_REFERENTIAL`) and derives the fourth from the table, so the two lists have
# to be kept in step - which is why this one is named after that one.
TABLE_CHECKS = {'each-mutation-failed-exactly-where-it-was-declared-to',
                'every-source-a-mutation-touched-is-bound-by-this-artifact',
                'the-mutation-record-carries-exactly-one-control',
                'every-clause-of-the-task-has-a-break-aimed-at-it'}


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def run_rig():
    """Run the acceptance rig and return the ids of the checks that failed.

    The four checks above are filtered out here rather than being made to pass,
    because a run of this script happens *before* the table exists: leaving them in
    would make the baseline red for a reason that says nothing about the engine and
    would make every observed set carry a constant four extra ids.
    """
    result = subprocess.run(
        [NODE, 'tools/sensitive/run-signature-acceptance.mjs'],
        cwd=REPO, capture_output=True, text=True, encoding='utf-8', timeout=900,
        shell=(sys.platform == 'win32'))
    if result.returncode not in (0, 1):
        return None, (result.stderr or '').strip()[-600:]
    failed = [name for name in re.findall(r'^  FAILED (\S+):', result.stdout, re.MULTILINE)
              if name not in TABLE_CHECKS]
    return failed, None


# (id, file, description, list of (old, new) replacements)
#
# A note on what makes a *usable* mutation here.  `sensitive/__init__.py` asserts
# four invariants at import time (the record's field table matches what `_document`
# produces, every field kind is represented, every clause is answered by a field of
# its own kind, and the screen's policy table covers exactly the fields the screen
# touches).  A mutation that breaks any of them makes the package unimportable,
# every suite dies at the import, and the failure set becomes a crash cascade that
# names dozens of checks without measuring one of them.  That is a real property of
# the engine - it refuses to be silently inconsistent - but a worthless mutation,
# so every row below leaves the module importable while changing what it *does*.
#
# Each row is aimed at one of the five clause groups of the task:
#   复核人     M1, M9
#   规则版本   M2
#   安全报告   M3, M4
#   材料哈希   M5
#   落点与台账 M1(board), M6, M7, M8, M10
MUTATIONS = [
    # M1: the reviewer stops being gated.  Expressed as a change of *policy* rather
    # than of the field list, because removing `reviewer` from SCREEN_POLICY makes
    # the module unimportable (the import-time assertion compares the two tables).
    # This is the layer's deliberate divergence from T08.3 being undone: with the
    # policy flipped the reviewer is laundered exactly as T08.3 launders its actor,
    # and a signature would then name a person the screen had edited.
    ('M1', SIGNATURE, '复核人的策略由 refuse 改成 rewrite（门变成改写）',
     [("SCREEN_POLICY = (('reviewer', 'refuse'), ('correlationId', 'rewrite'))",
       "SCREEN_POLICY = (('reviewer', 'rewrite'), ('correlationId', 'rewrite'))")]),
    # M2: the rule version becomes something the caller may declare.  Nothing in the
    # behaviour changes for a caller that passes nothing - which is precisely why
    # the reading has to be the *parameter list* rather than an outcome: this
    # mutation is invisible to every honest case and visible to the one check that
    # reads the constructor's signature.
    ('M2', SIGNATURE, '规则版本变成调用方可以传入的参数',
     [("def record(manifest, report, release_directory, reviewer, signed_at, correlation_id,\n"
       "           redactor=None):",
       "def record(manifest, report, release_directory, reviewer, signed_at, correlation_id,\n"
       "           redactor=None, rule_set_version=None):"),
      ("    rule_set_version = categories.RULE_SET_VERSION",
       "    rule_set_version = rule_set_version or categories.RULE_SET_VERSION")]),
    # M3: the report's three states collapse to two.  BLOCKED becomes DRIFT, which
    # is the mistake that makes a three-state refusal look like a two-state one: a
    # reader can no longer tell "the paperwork is inconsistent" from "the paperwork
    # is consistent and says no", and those call for different next steps.
    ('M3', SIGNATURE, '被阻断的报告改报「漂移」（三态塌成两态）',
     [("    if not converged or refused > 0:\n"
       "        raise SignatureError('SENSITIVE_SIGN_REPORT_BLOCKED')",
       "    if not converged or refused > 0:\n"
       "        raise SignatureError('SENSITIVE_SIGN_REPORT_DRIFT')")]),
    # M4: the report's digest is *trusted* rather than recomputed - the layer takes
    # the manifest's bound value as the truth and never hashes the body.  On an
    # honest release this is indistinguishable from the real thing, which is the
    # whole point: a stored checksum that is compared instead of recomputed attests
    # the storage, not the content.  Only the case whose body was edited after its
    # digest can see it.
    ('M4', SIGNATURE, '报告摘要改为信任清单绑定的值，不再重算',
     [("    recomputed = report_digest(report)",
       "    recomputed = manifest['provenance']['reportDigest']")]),
    # M5: the material root is copied out of the manifest instead of derived from
    # the bytes.  The manifest is the claim under test, so this turns the signature
    # into an attestation of the paperwork - and, like M4, it is invisible on an
    # honest release, where the copied string and the recomputed one are equal.
    ('M5', SIGNATURE, '材料根改为从清单抄写，不再从盘上重算',
     [("    root_digest = content_root(rehashed)",
       "    root_digest = manifest['contentDigest']")]),
    # M6: "one version is signed once" is dropped by never reading the ledger.  The
    # second signature is written, and the count on disk is what shows it - a flag
    # the layer set would have looked exactly the same.
    ('M6', SIGNATURE, '写入前不再读台账（一个版本可以被签第二次）',
     [("    if ledger_bytes is not None:\n",
       "    if False:\n")]),
    # M7: the destination rule stops refusing the publish area.  The break is in the
    # vault rather than here, because this layer delegates the *ordering* to it -
    # and that delegation is the thing being measured: one change to one file turns
    # this rig. A faithful re-implementation of the classifier would measure nothing
    # (the two orders agree on every vector, because the code is a copy), so the
    # break has to be a *different answer*, and dropping the publish branch is the
    # mistake with the worst consequence: a signature naming the reviewer and the
    # rules landing in the folder prepared for someone outside the firm.
    ('M7', VAULT, '落点判定不再拒绝发布区（本层是委托金库的）',
     [("    if is_publish_path(path, publish_root):\n"
       "        raise VaultError('SENSITIVE_VAULT_PUBLISH_FORBIDDEN')",
       "    if False:\n"
       "        raise VaultError('SENSITIVE_VAULT_PUBLISH_FORBIDDEN')")]),
    # M8: the ledger is opened for truncation instead of append.  A ledger that
    # rewrote itself would look identical right up until the second write, so the
    # only reading that separates them is the line count after two signatures - and
    # two *different* releases are needed, because the uniqueness rule makes two
    # signatures for one release impossible.
    ('M8', WRITER, '受信任 writer 删除已有台账再创建（覆盖而不是追加）',
     [("else await broker.append(path.target, bytes, { ...fence, identity: before.identity,\n"
       "      expectedBytes: before.bytes.length, expectedDigest: normalizedDigest(before.bytes) });",
       "else { await broker.remove(path.target, { ...fence, identity: before.identity });\n"
       "      await broker.writeNew(path.target, bytes, fence); }")]),
    # M9: the TS twin loses the gate.  Only the cross-language table can see this -
    # the Python engine is untouched - which is the point: a form that accepted a
    # telephone number or a name as the reviewer would ship a field that accepts
    # what the engine refuses.
    ('M9', CONTRACT, 'TS 孪生去掉复核人的门（只改 TS）',
     [("  return scrubAuditText(value).count > 0\n"
       "    ? { ok: false, code: 'SENSITIVE_SIGN_REVIEWER_INVALID' }\n"
       "    : { ok: true, reviewer: value };",
       "  return { ok: true, reviewer: value };")]),
    # M10: the TS field table loses the rule version.  The field table is the first
    # clause, and it is bound three ways - against the engine's own table, against
    # the pin, and against the schema's superRefine - so the three checks that fail
    # are the three places the claim is kept honest.
    ('M10', CONTRACT, 'TS 字段表里删掉 ruleSetVersion（只改 TS 声明）',
     [("  { name: 'ruleSetVersion', kind: 'rules' }, { name: 'policyVersion', kind: 'rules' },",
       "  { name: 'policyVersion', kind: 'rules' },")]),
]


def dirty_targets():
    """The files this run would touch that git reports as modified.

    Asked before anything is backed up, so the refusal is "this cannot be run now"
    rather than a mangled source.  An empty answer means nobody else was mid-edit
    when the run began.
    """
    targets = sorted({str(path.relative_to(REPO)).replace('\\', '/')
                      for _, path, _, _ in MUTATIONS})
    result = subprocess.run(['git', 'status', '--porcelain', '--', *targets],
                            cwd=REPO, capture_output=True, text=True, encoding='utf-8')
    if result.returncode != 0:
        return None
    return [line[3:].strip() for line in result.stdout.splitlines() if line.strip()]


def main():
    allow_dirty = '--allow-dirty' in sys.argv[1:]
    dirty = dirty_targets()
    if dirty is None:
        print('无法询问 git 状态，拒绝在状态不明的工作区上施加变异。')
        return 2
    if dirty and not allow_dirty:
        print('以下被变异的目标文件有未提交的改动，拒绝运行：')
        for path in dirty:
            print('  %s' % path)
        print('还原是「写回该次变异开始时那份快照」，因此这些改动本身会被原样写回；'
              '守卫拦的是「运行期间还有人在写同一份文件」。'
              '确认没有别的写入者时，可用 --allow-dirty 继续。')
        return 2
    if dirty:
        print('--allow-dirty：以下目标文件带着未提交的改动参与本次测量，'
              '它们的当前内容即快照，运行结束会原样写回：')
        for path in dirty:
            print('  %s' % path)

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

    # The control: a comment-only edit must produce an empty failure set.  It is
    # the row that makes the others meaningful - a battery that reported every run
    # as broken would also produce equal sets - and it is placed here rather than in
    # the table above because it has nothing to do with any clause: it must not be
    # aimed at one, or "every clause has a break aimed at it" could be satisfied by
    # the control.
    original = SIGNATURE.read_bytes()
    before = sha(SIGNATURE)
    text = original.decode('utf-8').replace(
        'def _screened(value, field, redactor=None):',
        '# mutation control: a comment, changing nothing.\ndef _screened(value, field, redactor=None):', 1)
    SIGNATURE.write_text(text, encoding='utf-8', newline='')
    observed, error = run_rig()
    SIGNATURE.write_bytes(original)
    restored = sha(SIGNATURE)
    report.append({'id': 'M11', 'applied': True, 'observed': observed,
                   'restored': restored == before})
    print('M11 对照（只加注释）：失败集 %s' % json.dumps(observed, ensure_ascii=False))

    (REPO / '.runtime/tmp-probe').mkdir(parents=True, exist_ok=True)
    (REPO / '.runtime/tmp-probe/signature-mutations.json').write_text(
        json.dumps(report, ensure_ascii=False, indent=2), encoding='utf-8')
    print('\n已写出 .runtime/tmp-probe/signature-mutations.json')
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
