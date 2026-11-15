"""Remove the discovery-only test path before exercising the unchanged runtime gate."""
import concurrent.futures
import importlib.util
import json
from pathlib import Path
import subprocess
import sys
import time

HERE = Path(__file__).resolve().parent
ROOT = next(path for path in HERE.parents if (path / 'python-core/tests').is_dir())
SELECTION = HERE / 'markitdown-cleanpath-retest-selection.json'
OUTPUT = HERE / 'markitdown-cleanpath-retest-logs'
AGGREGATE = HERE / 'markitdown-cleanpath-retest-aggregate.json'
MISSING_WHEELHOUSE = {
    'test_markitdown_bundle.BundleTests.test_offline_bundle_matches_every_declared_member',
    'test_markitdown_lock.LockBuilderTests.test_inspection_is_read_only_until_official_hash_review',
    'test_markitdown_runtime.RuntimeTests.test_real_offline_rebuild_and_idempotency',
}


def write_json(path, value):
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')


def child(module):
    spec = importlib.util.spec_from_file_location('previous_runner', HERE / 'failed-python-retest-runner.py')
    runner = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(runner)
    runner.SELECTION = SELECTION
    runner.OUTPUT = OUTPUT
    load = unittest_loader = runner.unittest.defaultTestLoader.loadTestsFromNames

    def load_without_discovery_path(names):
        suite = load(names)
        discovery = str(ROOT / 'python-core/tests').casefold()
        sys.path[:] = [path for path in sys.path if str(Path(path).resolve()).casefold() != discovery]
        return suite

    runner.unittest.defaultTestLoader.loadTestsFromNames = load_without_discovery_path
    return runner.child(module)


def main():
    previous = json.loads((HERE / 'after-markitdown-runtime-retest-aggregate.json').read_text(encoding='utf-8'))
    ids = sorted({entry['id'].split(' (', 1)[0]
                  for report in previous['modules'].values()
                  for entry in report['failures'] + report['errors']})
    assert len(ids) == 56 and MISSING_WHEELHOUSE.issubset(ids)
    selected = [test_id for test_id in ids if test_id not in MISSING_WHEELHOUSE]
    assert len(selected) == 53
    modules = {}
    for test_id in selected:
        modules.setdefault(test_id.split('.')[0], dict(ids=[]))['ids'].append(test_id)
    head = subprocess.check_output(['git', 'rev-parse', 'HEAD'], cwd=ROOT, text=True).strip()
    write_json(SELECTION, dict(source='after-markitdown-runtime-retest-aggregate.json', selected=53,
                              excludedAlreadyPassed=228, missingPrerequisiteIdsNotRepeated=sorted(MISSING_WHEELHOUSE),
                              modules=modules, gitHeadAtStart=head,
                              harnessCorrection='Remove only python-core/tests from sys.path after selected test modules are imported; product path allowlist unchanged'))
    OUTPUT.mkdir(exist_ok=True)
    started = time.time()
    aggregate = dict(state='RUNNING', selected=53, moduleCount=len(modules), completedModules=0,
                     gitHeadAtStart=head, modules={})
    write_json(AGGREGATE, aggregate)

    def execute(module):
        with (OUTPUT / (module + '.console.log')).open('wb') as console:
            done = subprocess.run([str(ROOT / '.runtime/python/python.exe'), '-I', '-B',
                                   str(Path(__file__).resolve()), '--child', module],
                                  cwd=ROOT, stdout=console, stderr=console)
        report = json.loads((OUTPUT / (module + '.result.json')).read_text(encoding='utf-8'))
        report['processExitCode'] = done.returncode
        return module, report

    with concurrent.futures.ThreadPoolExecutor(max_workers=3) as pool:
        for future in concurrent.futures.as_completed([pool.submit(execute, module) for module in modules]):
            module, report = future.result()
            aggregate['modules'][module] = report
            aggregate.update(completedModules=len(aggregate['modules']), elapsedSeconds=time.time() - started)
            write_json(AGGREGATE, aggregate)
    reports = list(aggregate['modules'].values())
    aggregate.update(state='PASS' if all(report['state'] == 'PASS' for report in reports) else 'FAIL',
                     testsRun=sum(report['testsRun'] for report in reports),
                     successes=sum(report['successes'] for report in reports),
                     failureRecords=sum(len(report['failures']) for report in reports),
                     errorRecords=sum(len(report['errors']) for report in reports),
                     skipped=sum(len(report['skipped']) for report in reports),
                     gitHeadAtEnd=subprocess.check_output(['git', 'rev-parse', 'HEAD'], cwd=ROOT, text=True).strip(),
                     elapsedSeconds=time.time() - started)
    write_json(AGGREGATE, aggregate)
    print(json.dumps({key: value for key, value in aggregate.items() if key != 'modules'}), flush=True)
    return int(aggregate['state'] != 'PASS')


if __name__ == '__main__':
    sys.exit(child(sys.argv[2]) if len(sys.argv) == 3 and sys.argv[1] == '--child' else main())
