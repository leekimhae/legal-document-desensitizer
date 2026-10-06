"""Run only Python suites affected by WB-05's checked I/O changes."""
from pathlib import Path
import json
import sys
import unittest

sys.dont_write_bytecode = True
repo = Path(__file__).resolve().parents[2]
tests = repo / 'python-core/tests'
sys.path.insert(0, str(tests))
sys.path.insert(0, str(repo / 'python-core'))
members = [
    'test_checked_io.py', 'test_sensitive_audit.py', 'test_audit_worker.py',
    'test_audit_product_reader.py', 'test_sensitive_recovery.py',
    'test_recovery_container.py', 'test_recovery_worker.py', 'test_atomic_release.py',
    'test_publish_safe_text_worker.py', 'test_publish_sealed_package_worker.py',
    'test_publish_plan_worker.py', 'test_sidecar_worker.py',
    'test_sensitive_signature.py', 'test_signature_snapshot.py', 'test_signature_worker.py',
]
suite = unittest.TestSuite()
for member in members:
    suite.addTests(unittest.defaultTestLoader.discover(str(tests), pattern=member, top_level_dir=str(tests)))
result = unittest.TextTestRunner(verbosity=1).run(suite)
summary = dict(tests=result.testsRun, passed=result.testsRun - len(result.failures) - len(result.errors) - len(result.skipped),
               failures=len(result.failures), errors=len(result.errors), skipped=len(result.skipped), members=members)
print(json.dumps(summary, sort_keys=True))
sys.exit(0 if result.wasSuccessful() and not result.skipped else 1)
