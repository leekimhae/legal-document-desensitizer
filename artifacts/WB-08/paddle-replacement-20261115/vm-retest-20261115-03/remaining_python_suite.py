"""Run only cases without a completed result, with file-based case progress."""
import json
import os
from pathlib import Path
import sys
import time
import unittest

ROOT = Path.cwd()
OUT = ROOT / 'artifacts/WB-08/paddle-replacement-20261115/vm-retest-20261115-03'
sys.path.insert(0, str(ROOT / 'python-core'))


def flatten(suite):
    for item in suite:
        if isinstance(item, unittest.TestSuite):
            yield from flatten(item)
        else:
            yield item


all_cases = list(flatten(unittest.defaultTestLoader.discover('python-core/tests')))
excluded = []
remaining = []
for case in all_cases:
    name = case.id()
    verified = ('test_paddle_adapter.' in name or
                'test_atomic_release.AnotherVolumeTest.' in name or
                name.endswith('AtomicReleaseTest.test_staging_on_another_volume_is_refused_before_anything_is_written'))
    (excluded if verified else remaining).append(case)

started = time.time()
progress = OUT / 'remaining-python-progress.json'


class FileProgressResult(unittest.TextTestResult):
    def snapshot(self, current=None, state='RUNNING'):
        data = {'state': state, 'pid': os.getpid(), 'elapsedSeconds': time.time() - started,
                'selected': len(remaining), 'excludedVerified': len(excluded),
                'testsRun': self.testsRun, 'current': current,
                'failures': [test.id() for test, _ in self.failures],
                'errors': [test.id() for test, _ in self.errors],
                'skipped': [[test.id(), reason] for test, reason in self.skipped]}
        progress.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding='utf-8')

    def startTest(self, test):
        super().startTest(test)
        self.snapshot(test.id())

    def stopTest(self, test):
        super().stopTest(test)
        self.snapshot()


(OUT / 'remaining-python-selection.json').write_text(json.dumps({
    'discovered': len(all_cases), 'selected': [test.id() for test in remaining],
    'excludedVerified': [test.id() for test in excluded],
    'reason': '19 adapter and 3 volume-environment checks already have completed results; prior other suite never reached a terminal result'
}, ensure_ascii=False, indent=2), encoding='utf-8')
with (OUT / 'remaining-python-tests.log').open('w', encoding='utf-8') as stream:
    result = unittest.TextTestRunner(stream=stream, verbosity=1,
                                     resultclass=FileProgressResult).run(unittest.TestSuite(remaining))
result.snapshot(state='PASS' if result.wasSuccessful() else 'FAIL')
sys.exit(0 if result.wasSuccessful() else 1)
