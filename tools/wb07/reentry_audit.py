"""Bounded, offline PDFium evidence rehash; never grants distribution approval.

Only fixed saved evidence is read. Tar members are streamed, never extracted or
executed. Historical comparison booleans are deliberately not consulted.
"""
import argparse
from datetime import datetime, timezone
import hashlib
import json
from pathlib import Path, PurePosixPath, PureWindowsPath
import re
import tarfile


OLD = "artifacts/WB-07/license-followup-20261010/composite-review"
BASE = "artifacts/WB-07/upstream-resolution-20261010"
PDF = BASE + "/pdfium"
RELEASE = BASE + "/release-full"
OUTPUT = "artifacts/WB-07/reentry-20261019/pdfium-assessment.json"
METADATA_PINS = {
    OLD + "/build-match-analysis.json": "c8a4dc77f7a78cc411adf8d75c8f100190dd7a49d36353b14e5876ad2bf4a655",
    PDF + "/supplement-originals.json": "c50433f58bf78057ff1b3d85ab0de83b02bc61e8591772adf537a5ad0817011b",
    RELEASE + "/licenses/索引.json": "b7f31224b6e685c9e46c4c424a68316ad81c268705cb0e5cce24aa1a72f4cc14",
}
BUILD_PINS = {
    "7891": {
        "version": "5.10.1",
        "archive": "1a5b95fde0eb446a5709ffc4a2e6691fa2b5ace224cee20dddd16c110c5ce60e",
        "dll": "e66bd5aefc2829f12ef41227f83a6ec6d60673ec77ef64153a05e7ffbae9072e",
    },
    "7999": {
        "version": "5.13.0",
        "archive": "55329d5cb5de8a379a2fc563106492d7f385a1f795d18970922c71f708f9fbb4",
        "dll": "fb898a1f5ace57805834f390407500bdb6ef93eff326a252ad334a8aae809d8e",
    },
}
FIXED_STATUSES = {
    "actual-build-inputs": "unknown",
    "exceptional-third-party-coverage": "unknown",
    "delivered-notice-reachability": "required-release-check",
    "behavior-dependent-conditions": "required-release-check",
}
FLAGS = ("closed", "formalAcceptance", "distributionAllowed", "productionReady")


class AuditError(ValueError):
    """Evidence no longer meets this narrowly frozen reassessment contract."""


def require(condition, message):
    if not condition:
        raise AuditError(message)


def scoped_file(root, relative):
    require(isinstance(relative, str) and relative, "Empty/non-text evidence path")
    require("\\" not in relative and ":" not in relative, "Non-relative evidence path")
    path = PurePosixPath(relative)
    require(not path.is_absolute() and not PureWindowsPath(relative).drive,
            "Absolute evidence path")
    require(".." not in path.parts, "Parent traversal in evidence path")
    target = (root / relative).resolve()
    require(target.is_relative_to(root.resolve()), "Resolved evidence path escapes root")
    return target


def sha256(body):
    return hashlib.sha256(body).hexdigest()


def checked_file(root, relative, expected_sha, expected_bytes=None):
    require(re.fullmatch(r"[0-9a-f]{64}", expected_sha or "") is not None,
            "Invalid expected SHA-256")
    path = scoped_file(root, relative)
    require(path.is_file(), "Missing evidence: " + relative)
    size = path.stat().st_size
    require(size <= 64 * 1024 * 1024, "Evidence exceeds bounded file size")
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(chunk)
    actual = digest.hexdigest()
    require(actual == expected_sha, "SHA-256 drift: " + relative)
    require(expected_bytes is None or size == expected_bytes, "Byte-length drift: " + relative)
    return {"path": relative, "bytes": size, "sha256": actual}


def tar_name(name):
    while name.startswith("./"):
        name = name[2:]
    require(name and "\\" not in name and ":" not in name,
            "Unsafe tar member name")
    path = PurePosixPath(name)
    require(not path.is_absolute() and ".." not in path.parts, "Unsafe tar member path")
    return str(path)


def inspect_archive(root, relative, expected_sha, specs, max_member_bytes=32 * 1024 * 1024):
    archive_evidence = checked_file(root, relative, expected_sha)
    wanted = {}
    for spec in specs:
        name = tar_name(spec["name"])
        require(name not in wanted, "Duplicate selected member specification")
        wanted[name] = spec
    require(wanted, "No selected tar members")
    found = []
    seen = set()
    total = 0
    with tarfile.open(scoped_file(root, relative), "r:gz") as archive:
        for member in archive:
            name = tar_name(member.name)
            require(name not in seen, "Duplicate tar member: " + name)
            seen.add(name)
            require(len(seen) <= 2048, "Too many tar members")
            require(member.isfile() or member.isdir(), "Tar links/special members are forbidden")
            require(0 <= member.size <= max_member_bytes, "Tar member exceeds bounded size")
            total += member.size
            require(total <= 128 * 1024 * 1024, "Tar expanded size exceeds bound")
            if name not in wanted:
                continue
            spec = wanted[name]
            require(member.isfile(), "Selected tar member is not a regular file")
            require(member.size == spec["bytes"], "Tar member length differs: " + name)
            stream = archive.extractfile(member)
            require(stream is not None, "Cannot read selected tar member")
            with stream:
                body = stream.read(max_member_bytes + 1)
            require(len(body) == member.size and sha256(body) == spec["sha256"],
                    "Tar member hash differs: " + name)
            selected = checked_file(root, spec["selectedPath"], spec["sha256"], spec["bytes"])
            found.append({"name": name, "bytes": len(body), "sha256": sha256(body),
                          "selectedFile": selected})
    require({row["name"] for row in found} == set(wanted), "Missing selected tar member")
    return {"archive": archive_evidence, "members": found, "tarMemberCount": len(seen)}


def validate_coordinates(rows, expected_paths):
    paths = [row["path"] for row in rows]
    require(len(paths) == len(set(paths)), "Duplicate notice coordinate")
    require(set(paths) == set(expected_paths), "Omitted/unexpected notice coordinate")
    for path in paths:
        # Check syntax even in small fixture-only callers; resolve at file-read time.
        require(not PurePosixPath(path).is_absolute() and ".." not in PurePosixPath(path).parts
                and "\\" not in path and ":" not in path, "Unsafe notice coordinate")


def validate_certificate(certificate):
    for key in FLAGS:
        require(certificate.get(key) is False, "Release gate cannot be promoted: " + key)
    rows = certificate.get("assertions", [])
    identifiers = [row["id"] for row in rows]
    require(len(identifiers) == len(set(identifiers)), "Duplicate assertion")
    for identifier, status in FIXED_STATUSES.items():
        match = [row for row in rows if row["id"] == identifier]
        require(len(match) == 1 and match[0].get("status") == status,
                "Unknown/release check cannot be promoted: " + identifier)
    require(all(row.get("status") in {"pass", "unknown", "required-release-check"}
                for row in rows), "Unsupported assessment status")


def audit_repository(root):
    inputs = {}

    def remember(path, expected_sha, expected_bytes=None):
        result = checked_file(root, path, expected_sha, expected_bytes)
        inputs[path] = result
        return result

    metadata = {}
    for path, digest in METADATA_PINS.items():
        remember(path, digest)
        metadata[path] = json.loads(scoped_file(root, path).read_text(encoding="utf-8-sig"))
    match = metadata[OLD + "/build-match-analysis.json"]
    supplements = metadata[PDF + "/supplement-originals.json"]
    index = metadata[RELEASE + "/licenses/索引.json"]
    rows = match["rows"]
    require(len(rows) == 2 and {row["build"] for row in rows} == set(BUILD_PINS),
            "Build metadata is not the exact two-build scope")
    builds = []
    selected_notices = {}
    for row in rows:
        build = row["build"]
        pins = BUILD_PINS[build]
        require(row["version"] == pins["version"] and row["sha256"] == pins["archive"],
                "Unexpected build/archive identity")
        specs = [{"name": entry["name"], "selectedPath": OLD + "/" + entry["localFile"],
                  "sha256": entry["sha256"], "bytes": entry["bytes"]}
                 for entry in row["entries"]]
        archive = inspect_archive(root, OLD + "/" + row["localFile"], pins["archive"], specs)
        inputs[archive["archive"]["path"]] = archive["archive"]
        for member in archive["members"]:
            selected = member["selectedFile"]
            inputs[selected["path"]] = selected
            if member["name"] == "LICENSE" or member["name"].startswith("licenses/"):
                selected_notices[(build, member["name"])] = member
        dll = next(entry for entry in row["entries"] if entry["name"] == "bin/pdfium.dll")
        require(dll["sha256"] == pins["dll"], "Unexpected DLL identity")
        actual = remember(OLD + "/" + dll["actualLocalFile"], pins["dll"], dll["bytes"])
        builds.append({"build": build, "pypdfium2Version": pins["version"],
                       "actualSelectedDll": actual, "officialArchive": archive,
                       "status": "pass", "scope": "Saved selected DLL equals saved official tar member bytes"})
    require(len(selected_notices) == 32, "Expected 16 official notice members per build")

    require(len(supplements) == 7, "Expected seven distinct supplement source coordinates")
    source_paths = [item["relativeFile"] for item in supplements]
    require(len(set(source_paths)) == 7, "Duplicate supplement source coordinate")
    supplement_sources = {}
    for item in supplements:
        require(re.fullmatch(r"[0-9a-f]{40}", item["fixedRevision"]) is not None
                and item["fixedRevision"] in item["originalUrl"], "Supplement lacks immutable source URL")
        path = PDF + "/" + item["relativeFile"]
        remember(path, item["sha256"], item["bytes"])
        for build in item["pdfiumBuilds"]:
            require(item["dllBindings"][build] == BUILD_PINS[build]["dll"], "Wrong supplement DLL binding")
            supplement_sources[(build, path)] = item
    require(len(supplement_sources) == 10, "Expected ten supplement build coordinates")

    expected_paths = {
        "licenses/附加原文/pypdfium2-5.10.1-pdfium-7891/" + name
        for build, name in selected_notices if build == "7891"
    }
    expected_paths.add("licenses/附加原文/cobble-0.1.4-inflection/LICENSE")
    for build in BUILD_PINS:
        for kind, basename in [("libcxx", "LICENSE.TXT"), ("libcxx", "CREDITS.TXT"),
                               ("libcxx", "Ryu-notice.txt"), ("compiler-rt", "LICENSE.TXT"),
                               ("compiler-rt", "CREDITS.TXT")]:
            expected_paths.add(f"licenses/附加原文/pdfium-{build}-llvm/{kind}/{basename}")
    coordinates = index["followupOriginals"] + index["upstreamResolutionOriginals"]
    require(len(expected_paths) == 27, "Unexpected frozen coordinate scope")
    validate_coordinates(coordinates, expected_paths)
    for item in coordinates:
        remember(item["sourceFile"], item["sha256"], item["bytes"])
        remember(RELEASE + "/" + item["path"], item["sha256"], item["bytes"])
    for item in index["upstreamResolutionOriginals"]:
        source = supplement_sources.get((item["build"], item["sourceFile"]))
        require(source is not None and source["sha256"] == item["sha256"]
                and item["actualDllSha256"] == BUILD_PINS[item["build"]]["dll"],
                "Supplement source/delivery/build cross-reference differs")

    icu_source_sha = "e55522d81edc687a341a4411e0776e54ca654e90147f354a90458aaced4116af"
    icu_notice_sha = "93679f4389d53b6835d89843f251844fb9bc455b35bab036d3c8e7abe497a47a"
    for build in BUILD_PINS:
        member = selected_notices[(build, "licenses/icu.txt")]
        require(member["sha256"] == icu_notice_sha, "Unexpected ICU archive notice")
        source_path = PDF + f"/icu-scope/{build}-LICENSE.txt"
        remember(source_path, icu_source_sha)
        source = scoped_file(root, source_path).read_bytes()
        notice = scoped_file(root, member["selectedFile"]["path"]).read_bytes()
        require(source.replace(b"\r\n", b"\n") == notice.replace(b"\r\n", b"\n"),
                "Full ICU notice differs beyond newline encoding")
    ryu_path = PDF + "/libcxx/Ryu-common.h"
    remember(ryu_path, "5d0df36eb16d08610f226cc206fe1dcabbfe23bde33a481068381312401baed3")
    require(scoped_file(root, ryu_path).read_bytes().split(b"#ifndef", 1)[0]
            == scoped_file(root, PDF + "/libcxx/Ryu-notice.txt").read_bytes(),
            "Ryu notice is not the full original leading comment block")

    assertions = [
        {"id": "saved-dll-official-archive-byte-identity", "status": "pass", "builds": list(BUILD_PINS)},
        {"id": "selected-archive-notices-and-supplements-rehashed", "status": "pass"},
        {"id": "complete-preserved-icu-text", "status": "pass", "scope": "Identified binary text-retention evidence only"},
        {"id": "coordinate-accounting", "status": "pass", "externalCoordinates": 27,
         "pdfiumExternalCoordinates": 26, "inflectionCoordinates": 1,
         "distinctSupplementSourceCoordinates": 7,
         "scope": "Coordinates are not a count of distinct PDFium licenses or proof of exhaustive coverage"},
        {"id": "actual-build-inputs", "status": "unknown",
         "missing": "Historical resolved checkout/effective args/toolchain library digest/input linkage"},
        {"id": "exceptional-third-party-coverage", "status": "unknown",
         "missing": "Complete special subtree/header/data/license input coverage or a sufficient conservative input superset"},
        {"id": "delivered-notice-reachability", "status": "required-release-check",
         "scope": "Exact complete notices must accompany the actual final delivered binaries"},
        {"id": "behavior-dependent-conditions", "status": "required-release-check",
         "scope": "Applicable nonendorsement, ICOT and other behavior conditions require final release review"},
    ]
    result = {
        "schemaVersion": 1, "task": "WB-07", "certificateKind": "independent-offline-evidence-assessment",
        "generatedAt": datetime.now(timezone.utc).isoformat(),
        "scope": "Fresh rehash of fixed saved evidence; no live runtime or full ZIP verification; no exhaustive legal determination",
        "builds": builds, "checkedInputs": sorted(inputs.values(), key=lambda item: item["path"]),
        "assertions": assertions, "technicalEvidenceStatus": "partial",
        "historicalComparisonBooleansUsed": False,
        "networkAccessPerformed": False, "upstreamCodeExecuted": False,
        "productCodeChanged": False, "historicalEvidenceChanged": False,
        **{key: False for key in FLAGS},
    }
    validate_certificate(result)
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", default=OUTPUT, choices=[OUTPUT])
    arguments = parser.parse_args()
    root = Path(__file__).resolve().parents[2]
    try:
        result = audit_repository(root)
        output = scoped_file(root, arguments.output)
        output.parent.mkdir(parents=True, exist_ok=True)
        output.write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    except (AuditError, OSError, ValueError, KeyError, tarfile.TarError) as error:
        print(json.dumps({"exitCode": 1, "error": str(error)}, ensure_ascii=True))
        return 1
    print(json.dumps({"exitCode": 0, "checkedInputs": len(result["checkedInputs"]),
                      "builds": len(result["builds"]), "assertions": len(result["assertions"]),
                      "statuses": {status: sum(row["status"] == status for row in result["assertions"])
                                   for status in ("pass", "unknown", "required-release-check")},
                      **{key: False for key in FLAGS}}, ensure_ascii=True))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
