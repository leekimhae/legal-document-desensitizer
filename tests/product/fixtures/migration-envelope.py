"""Synthetic ciphertext fixture only; never consumes a user's workspace or key."""
import base64
import json
import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[3] / 'python-core'))
from desensitizer_core.sensitive import vault, passphrase

record = passphrase.salt_record(bytes.fromhex('11' * 16), 'pbkdf2-sha256', {'iterations': 100000})
master = passphrase.derive_master(bytearray(b'WB05-OLD-SYNTHETIC-PASSWORD'), bytes.fromhex(record['saltHex']), record['kdf'], record['params'])
engine = vault.CaseVault(sys.argv[1], master, bytes.fromhex('33' * 16))
try:
    envelope = engine.seal([{'token': '[姓名_001]', 'categoryId': 'name', 'values': ['SYNTHETIC_ONLY_MIGRATION']}])
    print(json.dumps({'envelope': envelope, 'receipt': engine.receipt(envelope),
                      'recordBase64': base64.b64encode(passphrase.salt_file_bytes(record)).decode('ascii')}))
finally:
    engine.close()
