"""Pure signature byte preparation for the trusted acceptance writer."""
import base64
import json
from pathlib import Path
import sys
sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).absolute().parents[2] / 'python-core'))
from desensitizer_core.sensitive import signature
try:
    request = json.loads(sys.stdin.read())
    if set(request) != {'records', 'ledgerBase64'}:
        raise signature.SignatureError()
    ledger = None if request['ledgerBase64'] is None else base64.b64decode(request['ledgerBase64'], validate=True)
    result = signature.prepare_append(request['records'], ledger)
    print(json.dumps({'ok': True, **result}, ensure_ascii=False))
except signature.SignatureError as error:
    print(json.dumps({'ok': False, 'code': error.code}))
except (ValueError, TypeError, KeyError):
    print(json.dumps({'ok': False, 'code': 'SENSITIVE_SIGN_INPUT_INVALID'}))
