"""The Python side of the T09.2 probes: real engine work under a real seam.

Three modes, all of them measured:

``offline``        Runs the sensitive scanner over a synthetic document and
                   appends one audit line for it, inside a child whose sockets
                   are refused.  Then it deliberately makes one connection
                   attempt, because a count of zero is also what a broken
                   counter reports, and a probe that cannot be tripped has not
                   measured anything.

``audit-control``  The same append with nothing injected.  Without this reading
                   the ENOSPC probe below could report a named failure that
                   came from a mistyped target rather than from the disk.

``audit-enospc``   The same append with ``OSError(28)`` raised at the write.
                   Reports the engine's own code and what is left on disk: the
                   log is append-only, so the question is not "did it fail" but
                   "is there a partial line".

Nothing here writes case material: the document is synthetic and the identifiers
in it are invented.  The reading carries counts, codes and byte lengths.
"""

import json
import os
import socket
import sys
from pathlib import Path

# The pinned runtime is an isolated interpreter (``python312._pth`` without
# ``import site``): it adds neither the script's directory nor ``PYTHONPATH`` to
# ``sys.path``, so both the guard and the engine are placed on the path here.
# Deriving the repository root from this file rather than from the working
# directory is what makes the probe indifferent to where the runner starts it.
REPOSITORY = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(REPOSITORY / 'tools/environment/guards'))
sys.path.insert(0, str(REPOSITORY / 'python-core'))

import fault_guard  # noqa: E402  - must precede every engine import
import desensitizer_core.sensitive as sensitive  # noqa: E402
from desensitizer_core.sensitive import audit, categories  # noqa: E402

# Imported through `importlib`, not `from ... import scan`: the package's
# `__init__` re-exports the *function* named `scan`, which shadows the module of
# the same name, and `scan.py`'s own suite imports it the same way for the same
# reason.
import importlib  # noqa: E402
scan_module = importlib.import_module('desensitizer_core.sensitive.scan')

DOCUMENT = (
    '合成材料（虚构）。联系人张三，手机号 13800138000，邮箱 zhangsan@example.com。'
    '身份证号 11010119850305008X，银行卡 6222020200112233，车牌 京A12345。'
)

TARGET_NAME = 'audit-log.jsonl'
SECTION = '04_审计与恢复'


def target_path(work):
    directory = os.path.join(work, '内部区', SECTION)
    os.makedirs(directory, exist_ok=True)
    return os.path.join(directory, TARGET_NAME)


def one_entry(policy):
    return audit.entry(case_id='T092SYNTHETIC', actor='t092-probe', action='text-scanned',
                       outcome='succeeded', occurred_at='2026-09-17T00:00:00Z',
                       correlation_id='t092-correlation', policy=policy)[0]


def policy():
    return {'policyVersion': categories.POLICY_VERSION,
            'enabled': ['id_card', 'credit_code', 'bank_card', 'plate', 'phone', 'email']}


def real_open():
    return fault_guard.faults['real_open']


def write_reading(document, out):
    """Write the reading with the pre-patch open, so the guard cannot break it."""
    with real_open()(out, 'w', encoding='utf-8') as handle:
        handle.write(json.dumps(document, ensure_ascii=False, sort_keys=True) + '\n')


def run_offline(work):
    received = scan_module.scan(DOCUMENT, policy())
    findings = received.get('findings', [])
    target = target_path(work)
    appended = audit.append([one_entry(policy())], target)
    rounds = sensitive.audit.read_entries(target)
    during_work = fault_guard.faults['reading']()['attempts']
    denied = False
    try:
        # The control.  A live guard refuses this and counts it; a dead guard
        # either succeeds (and the probe reports the mismatch) or crashes.
        socket.create_connection(('1.1.1.1', 80), timeout=2)
    except OSError:
        denied = True
    after_control = fault_guard.faults['reading']()['attempts']
    return {
        'mode': 'offline',
        'workCompleted': bool(findings) and appended == 1 and len(rounds) == 1,
        'findings': len(findings),
        'appendedLines': appended,
        'linesReadBack': len(rounds),
        'connectionAttemptsDuringWork': during_work,
        'connectionAttemptsAfterControl': after_control,
        # Two different claims, kept apart on purpose.  "Refused" is what the
        # network layer did, and an unreachable target produces it with no guard
        # anywhere in the process; only "the guard counted it" can tell a live
        # guard from an absent one.  Conflating them made this reading true on a
        # machine whose route to the control address happens to be blocked, which
        # is how a mutation that removes the guard could leave the condition
        # check green.
        'controlAttemptWasRefused': denied,
        'guardCountedTheControlAttempt': after_control - during_work == 1,
        'guardSeams': fault_guard.faults['reading']()['seams'],
    }


def run_audit(work, inject):
    policy_value = policy()
    target = target_path(work)
    document = {'mode': 'audit-enospc' if inject else 'audit-control'}
    if not inject:
        document['appendedLines'] = audit.append([one_entry(policy_value)], target)
        with real_open()(target, encoding='utf-8') as handle:
            body = handle.read()
        document['completeLinesOnDisk'] = len([line for line in body.split('\n') if line])
        return document
    try:
        audit.append([one_entry(policy_value)], target)
        document['errorCode'] = None
    except audit.AuditError as error:
        document['errorCode'] = error.code
    size = os.path.getsize(target) if os.path.exists(target) else None
    with real_open()(target, encoding='utf-8') as handle:
        body = handle.read()
    document['bytesAfterFailure'] = size
    document['completeLinesAfterFailure'] = len([line for line in body.split('\n') if line])
    document['injected'] = True
    return document


def main(argv):
    if len(argv) != 3 or argv[0] not in ('offline', 'audit-control', 'audit-enospc'):
        print('usage: python_work_probe.py <offline|audit-control|audit-enospc> <work-dir> <out-file>',
              file=sys.stderr)
        return 2
    mode, work, out = argv
    os.makedirs(work, exist_ok=True)
    document = run_offline(work) if mode == 'offline' else run_audit(work, mode == 'audit-enospc')
    document['python'] = sys.version.split()[0]
    document['faultMode'] = fault_guard.faults['mode']
    write_reading(document, out)
    # The conclusion line is what the runner requires; a crash before it is not
    # "no failures", it is no measurement.
    sys.stdout.write('READING ' + json.dumps(document, ensure_ascii=False, sort_keys=True) + '\n')
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
