"""Validate static captures and evidence bindings without importing upstream code."""
from datetime import datetime, timezone
from pathlib import Path
import hashlib
import json
import re

ROOT = Path(__file__).resolve().parent
PRIOR = ROOT.parent.parent / "license-followup-20261010" / "cobble-review"
FROZEN = "a4f92a3462303c1402c8c55e3b5a45fa3bc2fa37"


def require(condition, message):
    if not condition:
        raise ValueError(message)


def digest(data):
    return hashlib.sha256(data).hexdigest()


def read_json(path):
    return json.loads(path.read_text(encoding="utf-8-sig"))


def validate_capture(record, data):
    require(record["url"].startswith("https://"), "capture URL must use HTTPS")
    require(re.fullmatch(r"[A-Za-z0-9._-]+", record["file"]) is not None, "unsafe capture name")
    require(len(data) == record["bytes"], "capture byte size mismatch")
    require(digest(data) == record["sha256"], "capture SHA-256 mismatch")
    require(record["status"] in (200, 404), "unexpected HTTP response")
    require("error" not in record, "capture request failed")
    datetime.fromisoformat(record["requestedAt"].replace("Z", "+00:00"))
    datetime.fromisoformat(record["completedAt"].replace("Z", "+00:00"))


def added_file(patch, name):
    marker = f"diff --git a/{name} b/{name}\n"
    require(marker in patch, "expected added-file patch is missing")
    section = patch.split(marker, 1)[1].split("\ndiff --git ", 1)[0]
    require("new file mode 100644" in section, "expected newly added file")
    lines = [line[1:] for line in section.splitlines() if line.startswith("+") and not line.startswith("+++")]
    suffix = "" if "\\ No newline at end of file" in section else "\n"
    return ("\n".join(lines) + suffix).encode("utf-8")


def validate():
    captures = read_json(ROOT / "download-records.json")
    sources = []
    for name in ("sources-initial.json", "sources-followup.json", "sources-final.json", "sources-confirmation.json"):
        sources += read_json(ROOT / name)
    require(len(captures) == len(sources) == 34, "capture inventory mismatch")
    require(len({item["file"] for item in captures}) == len(captures), "duplicate capture names")
    source_by_name = {item["name"]: item for item in sources}
    for capture in captures:
        require(capture["url"] == source_by_name[capture["file"]]["url"], "capture URL differs from source list")
        validate_capture(capture, (ROOT / capture["file"]).read_bytes())
        if capture["file"].endswith(".json"):
            read_json(ROOT / capture["file"])
    require([x["file"] for x in captures if x["status"] == 404] == ["cobble-readthedocs-home.html"], "unexpected absent resource")
    prior = read_json(PRIOR / "provenance.json")
    require(prior["component"] == "cobble" and prior["version"] == "0.1.4", "wrong prior evidence scope")
    prior_captures = {x["file"]: x for x in prior["captures"]}
    reused = []
    for name in ("frozen-cobble-README.rst", "frozen-cobble-setup.py", "frozen-cobble-cobble-__init__.py", "frozen-cobble-cobble-inflection.py"):
        content = (PRIOR / name).read_bytes()
        require(digest(content) == prior_captures[name]["sha256"], "prior frozen capture changed")
        reused.append({"file": str((PRIOR / name).relative_to(ROOT.parent.parent)), "sha256": digest(content)})
    tags = read_json(ROOT / "tags-all.json")
    require(next(x for x in tags if x["name"] == "0.1.4")["commit"]["sha"] == FROZEN, "0.1.4 tag differs from frozen commit")
    commits = read_json(ROOT / "commits-through-0.1.4.json")
    require(len(commits) == 38 and commits[0]["sha"] == FROZEN and commits[-1]["sha"] == "7faf725a2e309d17486a8b5f183faea5e490c5cc", "unexpected frozen history extent")
    require(commits[-1]["parents"] == [], "history listing does not reach root commit")
    require(read_json(ROOT / "releases-all.json") == [], "release assets need further examination")
    readme_history = read_json(ROOT / "readme-history-through-0.1.4.json")
    require(len(readme_history) == 4, "README history extent changed")
    require(readme_history[0]["sha"] == "b7f531854ab9ae55ec0d097869b5ebaa2182b4c6", "last historical README reference changed")
    readmes = [(ROOT / name).read_text(encoding="utf-8") for name in ("cobble-README-initial.rst", "cobble-README-d353dc8.rst", "cobble-README-9ca7d59.rst")]
    readmes.append((PRIOR / "frozen-cobble-README.rst").read_text(encoding="utf-8"))
    license_parts = [text.split("License\n-------\n", 1)[1].strip() for text in readmes]
    require(len(set(license_parts)) == 1, "historical README license sections differ")
    require(license_parts[0] == "`2-Clause BSD <http://opensource.org/licenses/BSD-2-Clause>`_", "unexpected README license text")
    require(all("copyright" not in text.lower() for text in readmes), "README contains a copyright candidate")
    initial_patch = (ROOT / "cobble-initial-commit.patch").read_text(encoding="utf-8")
    require("From: Michael Williamson <mike@zwobble.org>" in initial_patch, "initial patch author differs")
    require("copyright" not in initial_patch.lower(), "initial patch has a copyright candidate")
    main_initial = added_file(initial_patch, "cobble.py")
    require(main_initial.startswith(b"import itertools\nimport functools\n"), "unexpected initial main-package header")
    initial_blob = hashlib.sha1(b"blob " + str(len(main_initial)).encode("ascii") + b"\0" + main_initial).hexdigest()
    require(initial_blob.startswith("49a28db"), "initial code reconstruction differs from official Git patch blob")
    issues = read_json(ROOT / "issues-all.json")
    require({x["number"] for x in issues} == {1, 2, 3}, "official issue inventory changed")
    issue3 = next(x for x in issues if x["number"] == 3)
    require(issue3["title"] == "Full copyright/licence notice for Cobble 0.1.4" and issue3["comments"] == 0, "license request needs fresh examination")
    comments = read_json(ROOT / "issue-comments-all.json")
    require(len(comments) == 1 and comments[0]["user"]["login"] == "sarthakpati", "official issue comments need examination")
    pulls = read_json(ROOT / "pulls-all.json")
    require(len(pulls) == 1 and pulls[0]["number"] == 2 and pulls[0]["merged_at"] is None, "official PR inventory changed")
    installation_patch = (ROOT / "cobble-installation-pr-2.patch").read_text(encoding="utf-8")
    require("LICENSE" not in installation_patch and "Copyright" not in installation_patch, "installation PR has a license candidate")
    mammoth_python = (ROOT / "python-mammoth-historical-LICENSE").read_bytes()
    mammoth_js = (ROOT / "mammoth-js-historical-LICENSE").read_bytes()
    require(mammoth_python == mammoth_js, "same-author Mammoth license texts differ")
    require(mammoth_python.startswith(b"Copyright (c) 2013, Michael Williamson\n"), "Mammoth historical copyright differs")
    require(b"cobble" not in mammoth_python.lower() and b"0.1.4" not in mammoth_python, "Mammoth notice has a cobble-specific binding candidate")
    conda_meta = read_json(ROOT / "conda-forge-cobble-package.json")
    conda_file = next(x for x in conda_meta["files"] if x["basename"] == "noarch/cobble-0.1.4-pyhd8ed1ab_0.conda")
    conda_bytes = (ROOT / "cobble-conda-0.1.4.conda").read_bytes()
    require(digest(conda_bytes) == conda_file["sha256"] and len(conda_bytes) == conda_file["size"], "conda published archive digest differs")
    inspection = read_json(ROOT / "conda-static-inspection.json")
    require(inspection["packageSha256"] == conda_file["sha256"], "conda inspection source differs")
    require(len(inspection["members"]) == 3 and len(inspection["captures"]) == 12, "unexpected conda static inspection extent")
    derived = {x["tarMember"]: x for x in inspection["captures"]}
    for item in inspection["captures"]:
        data = (ROOT / item["file"]).read_bytes()
        require(len(data) == item["bytes"] and digest(data) == item["sha256"], "derived conda capture differs")
    for member, frozen in (("site-packages/cobble/__init__.py", "frozen-cobble-cobble-__init__.py"), ("site-packages/cobble/inflection.py", "frozen-cobble-cobble-inflection.py")):
        require((ROOT / derived[member]["file"]).read_bytes() == (PRIOR / frozen).read_bytes(), "conda source differs from frozen official source")
    conda_license = (ROOT / derived["info/licenses/LICENSE"]["file"]).read_bytes()
    require(conda_license == (ROOT / derived["info/recipe/LICENSE"]["file"]).read_bytes() == (ROOT / "conda-origin-recipe-LICENSE").read_bytes(), "conda license copies differ")
    require(conda_license.startswith(b"Copyright 2024 [mwilliamson](https://github.com/mwilliamson)\n"), "conda copyright candidate changed")
    recipe = (ROOT / "conda-origin-recipe-meta.yaml").read_text(encoding="utf-8")
    require('{% set version = "0.1.4" %}' in recipe and "license_file: LICENSE" in recipe and "- sarthakpati" in recipe, "recipe version or maintainer binding changed")
    old_pypi = read_json(PRIOR / "pypi-cobble-0.1.4.json")
    sdist = next(x for x in old_pypi["urls"] if x["packagetype"] == "sdist")
    require(sdist["digests"]["sha256"] in recipe, "conda recipe does not bind the official 0.1.4 sdist digest")
    about = read_json(ROOT / derived["info/about.json"]["file"])
    require(about["extra"]["sha"] == "32745e73b81f3d790cf9217ce3fcb4b34aad05ab", "package recipe commit changed")
    staged_patch = (ROOT / "staged-recipes-28581.patch").read_text(encoding="utf-8")
    require("From: sarthakpati <sarthak.pati@hotmail.com>" in staged_patch and "Date: Sun, 15 Dec 2024" in staged_patch, "original recipe author or date changed")
    require(added_file(staged_patch, "recipes/cobble/LICENSE") == conda_license, "original third-party added license differs")
    require(read_json(ROOT / "staged-recipes-28581-reviews.json") == [] and read_json(ROOT / "staged-recipes-28581-review-comments.json") == [], "recipe review text needs further examination")
    staged_comments = read_json(ROOT / "staged-recipes-28581-comments.json")
    require(all(x["user"]["login"] in {"github-actions[bot]", "conda-forge-admin", "sarthakpati"} for x in staged_comments), "additional recipe discussion author needs examination")
    mammoth_comments = read_json(ROOT / "python-mammoth-issue-143-comments.json")
    author_comments = [x for x in mammoth_comments if x["user"]["login"] == "mwilliamson"]
    require(len(author_comments) == 2, "additional upstream response needs examination")
    require(all(not re.search(r"copyright|2024|BSD|0\.1\.4|licen[sc]e", x["body"], re.I) for x in author_comments), "upstream response contains a specific license-binding candidate")
    require("Closing since it seems like the packages have been added." in author_comments[1]["body"], "package acknowledgment text changed")
    api_records = [x for x in captures if x["url"].startswith("https://api.github.com/")]
    for item in api_records:
        require(re.search(r"(?im)^X-RateLimit-Remaining:\s*\d+", item["headers"]) is not None, "missing API rate-limit evidence")
        require(not re.search(r"(?im)^Link:.*rel=\"next\"", item["headers"]), "unread API pagination remains")
    last_api = api_records[-1]
    findings = {
        "officialTag": {"version": "0.1.4", "commit": FROZEN},
        "history": {"listedCommitsThroughFrozenRef": 38, "readmeRevisions": 4, "allReadmeLicenseSectionsEqual": True, "mainCodeHeadersChecked": ["initial cobble.py", "complete frozen 0.1.4 tree reused"]},
        "officialLicenseRequest": {"url": issue3["html_url"], "requester": issue3["user"]["login"], "createdAt": issue3["created_at"], "comments": 0, "specificAuthorConfirmationFound": False},
        "releaseAssets": {"releases": 0, "tags": len(tags)},
        "sameAuthorMammoth": {"historicalLicenseSha256": digest(mammoth_python), "copyrightNotice": "Copyright (c) 2013, Michael Williamson", "explicitCobbleBindingFound": False},
        "condaCandidate": {"archiveSha256": digest(conda_bytes), "version": "0.1.4", "recipeCommit": about["extra"]["sha"], "codeFilesEqualFrozenOfficialSources": 2, "noticeLocations": ["info/recipe/LICENSE", "info/licenses/LICENSE"], "noticeSha256": digest(conda_license), "copyrightNotice": "Copyright 2024 [mwilliamson](https://github.com/mwilliamson)", "originalAddition": "https://github.com/conda-forge/staged-recipes/pull/28581", "addedBy": "sarthakpati", "actualPackageTextLocated": True, "authorConfirmedCopyrightAndVersionBinding": False, "classification": "third-party-recipe-notice-requiring-rightsholder-confirmation"},
        "authorKnowledgeOfConda": {"url": "https://github.com/mwilliamson/python-mammoth/issues/143", "authorReplies": [{"url": x["html_url"], "createdAt": x["created_at"], "body": x["body"]} for x in author_comments], "supports": "author knew that third-party packages had been added", "doesNotEstablish": "author approval of specific copyright/year, full notice text, or its applicability to cobble 0.1.4"},
        "authorSite": {"projectPagesChecked": 2, "specificCobbleLicenseLocated": False},
        "readthedocs": {"url": "https://cobble.readthedocs.io/en/latest/", "httpStatus": 404, "treatedAsCodeCopyrightEvidence": False},
        "apiLimits": {"calls": len(api_records), "lastCapture": last_api["file"], "remaining": int(re.search(r"(?im)^X-RateLimit-Remaining:\s*(\d+)", last_api["headers"]).group(1)), "resetUnix": int(re.search(r"(?im)^X-RateLimit-Reset:\s*(\d+)", last_api["headers"]).group(1))},
    }
    return {
        "schemaVersion": 1, "task": "WB-07", "component": "cobble", "version": "0.1.4", "checkedAt": datetime.now(timezone.utc).isoformat(),
        "status": "main-package-rightsholder-original-notice-unresolved", "closed": False, "formalAcceptance": False, "distributionAllowed": False, "productionReady": False,
        "method": "Static HTTPS captures and byte/hash comparisons; local ZIP/TAR inspection only; no upstream installation/import/execution, package rebuild, external message, or acceptance run.",
        "captures": captures, "reusedFrozenCaptures": reused,
        "priorEvidence": [{"file": str((PRIOR / name).relative_to(ROOT.parent.parent)), "sha256": digest((PRIOR / name).read_bytes())} for name in ("provenance.json", "verification.json")],
        "derivedCondaCaptures": inspection["captures"], "findings": findings,
        "remainingEvidenceRequired": ["A rightsholder-issued complete BSD-2-Clause notice with actual main-package copyright/year, expressly applicable to cobble 0.1.4 / a4f92a3462303c1402c8c55e3b5a45fa3bc2fa37.", "Alternatively, an authenticated rightsholder confirmation of the exact conda candidate or supplied notice, its copyright/year, 0.1.4 scope, and permission to accompany redistribution."],
        "verification": {"httpCaptureHashes": 34, "http200": 33, "http404": 1, "reusedFrozenCaptureHashes": 4, "derivedCondaCaptureHashes": 12, "condaSourceByteMatches": 2, "condaNoticeCopiesByteEqual": 4, "readmeVersionsCompared": 4, "allDataAssertionsPassed": True},
    }


if __name__ == "__main__":
    provenance = validate()
    (ROOT / "provenance.json").write_text(json.dumps(provenance, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(json.dumps({"status": provenance["status"], "verification": provenance["verification"], "apiLimits": provenance["findings"]["apiLimits"]}, indent=2))
