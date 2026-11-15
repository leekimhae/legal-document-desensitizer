"""Exercise only the three previously missing-wheelhouse prerequisites."""
import concurrent.futures
import importlib.util
import json
from pathlib import Path
import subprocess
import sys
import time

HERE = Path(__file__).resolve().parent
ROOT = next(path for path in HERE.parents if (path / 'python-core/tests').is_dir())
SELECTION = HERE / 'wheelhouse-three-test-retest-selection.json'
OUTPUT = HERE / 'wheelhouse-three-test-retest-logs'
AGGREGATE = HERE / 'wheelhouse-three-test-retest-aggregate.json'


def write_json(path, value):
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')


def child(module):
    spec = importlib.util.spec_from_file_location('previous_runner', HERE / 'failed-python-retest-runner.py')
    runner = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(runner)
    runner.SELECTION = SELECTION
    runner.OUTPUT = OUTPUT
    return runner.child(module)


def main():
    restoration = json.loads((HERE / 'markitdown-wheelhouse-restoration.json').read_text(encoding='utf-8'))
    assert restoration['state'] == 'PASS' and restoration['restoredWheelCount'] == 35
    previous = json.loads((HERE / 'failed-python-retest-after-restoration-final.json').read_text(encoding='utf-8'))
    ids = [entry['id'] for entry in previous['remainingPrerequisiteTests']]
    assert len(ids) == 3 and len(set(ids)) == 3
    modules = {test_id.split('.')[0]: dict(ids=[test_id]) for test_id in ids}
    head = subprocess.check_output(['git', 'rev-parse', 'HEAD'], cwd=ROOT, text=True).strip()
    write_json(SELECTION, dict(source='failed-python-retest-after-restoration-final.json', selected=3,
                              modules=modules, gitHeadAtStart=head, alreadyPassedNotRepeated=1531,
                              interpreter=str(ROOT / '.runtime/python/python.exe')))
    OUTPUT.mkdir(exist_ok=True)
    started = time.time()
    aggregate = dict(state='RUNNING', selected=3, moduleCount=3, completedModules=0,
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
