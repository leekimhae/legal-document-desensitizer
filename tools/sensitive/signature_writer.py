"""Acceptance-only bridge to Main's native writer, outside the pure engine."""
import json
import os
from pathlib import Path
import shutil
import subprocess
from desensitizer_core.sensitive import signature

REPO = Path(__file__).absolute().parents[2]
def _call(request):
    node = shutil.which('node')
    if not node:
        raise signature.SignatureError('SENSITIVE_SIGN_WRITE_FAILED')
    process = subprocess.run([node, str(REPO / 'tools/sensitive/signature-native-writer.mjs')],
                             input=json.dumps(request, ensure_ascii=False), capture_output=True,
                             text=True, encoding='utf-8', cwd=REPO, timeout=60,
                             creationflags=subprocess.CREATE_NO_WINDOW if os.name == 'nt' else 0)
    try:
        result = json.loads(process.stdout)
    except (ValueError, TypeError):
        raise signature.SignatureError('SENSITIVE_SIGN_WRITE_FAILED') from None
    if process.returncode != 0 or not result.get('ok'):
        code = result.get('code')
        if code in ('PATH_LINK', 'PATH_DENIED', 'PATH_INVALID'):
            code = 'SENSITIVE_SIGN_TARGET_FORBIDDEN'
        if code not in signature.SIGN_CODES:
            code = 'SENSITIVE_SIGN_WRITE_FAILED'
        raise signature.SignatureError(code)
    return result

def seal(records, target):
    if not isinstance(records, (list, tuple)) or not records:
        raise signature.SignatureError()
    # Deeply validated snapshots precede target callbacks, matching the pure rule.
    copied = [signature._checked_record(document) for document in records]
    signature.classify_target(target)
    absolute = signature._checked_ledger_path(target, signature.vault.PUBLISH_ROOT_NAME)
    return _call({'op': 'write', 'target': absolute, 'records': copied})['count']

def read_records(target):
    absolute = signature._checked_ledger_path(target, signature.vault.PUBLISH_ROOT_NAME)
    return _call({'op': 'read', 'target': absolute})['records']
