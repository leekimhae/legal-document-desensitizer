"""Record observed successful local runs and verify report/draft source hashes."""
from datetime import datetime, timezone
from pathlib import Path
import hashlib
import json
import re

ROOT = Path(__file__).resolve().parent
PRIOR = ROOT.parent.parent / "license-followup-20261010" / "cobble-review"
provenance = json.loads((ROOT / "provenance.json").read_text(encoding="utf-8"))
prior_provenance = json.loads((PRIOR / "provenance.json").read_text(encoding="utf-8"))
prior_pypi = json.loads((PRIOR / "pypi-cobble-0.1.4.json").read_text(encoding="utf-8"))
assert prior_pypi["info"]["name"] == "cobble" and prior_pypi["info"]["version"] == "0.1.4"
hashes = {item["sha256"] for item in provenance["captures"]}
hashes.update(item["sha256"] for item in provenance["derivedCondaCaptures"])
hashes.update(item["sha256"] for item in prior_provenance["captures"])
hashes.update(item["digests"]["sha256"] for item in prior_pypi["urls"])
for name in ("report.md", "maintainer-request-draft.md"):
    content = (ROOT / name).read_text(encoding="utf-8")
    for value in re.findall(r"(?<![0-9a-f])[0-9a-f]{64}(?![0-9a-f])", content):
        assert value in hashes, (name, "unbound SHA-256", value)
report = (ROOT / "report.md").read_text(encoding="utf-8")
draft = (ROOT / "maintainer-request-draft.md").read_text(encoding="utf-8")
assert "info/licenses/LICENSE" in report and "2026-10-10T14:53:54.3003119Z" in report
assert "第三方" in report and "未发送" in draft


def sha(name):
    return hashlib.sha256((ROOT / name).read_bytes()).hexdigest()


receipt = {
    "task": "WB-07", "component": "cobble", "scope": "deep static upstream resolution only",
    "recordedAt": datetime.now(timezone.utc).isoformat(),
    "runs": [
        {"script": "inspect-conda.py", "exitCode": 0, "observedToolChunk": "38c39b", "scope": "archive members and raw package extraction only"},
        {"script": "verify-evidence.py", "exitCode": 0, "observedToolChunk": "2ffbaf", "scope": "raw capture integrity and actual source bindings"},
        {"script": "test-evidence.py", "exitCode": 0, "observedToolChunk": "823f74", "passed": 13, "failed": 0, "errors": 0, "seconds": 0.026},
    ],
    "documentHashBindings": {"reportAndDraftAllSHA256ValuesBoundToCapturedSourceOrOfficialReleaseDigest": True, "checkExitCode": 0},
    "scriptSha256": {name: sha(name) for name in ("fetch-public-evidence.ps1", "inspect-conda.py", "verify-evidence.py", "test-evidence.py", "record-verification.py")},
    "provenanceSha256": sha("provenance.json"), "reportSha256": sha("report.md"), "draftSha256": sha("maintainer-request-draft.md"),
    "checks": provenance["verification"],
    "closed": False, "formalAcceptance": False, "distributionAllowed": False, "productionReady": False,
    "upstreamCodeExecuted": False, "upstreamCodeInstalled": False, "externalMessagesSent": False, "expensiveAcceptanceRun": False,
    "commitCreatedByThisAgent": False,
    "limitations": [
        "No exact main-package rightsholder-origin copyright/version-bound notice or confirmation located.",
        "Conda notice is actually supplied, but added by a third-party recipe author; rightsholder acknowledged the packages were added without confirming the specific notice.",
    ],
    "resolvedLocalValidationFailures": [
        "PowerShell JSON list wrapper flattened before successful static downloads.",
        "Initial cobble.py import header matched the actual original Git patch rather than an assumed import.",
        "No-final-newline Git patch marker preserved; 13 focused tests passed after correction.",
        "Document digest check includes official PyPI release artifact digests, not only downloaded capture hashes.",
    ],
}
(ROOT / "verification.json").write_text(json.dumps(receipt, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
rows = ["file\tHTTP\tbytes\tsha256\trequestedAt\turl"]
for item in provenance["captures"]:
    rows.append("\t".join(str(item[key]) for key in ("file", "status", "bytes", "sha256", "requestedAt", "url")))
(ROOT / "source-index.tsv").write_text("\n".join(rows) + "\n", encoding="utf-8")
print(json.dumps({"documentHashBindingCheck": "passed", "captures": len(provenance["captures"]), "observedTestsPassed": 13, "status": provenance["status"]}))
