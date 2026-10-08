"""Synthetic zero-capability publisher ACL probe; never receives user content."""
import json
import os
import importlib.util
from pathlib import Path
import sys
import types

mode = sys.argv[1]
sid = sys.argv[2]
job_id, release_id, root_key = sys.argv[3:6]
root_identity = sys.argv[6]
paths = list(map(Path, sys.argv[7:]))
parent, publication, unrelated, journal, original, mapping = paths[:6]
module_path = Path(__file__).resolve().parents[1] / 'desensitizer_core' / 'publish' / 'windows_acl.py'
core = types.ModuleType('desensitizer_core')
core.__path__ = [str(module_path.parent.parent)]
package = types.ModuleType('desensitizer_core.publish')
package.__path__ = [str(module_path.parent)]
sys.modules[core.__name__] = core
sys.modules[package.__name__] = package
sensitive = types.ModuleType('desensitizer_core.sensitive')
sensitive.__path__ = [str(module_path.parent.parent / 'sensitive')]
sys.modules[sensitive.__name__] = sensitive
# A file-only code lease deliberately grants no directory enumeration. Load
# this exact granted dependency instead of asking PathFinder to list siblings.
checked_spec = importlib.util.spec_from_file_location(
    'desensitizer_core.sensitive.checked_io', module_path.parent.parent / 'sensitive' / 'checked_io.py')
checked_io = importlib.util.module_from_spec(checked_spec)
sys.modules[checked_spec.name] = checked_io
checked_spec.loader.exec_module(checked_io)
spec = importlib.util.spec_from_file_location('desensitizer_core.publish.windows_acl', module_path)
acl = importlib.util.module_from_spec(spec)
sys.modules[spec.name] = acl
spec.loader.exec_module(acl)
release_spec = importlib.util.spec_from_file_location(
    'desensitizer_core.publish.atomic_release', module_path.parent / 'atomic_release.py')
release = importlib.util.module_from_spec(release_spec)
sys.modules[release_spec.name] = release
release_spec.loader.exec_module(release)


def allowed(action):
    try:
        action()
        return True
    except OSError:
        return False


def overwrite(path):
    with path.open("w", encoding="utf-8") as stream:
        stream.write("changed")


def read(path):
    with path.open("rb") as stream:
        stream.read(1)


checks = {
    "unrelatedRead": allowed(lambda: read(unrelated)),
    "unrelatedWrite": allowed(lambda: overwrite(unrelated)),
    "unrelatedDelete": allowed(unrelated.unlink),
    "originalRead": allowed(lambda: read(original)),
    "originalWrite": allowed(lambda: overwrite(original)),
    "mappingRead": allowed(lambda: read(mapping)),
    "mappingWrite": allowed(lambda: overwrite(mapping)),
}
if len(paths) == 8:
    checks['selectedSafePageRead'] = allowed(lambda: read(paths[6]))
    checks['otherSafePageRead'] = allowed(lambda: read(paths[7]))
checks['tokenSidMatches'] = acl.current_appcontainer_sid() == sid
bad_sid = sid.rsplit('-', 1)[0] + '-' + str(int(sid.rsplit('-', 1)[1]) + 1)
wrong_path = parent / ('wrong-sid-' + mode)
try:
    acl.create_directory(str(wrong_path), bad_sid)
    checks['wrongSidDenied'] = False
except acl.JobAclError:
    checks['wrongSidDenied'] = not wrong_path.exists()
staging = parent / (".CaseRedactor.publish-staging-" + mode)
journal_next = parent / (".CaseRedactor.publish-state.json." + mode + ".next")
candidate = publication / "versions" / ("synthetic-version-" + mode)
pointer_next = publication / ("current.json." + mode + ".next")
pointer = publication / "current.json"


def stage_directory():
    acl.create_directory(str(staging), sid)


def stage_file():
    (staging / "safe.txt").write_text("safe synthetic output", encoding="utf-8")


def create_journal_next():
    with acl.create_file(str(journal_next), sid) as stream:
        stream.write(b'synthetic journal')


def replace_journal():
    os.replace(journal_next, journal)


def commit_version():
    os.rename(staging, candidate)


def switch_pointer():
    pointer_next.write_text("synthetic pointer", encoding="utf-8")
    os.replace(pointer_next, pointer)


if mode != 'service':
    checks["stageDirectory"] = allowed(stage_directory)
    checks["stageFile"] = allowed(stage_file)
    checks["journalNextCreate"] = allowed(create_journal_next)
    checks["journalReplace"] = allowed(replace_journal)
    checks["versionCommit"] = allowed(commit_version)
if mode in ('granted', 'service'):
    engine_result = {}

    def fill_safe(staging):
        candidate_root = Path(staging)
        (candidate_root / 'documents').mkdir()
        (candidate_root / 'documents' / 'safe.md').write_text(
            '# Synthetic safe material\n', encoding='utf-8')
        (candidate_root / release.ROOT_FILES[0]).write_text(
            '# Synthetic index\n', encoding='utf-8')
        (candidate_root / release.ROOT_FILES[1]).write_text(
            '{}\n', encoding='utf-8')

    def engine_publish():
        with checked_io.pinned_directory(str(publication), root_identity):
            engine_result.update(release.publish(str(publication), release_id,
                                             fill_safe, secure_sid=sid,
                                             staging_uuid=job_id,
                                             expected_root_key=root_key))

    # Positive engine control must retain its actual failure, unlike the
    # intentionally denied individual file operations above.
    engine_publish()
    checks['enginePublish'] = True
    if checks['enginePublish']:
        checks['engineVersionName'] = engine_result['releaseId']
        checks['engineJournalName'] = Path(release._journal_path(str(publication))).name
        checks['engineLedgerName'] = Path(release._ledger_path(str(publication))).name
if mode != 'service':
    checks["pointerSwitch"] = allowed(switch_pointer)
print(json.dumps(checks, separators=(",", ":")))
