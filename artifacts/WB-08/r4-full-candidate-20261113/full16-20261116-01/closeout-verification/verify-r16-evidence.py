"""Independent metadata/ZIP verification after R16 stopped at its first step03 error.

No product, guest broker, native process or archived code is executed or extracted.
"""
import argparse
from datetime import datetime
import hashlib
import json
import ntpath
import re
import stat
import unicodedata
import zipfile
from pathlib import Path

RUN = "full16-20261116-01"
ROUND = 16
WORKSPACE = "a4f94565-49f9-4d87-8a9a-4e688e3c9a85"
PRODUCT_PID = 5872
PRODUCT_STARTED = "2026-11-16T09:23:23.5616994Z"
RUN_DIR = "C:\\Users\\Public\\Documents\\WB08-Acceptance\\results\\" + RUN
OUTPUT = "C:\\Users\\小李\\Desktop\\WB08虚拟机输出-R4-20261113-第16次"
CASE = "C:\\Users\\小李\\AppData\\Local\\CaseRedactor\\workspaces\\" + WORKSPACE
INSTALL = "C:\\PaddleCandidate-05\\CaseRedactor-Paddle"
STEPS = ["PASS", "PASS", "FAIL"] + ["UNKNOWN"] * 7
METADATA = {"collection-manifest.json", "protection-after-stop.json", "closeout-binding.json"}
SHA = re.compile(r"^[a-f0-9]{64}$")
FORBIDDEN = {"recovered-mapping.json", "step03-initial-groups.intent.json", "step03-group-preparation.json", "step03-initial-groups.json"}


class VerificationError(Exception):
    pass


def need(value, code):
    if not value:
        raise VerificationError(code)


def digest(raw):
    return hashlib.sha256(raw).hexdigest()


def sha_file(file):
    hasher = hashlib.sha256()
    with Path(file).open("rb") as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b""):
            hasher.update(block)
    return hasher.hexdigest()


def json_bytes(raw, label):
    try:
        result = json.loads(raw.decode("utf-8-sig"))
    except (ValueError, UnicodeError):
        raise VerificationError("INVALID_JSON:" + label) from None
    need(isinstance(result, dict), "JSON_OBJECT_REQUIRED:" + label)
    return result


def win(value):
    need(isinstance(value, str) and re.match(r"^[A-Za-z]:[\\/]", value) is not None, "ABSOLUTE_WINDOWS_PATH_REQUIRED")
    return ntpath.normpath(value).casefold()


def member(value, directory=False):
    need(isinstance(value, str) and value and "\\" not in value and "\x00" not in value, "UNSAFE_ZIP_PATH")
    need(not ntpath.isabs(value) and not value.startswith("/"), "UNSAFE_ZIP_PATH")
    text = value[:-1] if directory and value.endswith("/") else value
    need(not text.endswith("/"), "UNSAFE_ZIP_PATH")
    parts = text.split("/")
    need(all(part and part not in (".", "..") and ":" not in part and not part.endswith((" ", ".")) for part in parts), "UNSAFE_ZIP_PATH")
    need(parts[-1].casefold() not in FORBIDDEN and not re.match(r"^(?:step0[4-9]|step10|negative-).*\.intent\.json$|^negative-case\.json$", parts[-1], re.I), "FORBIDDEN_BUSINESS_OR_PLAINTEXT_MEMBER")
    need(directory or not re.search(r"(?:^|/)state-v2/resolve/(?:successors|objects|versions|head|active)", text, re.I), "RESOLVE_CONTENT_FORBIDDEN")
    return unicodedata.normalize("NFC", value).casefold()


def directory_id(value):
    text = str(value)
    matches = re.findall(r"0x([0-9a-fA-F]{32})(?![0-9a-fA-F])", text)
    if len(matches) == 1:
        return matches[0].casefold()
    legacy = re.fullmatch(r"[0-9a-fA-F]{8}:([0-9a-fA-F]{16})", text)
    need(legacy is not None, "DIRECTORY_ID_FORMAT")
    return "0" * 16 + legacy[1].casefold()


def unique(rows, key, code):
    need(isinstance(rows, list), code)
    result = {}
    for row in rows:
        need(isinstance(row, dict), code)
        name = key(row)
        need(name not in result, code)
        result[name] = row
    return result


def host_inputs(root):
    raw = {}
    names = ["first-error.json", "first-error-bridge-receipt.json", "first-error-runtime.stdout.txt", "first-error-runtime.stderr.txt", "step01-materials.json", "step02-settled-originals.json", "step03-current-scan-valid.json", "step03-current-scan-audit.json", "preflight-binding.json", "normal-close-identity-check.json", "bridge-r16-control-close-after-failure.json"]
    for name in names:
        file = root / name
        need(file.is_file() and not file.is_symlink(), "HOST_INPUT_REQUIRED:" + name)
        raw[name] = file.read_bytes()
    need(raw["first-error-runtime.stderr.txt"] == b"" and len(raw["first-error-runtime.stdout.txt"]) > 0, "ORIGINAL_ERROR_STREAMS_REQUIRED")
    values = {name: json_bytes(value, name) for name, value in raw.items() if name.endswith(".json")}
    error = values["first-error.json"]
    need(error.get("run") == RUN and error.get("round") == ROUND and error.get("status") == "FAIL" and error.get("step") == 3, "FIRST_ERROR_STEP03_REQUIRED")
    need(error.get("workspaceId") == WORKSPACE and error.get("productPid") == PRODUCT_PID and error.get("productStartedUtc") == PRODUCT_STARTED, "FIRST_ERROR_IDENTITY")
    need("CONTROL_NOT_AVAILABLE" in str(error.get("message")) and error.get("phase") == "READ_REVIEW_DATA_ON03_BEFORE_GROUPING", "FIRST_ERROR_ORIGINAL_CAUSE")
    for field in ["groupGenerationSubmitted", "resolveInvoked", "step3Pass", "steps4Through10Executed", "nextRoundStarted", "retryOrRelabelPerformed"]:
        need(error.get(field) is False, "LATER_BUSINESS_OR_RETRY_CLAIMED:" + field)
    receipt = values["first-error-bridge-receipt.json"]
    need(error.get("sourceReceiptSha256") == digest(raw["first-error-bridge-receipt.json"]) and receipt.get("success") is False and receipt.get("finished") == error.get("finishedUtc"), "FIRST_ERROR_RECEIPT_DIFFERS")
    identity = values["normal-close-identity-check.json"]
    need(identity.get("status") == "PASS" and identity.get("pid") == PRODUCT_PID and identity.get("session") == 1 and identity.get("expectedStartedUtc") == PRODUCT_STARTED and identity.get("force") is False and win(identity.get("path")) == win(ntpath.join(INSTALL, "runtime", "electron", "electron.exe")), "NORMAL_CLOSE_OBSERVED_IDENTITY")
    actual_start = re.fullmatch(r"/Date\(([0-9]+)\)/", str(identity.get("actualStartTime")))
    expected_ms = int(datetime.fromisoformat(PRODUCT_STARTED.replace("Z", "+00:00")).timestamp() * 1000)
    need(actual_start and abs(int(actual_start[1]) - expected_ms) <= 2, "NORMAL_CLOSE_OBSERVED_START_TIME")
    close_receipt = values["bridge-r16-control-close-after-failure.json"]
    need(close_receipt.get("success") is True and isinstance(close_receipt.get("output"), list) and len(close_receipt["output"]) == 1, "NORMAL_CLOSE_ORIGINAL_RECEIPT")
    values["normalCloseOriginal"] = close_receipt["output"][0]
    step = values["step01-materials.json"]
    need(step.get("status") == "PASS" and step.get("receiptCount") == 1 and not step.get("errors") and len(step.get("materials", [])) == 6, "STEP01_SIX_MATERIALS_REQUIRED")
    need(step.get("workspace", {}).get("workspaceId") == WORKSPACE and win(step["workspace"].get("caseRoot")) == win(CASE) and win(step["workspace"].get("publishRoot")) == win(ntpath.join(OUTPUT, "正例", "02_Agent脱敏材料")), "STEP01_CURRENT_CASE_REQUIRED")
    product = step.get("product", {})
    need(product.get("mainPid") == PRODUCT_PID and product.get("startedUtc") == PRODUCT_STARTED and win(product.get("exe")) == win(ntpath.join(INSTALL, "runtime", "electron", "electron.exe")), "STEP01_PRODUCT_IDENTITY")
    materials = unique(step["materials"], lambda row: row.get("materialId"), "STEP01_DUPLICATE_MATERIAL")
    for row in materials.values():
        need(row.get("status") == "PASS" and row.get("sourceBytes") == row.get("receiptBytes") == row.get("storedBytes") and row.get("sourceSha256") == row.get("receiptSha256") == row.get("storedSha256") and SHA.fullmatch(str(row.get("sourceSha256"))), "STEP01_SOURCE_OR_STORAGE_DIFFERS")
        need(win(row.get("storedPath")).startswith(win(CASE) + "\\01_原始材料\\"), "STEP01_STORED_SOURCE_OUTSIDE_CURRENT_CASE")
    settled = values["step02-settled-originals.json"]
    need(settled.get("run") == RUN and settled.get("workspaceId") == WORKSPACE and settled.get("complete") is True and not settled.get("errors") and not settled.get("missing") and not settled.get("unboundRoutes"), "STEP02_COMPLETE_REQUIRED")
    parsed = unique(settled.get("materials"), lambda row: row.get("materialId"), "STEP02_DUPLICATE_MATERIAL")
    need(set(parsed) == set(materials), "STEP02_SIX_SAME_MATERIALS")
    for item in parsed.values():
        need(len(item.get("routes", [])) == 1 and item["routes"][0].get("status") == "succeeded" and item["routes"][0].get("errorCode") is None, "STEP02_ROUTE_NOT_SUCCEEDED")
    proof, audit = values["step03-current-scan-valid.json"], values["step03-current-scan-audit.json"]
    need(proof.get("run") == RUN and proof.get("workspaceId") == WORKSPACE and proof.get("status") == "CURRENT_SCAN_VALID" and proof.get("valid") is True and SHA.fullmatch(str(proof.get("scanContainerSha256"))), "CURRENT_SCAN_PROOF_REQUIRED")
    need(audit.get("run") == RUN and audit.get("workspaceId") == WORKSPACE and audit.get("mode") == "strict-r16" and audit.get("status") == "FACTS_ONLY" and audit.get("admissionAllowed") is True and audit.get("step3Pass") is False and audit.get("currentScanProof") == proof, "SCAN_ADMISSION_IS_NOT_STEP03_PASS")
    bindings = unique(proof.get("sourceBindings"), lambda row: row.get("documentId"), "CURRENT_SCAN_SOURCE_BINDINGS")
    need(set(bindings) == set(materials), "CURRENT_SCAN_SIX_SOURCES_REQUIRED")
    refs = proof.get("evidenceRefs", {})
    need(refs.get("workspaceId") == WORKSPACE and refs.get("scan", {}).get("path") == refs.get("resolve", {}).get("path"), "CURRENT_SCAN_REFERENCE_BINDING")
    for key in ["scan", "resolve", "parsedSources", "step01"]:
        ref = refs.get(key, {})
        file = root / ntpath.basename(str(ref.get("path", "")))
        need(file.is_file() and not file.is_symlink() and digest(file.read_bytes()) == ref.get("sha256"), "CURRENT_SCAN_EVIDENCE_SHA256:" + key)
    preflight = values["preflight-binding.json"]
    need(preflight.get("run") == RUN and preflight.get("round") == ROUND and preflight.get("status") == "PREFLIGHT_PASS_NO_PRODUCT_START" and preflight.get("frozenDirectoryCount") == 86 and len(preflight.get("frozenDirectories", [])) == 86, "PREFLIGHT86_REQUIRED")
    prior_path = root.parent / "full15-20261116-01" / "protection-before-case.json"
    need(prior_path.is_file() and not prior_path.is_symlink(), "ORIGINAL_R15_PROTECTION_REQUIRED")
    prior = json_bytes(prior_path.read_bytes(), "original-r15-protection")
    need(prior.get("run") == "full15-20261116-01" and prior.get("status") == "R15_CLOSED_BEFORE_CASE_CAPTURED", "ORIGINAL_R15_PROTECTION_BINDING")
    values["original-r15-protection"] = prior
    return raw, values, materials


def verify(collection_root, host_root, result_name="result.json"):
    collection_root, host_root = Path(collection_root).resolve(), Path(host_root).resolve()
    raw, host, materials = host_inputs(host_root)
    result = json_bytes((collection_root / result_name).read_bytes(), "result")
    need(result.get("run") == RUN and result.get("round") == ROUND, "COLLECTION_RESULT_ROUND")
    need(result.get("status") == "COLLECTED_STOPPED_R16_EVIDENCE" and result.get("businessReplayed") is False and result.get("productStarted") is False and result.get("steps") == STEPS, "COLLECTION_RESULT_STOP_BOUNDARY")
    filename = ntpath.basename(str(result.get("path", "")))
    need(filename.endswith(".zip") and "/" not in filename and "\\" not in filename, "ZIP_NAME_REQUIRED")
    archive = collection_root / filename
    need(archive.is_file() and not archive.is_symlink() and archive.stat().st_size == result.get("bytes"), "ZIP_SIZE_DIFFERS")
    need(SHA.fullmatch(str(result.get("sha256"))) and sha_file(archive) == result["sha256"], "ZIP_SHA256_DIFFERS")
    with zipfile.ZipFile(archive) as z:
        seen = {}
        for info in z.infolist():
            key = member(info.filename, info.is_dir())
            need(key not in seen, "ZIP_DUPLICATE_OR_CASE_COLLISION")
            need(not stat.S_ISLNK(info.external_attr >> 16) and not (info.flag_bits & 1), "ZIP_SYMLINK_OR_ENCRYPTION")
            need(info.compress_type in [zipfile.ZIP_STORED, zipfile.ZIP_DEFLATED] and info.file_size <= 536870912, "ZIP_MEMBER_LIMIT")
            seen[key] = info
        need(sum(item.file_size for item in seen.values()) <= 2147483648, "ZIP_TOTAL_LIMIT")
        try:
            need(z.testzip() is None, "ZIP_CRC_FAILED")
        except (zipfile.BadZipFile, RuntimeError, EOFError):
            raise VerificationError("ZIP_CRC_FAILED") from None
        def metadata(name):
            need(name in seen, "ZIP_METADATA_REQUIRED:" + name)
            need(not seen[name].is_dir() and seen[name].file_size <= 16777216, "ZIP_METADATA_SIZE_LIMIT")
            value = z.read(seen[name])
            local = collection_root / name
            if local.is_file():
                need(not local.is_symlink() and local.read_bytes() == value, "LOCAL_METADATA_DIFFERS:" + name)
            return json_bytes(value, name)
        manifest, protection, binding = [metadata(name) for name in ["collection-manifest.json", "protection-after-stop.json", "closeout-binding.json"]]
        for record in [manifest, protection, binding]:
            need(record.get("run") == RUN and record.get("round") == ROUND, "METADATA_CURRENT_ROUND")
        need(manifest.get("workspaceId") == WORKSPACE and manifest.get("steps") == STEPS and manifest.get("businessReplayed") is False and manifest.get("oldCasesCopied") is False and manifest.get("recoveredMappingAbsent") is True and manifest.get("sourceFilesNotMoved") is True, "MANIFEST_PRESERVATION_BOUNDARY")
        need(binding.get("workspaceId") == WORKSPACE and win(binding.get("runDir")) == win(RUN_DIR) and win(binding.get("caseRoot")) == win(CASE) and win(binding.get("outputRoot")) == win(OUTPUT) and win(binding.get("install")) == win(INSTALL), "CLOSEOUT_CURRENT_ROOT_BINDING")
        sources = unique(manifest.get("sources"), lambda row: member(row.get("archivePath")), "SOURCE_DUPLICATE_OR_UNSAFE")
        directories = unique(manifest.get("directories", []), lambda row: member(row.get("archivePath"), True), "DIRECTORY_DUPLICATE_OR_UNSAFE")
        need(set(seen) == set(sources) | set(directories) | METADATA, "ZIP_EXACT_MEMBER_SET_DIFFERS")
        need(not set(sources).intersection(directories), "ZIP_FILE_DIRECTORY_COLLISION")
        root_map = {"runtime": RUN_DIR, "new-case-after-normal-close": CASE, "output": OUTPUT}
        for key, row in {**sources, **directories}.items():
            value = row["archivePath"]
            need(seen[key].filename == value, "ZIP_PATH_CASE_DIFFERS")
            prefix, separator, relative = value.rstrip("/").partition("/")
            need(prefix in root_map and (separator or key in directories) and win(row.get("source")) == win(ntpath.join(root_map[prefix], *relative.split("/"))), "SOURCE_NOT_CURRENT_RUN_OR_CASE")
            need(prefix != "runtime" or not relative.casefold().startswith("closeout-20261116-01"), "COLLECTOR_OUTPUT_RECURSION_FORBIDDEN")
            if key in directories:
                need(seen[key].is_dir() and seen[key].file_size == 0, "DECLARED_EMPTY_DIRECTORY_MISSING")
                continue
            need(not seen[key].is_dir() and row.get("stable") is True, "SOURCE_NOT_STABLE")
            before, copied, after = [row.get(name) for name in ["before", "copied", "after"]]
            need(isinstance(before, dict) and before == copied == after and type(before.get("bytes")) is int and SHA.fullmatch(str(before.get("sha256"))), "SOURCE_BEFORE_AFTER_DIFFERS")
            with z.open(seen[key]) as stream:
                hasher, count = hashlib.sha256(), 0
                for block in iter(lambda: stream.read(1024 * 1024), b""):
                    hasher.update(block)
                    count += len(block)
            need(count == before["bytes"] and hasher.hexdigest() == before["sha256"], "MEMBER_SIZE_OR_SHA256_DIFFERS:" + value)
            if prefix == "runtime" and relative.casefold() in {name.casefold() for name in raw}:
                name = next(name for name in raw if name.casefold() == relative.casefold())
                need(z.read(seen[key]) == raw[name], "HOST_RUNTIME_ORIGINAL_DIFFERS:" + name)
        for row in materials.values():
            relative = ntpath.relpath(row["storedPath"], CASE).replace("\\", "/")
            key = member("new-case-after-normal-close/" + relative)
            need(key in sources and sources[key]["before"]["bytes"] == row["storedBytes"] and sources[key]["before"]["sha256"] == row["storedSha256"], "SIX_ORIGINALS_MISSING_OR_CHANGED")
        scan_sha = host["step03-current-scan-valid.json"]["scanContainerSha256"]
        scan_rows = [row for key, row in sources.items() if key.startswith("new-case-after-normal-close/") and "/state-v2/scan/" in key and row["before"]["sha256"] == scan_sha]
        need(len(scan_rows) >= 1, "ACTIVE_SCAN_CONTAINER_NOT_IN_SNAPSHOT")
        verify_protection(protection, host["preflight-binding.json"], binding, materials, host["original-r15-protection"])
        close_copy = dict(protection["normalClose"])
        close_digest = close_copy.pop("sourceReceiptSha256", None)
        need(close_copy == host["normalCloseOriginal"] and close_digest == digest(raw["bridge-r16-control-close-after-failure.json"]), "NORMAL_CLOSE_ARCHIVE_RECEIPT_DIFFERS")
    legacy_pins = host["original-r15-protection"]["oldPinnedFiles"]
    legacy_size_coverage = {"files": len(legacy_pins), "sha256ComparedToOriginal": len(legacy_pins), "originalSizeBaselinesRecorded": sum("bytes" in row for row in legacy_pins), "currentSizesObserved": [{"path": row["path"], "bytes": row["bytes"]} for row in protection["oldPinnedFiles"]]}
    return {"status": "PASS", "run": RUN, "round": ROUND, "workspaceId": WORKSPACE, "archiveBytes": result["bytes"], "archiveSha256": result["sha256"], "members": len(seen), "crc": "PASS", "exactMemberSet": "PASS", "allMemberSha256": "PASS", "sourceSnapshotsStable": True, "oldDirectories": 86, "legacyOldPinCoverage": legacy_size_coverage, "recoveredPlaintextInArchive": False, "step3Pass": False, "businessResult": "FAIL", "steps": [{"step": i + 1, "status": value} for i, value in enumerate(STEPS)], "hostOriginals": {name: digest(value) for name, value in raw.items()}, "verificationEnvironment": "HOST_PYTHON_METADATA_ONLY", "guestContextEvidence": "RECORDED_ORDINARY_PS51_STA_CHECKED", "guestExecutionPerformedByVerifier": False, "limits": "Archive/protection verification only; legacy four-pin sizes are observed, and compared only where the original baseline recorded a size. No further business, guest execution or acceptance implied."}


def verify_protection(protection, preflight, binding, materials, prior):
    need(protection.get("workspaceId") == WORKSPACE and protection.get("processes") == [] and protection.get("forbiddenBusinessEvidence") == [] and protection.get("recoveredMappingAbsent") is True and protection.get("steps") == STEPS, "PROTECTION_STOP_BOUNDARY")
    need(protection.get("oldCasesNotCopied") is True and protection.get("sourceFilesNotMoved") is True and protection.get("caseContentCopied") is True and protection.get("step09Executed") is False and protection.get("step10Executed") is False and protection.get("round17Started") is False, "PROTECTION_PRESERVATION_BOUNDARY")
    network = protection.get("network")
    need(isinstance(network, list) and network and all(row.get("Status") == "Disconnected" for row in network), "PHYSICAL_OFFLINE_REQUIRED")
    frozen = unique(preflight["frozenDirectories"], lambda row: win(row.get("path")), "PREFLIGHT_DUPLICATE_DIRECTORY")
    current = unique(protection.get("directories"), lambda row: win(row.get("path")), "PROTECTION_DUPLICATE_DIRECTORY")
    need(set(frozen) == set(current), "FROZEN86_DIRECTORY_SET_CHANGED")
    for key, baseline in frozen.items():
        row = current[key]
        need(row.get("idMatch") is True and row.get("sddlMatch") is True and directory_id(row.get("id")) == directory_id(baseline.get("id")) and row.get("sddl") == baseline.get("sddl"), "FROZEN_DIRECTORY_ID_OR_SDDL_CHANGED")
    expected_pins = unique(preflight.get("criticalPins"), lambda row: row.get("path"), "ORIGINAL_PRODUCT_PINS_INVALID")
    actual_pins = unique(protection.get("criticalPins"), lambda row: row.get("path"), "CURRENT_PRODUCT_PINS_INVALID")
    need(len(expected_pins) == 5 and set(expected_pins) == set(actual_pins), "FIVE_PRODUCT_PINS_REQUIRED")
    for key, expected in expected_pins.items():
        actual = actual_pins[key]
        need(actual.get("match") is True and actual.get("bytes") == expected.get("bytes") and actual.get("sha256") == expected.get("sha256"), "DEPLOYED_PRODUCT_PIN_CHANGED")
    old = protection.get("oldPinnedFiles")
    need(isinstance(old, list) and len(old) == 4 and all(row.get("match") is True and row.get("sha256") == row.get("expectedSha256") and SHA.fullmatch(str(row.get("sha256"))) for row in old), "OLD_FOUR_PINS_CHANGED")
    evidence = protection.get("protectedEvidenceFiles")
    need(isinstance(evidence, list) and len(evidence) == 7 and all(row.get("match") is True and row.get("sha256") == row.get("expectedSha256") and SHA.fullmatch(str(row.get("sha256"))) for row in evidence), "OLD_SEVEN_EVIDENCE_FILES_CHANGED")
    for field in ["oldPinnedFiles", "protectedEvidenceFiles"]:
        expected_rows = unique(prior.get(field), lambda row: win(row.get("path")), "ORIGINAL_R15_PINS_INVALID")
        actual_rows = unique(protection[field], lambda row: win(row.get("path")), "CURRENT_OLD_PINS_DUPLICATE")
        need(set(expected_rows) == set(actual_rows), "OLD_FILE_SET_DIFFERS_FROM_ORIGINAL_R15")
        for key, expected in expected_rows.items():
            actual = actual_rows[key]
            need(actual.get("sha256") == expected.get("sha256"), "OLD_BYTES_DIFFER_FROM_ORIGINAL_R15")
            if field == "oldPinnedFiles" and "bytes" not in expected:
                # The immutable R15 four-pin schema recorded SHA only. Missing is not a null size.
                need(type(actual.get("bytes")) is int and actual["bytes"] > 0, "CURRENT_LEGACY_PIN_SIZE_REQUIRED")
            else:
                need(type(expected.get("bytes")) is int and actual.get("bytes") == expected["bytes"], "OLD_BYTES_DIFFER_FROM_ORIGINAL_R15")
    cases = protection.get("preservedCases")
    need(isinstance(cases, list) and len(cases) == 2 and sorted(row.get("actualFiles") for row in cases) == [13, 31], "OLD_CASES_COVERAGE_CHANGED")
    for row in cases:
        need(row.get("pass") is True and row.get("expectedFiles") == row.get("actualFiles") == len(row.get("files", [])) and all(file.get("match") is True for file in row["files"]), "OLD_CASE_BYTES_CHANGED")
    expected_cases = unique(prior.get("preservedCases"), lambda row: win(row.get("source")), "ORIGINAL_PRESERVED_CASES_INVALID")
    actual_cases = unique(cases, lambda row: win(row.get("source")), "CURRENT_PRESERVED_CASES_INVALID")
    need(set(expected_cases) == set(actual_cases), "PRESERVED_OLD_CASE_SET_CHANGED")
    for key, expected in expected_cases.items():
        expected_files = unique(expected.get("files"), lambda row: member(row.get("relativePath")), "ORIGINAL_PRESERVED_CASE_FILES_INVALID")
        actual_files = unique(actual_cases[key].get("files"), lambda row: member(row.get("relativePath")), "CURRENT_PRESERVED_CASE_FILES_INVALID")
        need(set(expected_files) == set(actual_files), "PRESERVED_OLD_CASE_MEMBERSHIP_CHANGED")
        for name, expected_file in expected_files.items():
            actual = actual_files[name]
            need(actual.get("sha256") == expected_file.get("sha256") and actual.get("bytes") == expected_file.get("bytes"), "PRESERVED_OLD_CASE_FILE_CHANGED")
    close = protection.get("normalClose", {})
    need(close.get("status") == "CLOSED" and close.get("remaining") == [] and close.get("forceUsed") is False and close.get("normalCloseRequested") is True and close.get("before", {}).get("pid") == PRODUCT_PID and binding.get("product", {}).get("startedUtc") == PRODUCT_STARTED and win(close["before"].get("path")) == win(ntpath.join(INSTALL, "runtime", "electron", "electron.exe")), "NORMAL_CLOSE_IDENTITY_REQUIRED")
    policy = protection.get("executionPolicy", {})
    need(policy.get("identity") == "DESKTOP-NTBK127\\小李" and policy.get("session") == 1 and policy.get("elevated") is False and str(policy.get("psVersion", "")).startswith("5.1.") and policy.get("apartment") == "STA" and policy.get("effective") == "Restricted" and policy.get("processEnvironment") in [None, ""], "ORDINARY_PS51_STA_POLICY_REQUIRED")
    policies = policy.get("scopes", [])
    command = str(policy.get("commandLine", "")).casefold()
    need(len(policies) == 5 and {row.get("scope") for row in policies} == {"MachinePolicy", "UserPolicy", "Process", "CurrentUser", "LocalMachine"} and all(row.get("policy") == "Undefined" for row in policies) and policy.get("noBypass") is True and "bypass" not in command and "c:\\windows\\system32\\windowspowershell\\v1.0\\powershell.exe" in command and all(flag in command for flag in ["-noprofile", "-noninteractive", "-sta", "-windowstyle hidden", "-encodedcommand"]), "ORIGINAL_POLICY_FLAGS_REQUIRED")
    sources = unique(protection.get("sourceMaterials"), lambda row: win(row.get("storedPath")), "SOURCE_MATERIALS_DUPLICATE")
    need(set(sources) == {win(row["storedPath"]) for row in materials.values()}, "SOURCE_SIX_COVERAGE")
    for expected in materials.values():
        row = sources[win(expected["storedPath"])]
        need(win(row.get("sourcePath")) == win(expected["sourcePath"]) and row.get("match") is True and row.get("expectedSha256") == expected["sourceSha256"] and row.get("expectedBytes") == expected["sourceBytes"] and row.get("source") == row.get("stored") == {"bytes": expected["sourceBytes"], "sha256": expected["sourceSha256"]}, "SIX_SOURCE_MATERIALS_CHANGED")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("collection_root", type=Path)
    parser.add_argument("--host-root", type=Path, required=True)
    parser.add_argument("--result", default="result.json")
    parser.add_argument("--out", type=Path)
    args = parser.parse_args()
    try:
        result = verify(args.collection_root, args.host_root, args.result)
    except (VerificationError, OSError, ValueError, zipfile.BadZipFile) as error:
        print(json.dumps({"status": "FAIL", "run": RUN, "error": str(error)}, ensure_ascii=False))
        return 1
    text = json.dumps(result, ensure_ascii=False, indent=2) + "\n"
    if args.out:
        with args.out.open("x", encoding="utf-8") as stream:
            stream.write(text)
    print(text, end="")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
