"""Synthetic zero-capability publisher ACL probe; never receives user content."""
import json
import os
import importlib.util
from pathlib import Path
import sys

mode = sys.argv[1]
sid = sys.argv[2]
parent, publication, unrelated, journal, original, mapping = map(Path, sys.argv[3:])
module_path = Path(__file__).resolve().parents[1] / 'desensitizer_core' / 'publish' / 'windows_acl.py'
spec = importlib.util.spec_from_file_location('publish_windows_acl', module_path)
acl = importlib.util.module_from_spec(spec)
spec.loader.exec_module(acl)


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


checks["stageDirectory"] = allowed(stage_directory)
checks["stageFile"] = allowed(stage_file)
checks["journalNextCreate"] = allowed(create_journal_next)
checks["journalReplace"] = allowed(replace_journal)
checks["versionCommit"] = allowed(commit_version)
checks["pointerSwitch"] = allowed(switch_pointer)
print(json.dumps(checks, separators=(",", ":")))
