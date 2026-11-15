"""Re-run only previously failed test IDs, in separate module processes."""
import concurrent.futures
import datetime
import json
import os
from pathlib import Path
import platform
import subprocess
import sys
import tempfile
import time
import traceback
import unittest


HERE = Path(__file__).resolve().parent
ROOT = next(path for path in HERE.parents if (path / 'python-core/tests').is_dir())
SELECTION = HERE / 'failed-python-retest-selection.json'
OUTPUT = HERE / 'failed-python-retest-logs'
EXCLUDED = {
    'test_stdio_runtime.StdioRuntimeTests.test_absent_handle_keeps_the_existing_nul_mode',
    'test_stdio_runtime.StdioRuntimeTests.test_each_worker_uses_inherited_nul_when_opening_nul_is_denied_and_keeps_all_noise_private',
}


def write_json(path, value):
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')


def git_head():
    return subprocess.check_output(['git', 'rev-parse', 'HEAD'], cwd=ROOT, text=True).strip()


def child(module):
    selection = json.loads(SELECTION.read_text(encoding='utf-8'))
    ids = selection['modules'][module]['ids']
    progress_path = OUTPUT / (module + '.progress.json')
    result_path = OUTPUT / (module + '.result.json')
    start = time.time()
    progress = dict(state='RUNNING', pid=os.getpid(), module=module, selected=len(ids),
                    testsRun=0, current=None, successes=0,
                    pythonVersion=platform.python_version(), executable=sys.executable,
                    tempDirectory=tempfile.gettempdir(), cwd=str(ROOT))
    write_json(progress_path, progress)

    class Result(unittest.TextTestResult):
        def startTest(self, test):
            super().startTest(test)
            progress.update(current=test.id(), testsRun=self.testsRun)
            write_json(progress_path, progress)

        def addSuccess(self, test):
            super().addSuccess(test)
            progress['successes'] += 1

        def stopTest(self, test):
            super().stopTest(test)
            progress.update(current=None, elapsedSeconds=time.time() - start)
            write_json(progress_path, progress)

    try:
        sys.path.insert(0, str(ROOT / 'python-core/tests'))
        suite = unittest.defaultTestLoader.loadTestsFromNames(ids)
        with (OUTPUT / (module + '.tests.log')).open('w', encoding='utf-8') as log:
            result = unittest.TextTestRunner(stream=log, verbosity=2, resultclass=Result).run(suite)
        report = dict(progress, state='PASS' if result.wasSuccessful() else 'FAIL',
                      testsRun=result.testsRun, elapsedSeconds=time.time() - start,
                      failures=[dict(id=test.id(), traceback=detail) for test, detail in result.failures],
                      errors=[dict(id=test.id(), traceback=detail) for test, detail in result.errors],
                      skipped=[dict(id=test.id(), reason=reason) for test, reason in result.skipped])
    except BaseException:
        report = dict(progress, state='CHILD_ERROR', elapsedSeconds=time.time() - start,
                      exception=traceback.format_exc())
    write_json(result_path, report)
    write_json(progress_path, report)
    return int(report['state'] != 'PASS')


def run():
    original = json.loads((HERE / 'remaining-python-progress.json').read_text(encoding='utf-8'))
    records = original['failures'] + original['errors']
    all_ids = sorted({record.split(' (', 1)[0] for record in records})
    selected = [test_id for test_id in all_ids if test_id not in EXCLUDED]
    assert not any('test_paddle_adapter.' in test_id or 'AnotherVolumeTest.' in test_id
                   or '.test_staging_on_another_volume_is_refused_before_anything_is_written' in test_id
                   for test_id in selected)
    modules = {}
    for test_id in selected:
        name = test_id.split('.')[0]
        python = ROOT / ('.runtime/paddleocr-cpu/python/python.exe' if name == 'test_paddle_ocr'
                         else '.runtime/python/python.exe')
        modules.setdefault(name, dict(python=str(python), ids=[]))['ids'].append(test_id)
    assert len(modules['test_paddle_ocr']['ids']) == 5
    start = time.time()
    selection = dict(source='remaining-python-progress.json', originalFailureRecords=len(records),
                     uniqueFailedBaseIds=len(all_ids), excludedVerifiedIds=sorted(EXCLUDED),
                     selected=len(selected), moduleCount=len(modules), modules=modules,
                     gitHeadAtStart=git_head(), startedAt=datetime.datetime.now().astimezone().isoformat(),
                     policy='Only original failures/errors; per-module processes; Paddle 3.10, other modules main 3.12; elevated host; no product/runtime/VM changes')
    write_json(SELECTION, selection)
    OUTPUT.mkdir(exist_ok=True)
    aggregate_path = HERE / 'failed-python-retest-aggregate.json'
    aggregate = dict(state='RUNNING', selected=len(selected), moduleCount=len(modules),
                     completedModules=0, gitHeadAtStart=selection['gitHeadAtStart'], modules={})
    write_json(aggregate_path, aggregate)

    def execute(module):
        with (OUTPUT / (module + '.console.log')).open('wb') as console:
            done = subprocess.run([modules[module]['python'], '-I', '-B', str(Path(__file__).resolve()),
                                   '--child', module], cwd=ROOT, stdout=console, stderr=console)
        result_path = OUTPUT / (module + '.result.json')
        report = (json.loads(result_path.read_text(encoding='utf-8')) if result_path.exists()
                  else dict(state='NO_RESULT', selected=len(modules[module]['ids'])))
        report['processExitCode'] = done.returncode
        return module, report

    with concurrent.futures.ThreadPoolExecutor(max_workers=3) as pool:
        futures = [pool.submit(execute, module) for module in modules]
        for future in concurrent.futures.as_completed(futures):
            module, report = future.result()
            aggregate['modules'][module] = report
            aggregate.update(completedModules=len(aggregate['modules']), elapsedSeconds=time.time() - start)
            write_json(aggregate_path, aggregate)
    reports = list(aggregate['modules'].values())
    aggregate.update(state='PASS' if all(report['state'] == 'PASS' for report in reports) else 'FAIL',
                     gitHeadAtEnd=git_head(), elapsedSeconds=time.time() - start,
                     testsRun=sum(report.get('testsRun', 0) for report in reports),
                     successes=sum(report.get('successes', 0) for report in reports),
                     failureRecords=sum(len(report.get('failures', [])) for report in reports),
                     errorRecords=sum(len(report.get('errors', [])) for report in reports),
                     skipped=sum(len(report.get('skipped', [])) for report in reports))
    write_json(aggregate_path, aggregate)
    print(json.dumps({key: value for key, value in aggregate.items() if key != 'modules'}), flush=True)
    return int(aggregate['state'] != 'PASS')


if __name__ == '__main__':
    sys.exit(child(sys.argv[2]) if len(sys.argv) == 3 and sys.argv[1] == '--child' else run())
