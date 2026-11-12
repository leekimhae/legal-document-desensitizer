"""Read ZIP members in memory; emit metadata only. Never start the product.

Independent stdlib checks derived from R2 6e9975e6 signature_v2.py,
sensitive/signature.py and sensitive/audit.py. No package imports, extraction,
re-signing, repair, recovery, decryption, or writes to the input archive.
"""
import hashlib
import json
import pathlib
import re
import sys
import uuid
import zipfile

sys.stdout.reconfigure(encoding="utf-8")
BASE = pathlib.Path(__file__).resolve().parent.parent
REPO = BASE.parents[3]
WORKSPACE = "36f12f6c-caab-43a4-afe8-70a4ab965483"
RELEASE = "e4464c6c-8601-4a68-a554-bbda9b676e8c"
SIGNATURE_FIELDS = {
    "recordVersion", "releaseId", "manifestDigest", "reviewer", "ruleSetVersion",
    "policyVersion", "reportDigest", "reportDocumentCount", "reportRefusedCount",
    "materialCount", "materialRoot", "signedAt", "correlationId", "recordDigest",
    "workspaceId", "epochId", "headDigest", "sourcePlanDigest",
}
AUDIT_FIELDS = {
    "entryVersion", "caseId", "actor", "action", "outcome", "occurredAt",
    "correlationId", "objectId", "categoryId", "recordCount", "redactedCount",
    "redactionLabels", "entryDigest",
}
HEX64 = re.compile(r"[a-f0-9]{64}")
TIME = re.compile(r"\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?Z")
IDENTIFIER = re.compile(r"[A-Za-z0-9._-]{1,64}")


def canonical(value):
    return json.dumps(value, ensure_ascii=False, sort_keys=True,
                      separators=(",", ":")).encode("utf-8")


def sha(raw):
    return hashlib.sha256(raw).hexdigest()


def unique(pairs):
    out = {}
    for key, value in pairs:
        if key in out:
            raise ValueError("duplicate JSON key")
        out[key] = value
    return out


def jsonl(raw):
    assert type(raw) is bytes and raw and raw.endswith(b"\n")
    lines = raw.decode("utf-8").splitlines()
    assert all(line.strip() for line in lines)
    return [json.loads(line, object_pairs_hook=unique) for line in lines]


def fingerprint(row, field):
    body = {key: value for key, value in row.items() if key != field}
    whole = sha(canonical(body))
    assert row[field] == whole[:32]
    return {"algorithm": "sha256-first-32-hex", "excludedField": field,
            "canonicalBodyBytes": len(canonical(body)), "fullSha256": whole,
            "storedDigest": row[field]}


def checked_signature(row):
    assert type(row) is dict and set(row) == SIGNATURE_FIELDS
    for key, value in row.items():
        if key in ("reportDocumentCount", "reportRefusedCount", "materialCount"):
            assert type(value) is int and value >= 0
        else:
            assert type(value) is str
    assert row["recordVersion"] == "release-signature-v2"
    assert row["ruleSetVersion"] == "sensitive-rules-v4"
    assert row["policyVersion"] == "sensitive-policy-v2"
    assert row["reportRefusedCount"] == 0 and 2 <= row["materialCount"] <= 512
    release_id = uuid.UUID(row["releaseId"])
    assert str(release_id) == row["releaseId"] and release_id.version == 4
    for field in ("workspaceId", "epochId"):
        assert str(uuid.UUID(row[field])) == row[field]
    for field in ("manifestDigest", "reportDigest", "materialRoot", "headDigest", "sourcePlanDigest"):
        assert HEX64.fullmatch(row[field])
    assert IDENTIFIER.fullmatch(row["reviewer"])
    assert IDENTIFIER.fullmatch(row["correlationId"])
    assert TIME.fullmatch(row["signedAt"])
    # The actual identifiers above are short UUID / fixed reviewer identifiers;
    # no redaction markers, absolute paths or free prose occur in this record.
    assert row["reviewer"] == "WB08-test-001"
    return fingerprint(row, "recordDigest")


def checked_audit(row):
    assert type(row) is dict and set(row) == AUDIT_FIELDS
    assert row["entryVersion"] == "audit-entry-v1"
    assert row["caseId"] == WORKSPACE and IDENTIFIER.fullmatch(row["caseId"])
    assert row["actor"] == "WB08-test-001" and IDENTIFIER.fullmatch(row["actor"])
    assert row["action"] == "mapping-recovered" and row["outcome"] == "succeeded"
    assert TIME.fullmatch(row["occurredAt"])
    assert IDENTIFIER.fullmatch(row["correlationId"])
    assert row["objectId"] is None and row["categoryId"] is None
    for key in ("recordCount", "redactedCount"):
        assert type(row[key]) is int and 0 <= row[key] <= 100_000
    assert row["recordCount"] == 4 and row["redactedCount"] == 0
    assert row["redactionLabels"] == []
    return fingerprint(row, "entryDigest")


def rejected(call):
    try:
        call()
    except (AssertionError, ValueError, TypeError):
        return True
    raise AssertionError("negative control unexpectedly accepted")


pins = json.loads((BASE / "algorithm-source-bindings.json").read_text(encoding="utf-8-sig"))
pins += json.loads((BASE / "algorithm-source-bindings-additional.json").read_text(encoding="utf-8-sig"))
pins += json.loads((BASE / "algorithm-source-bindings-v2.json").read_text(encoding="utf-8-sig"))
required_sources = (
    "python-core/desensitizer_core/publish/signature_v2.py",
    "python-core/desensitizer_core/publish/publication_v2.py",
    "python-core/desensitizer_core/sensitive/signature.py",
    "python-core/desensitizer_core/sensitive/audit.py",
    "python-core/desensitizer_core/sensitive/categories.py",
    "desktop/electron/release/publication-generation-store.ts",
    "desktop/shared/activation-contract.ts",
)
source_checks = []
for rel in required_sources:
    pin = next(row for row in pins if row["relative"] == rel)
    actual = sha((REPO / rel).read_bytes())
    assert pin["installedSourceGit"] == "6e9975e6"
    assert actual == pin["installedSourceSha256"] == pin["workingRawSha256"]
    source_checks.append({"path": rel, "installedSourceGit": "6e9975e6", "rawSha256": actual})

archive = BASE / "original-return.zip"
before = archive.read_bytes()
assert len(before) == 89469 and sha(before) == "21992ce83d3010652cf33fb136c8554dbc6cf3ef56bb06200572fea39dc10a6a"
with zipfile.ZipFile(archive, metadata_encoding="gbk") as z:
    files = [i for i in z.infolist() if not i.is_dir()]
    def member(suffix):
        matches = [i for i in files if i.filename.endswith(suffix)]
        assert len(matches) == 1
        return matches[0].filename, z.read(matches[0])
    sign_name, sign_raw = member("/04_审计与恢复/release-signatures.jsonl")
    audit_name, audit_raw = member("/04_审计与恢复/audit-log.jsonl")
    _, storage_raw = member("/storage-format.v2.json")
    storage = json.loads(storage_raw, object_pairs_hook=unique)
    assert len(sign_raw) == 954 and sha(sign_raw) == "5e765385a7977d2c9d210720058f879d47c09cb420b631e6ac9126c11ec7a763"
    assert len(audit_raw) == 418 and sha(audit_raw) == "8d350154db0e392dcd538b2efa946ecd848b628a06c2a73ba17e4e4e3bf41fed"
    signatures, audit_rows = jsonl(sign_raw), jsonl(audit_raw)
    assert len(signatures) == len(audit_rows) == 1
    signature, audit = signatures[0], audit_rows[0]
    signature_fp, audit_fp = checked_signature(signature), checked_audit(audit)
    assert signature["workspaceId"] == storage["workspaceId"] == WORKSPACE
    assert signature["releaseId"] == RELEASE
    assert signature["manifestDigest"] == "3958b81dea0190b4e76ca516d9951fd9d33755537bf482fcb3764ae4c98d10f2"
    assert signature["reportDigest"] == "ae18ca063e2be565d82c6915f770b7e19416e116286ae8c9b9822db4652b7824"
    ui_signature = json.loads((BASE.parent / "receipt.json").read_text(encoding="utf-8-sig"))["signature"]
    ui_mapping = json.loads((BASE.parent / "mapping-receipt.json").read_text(encoding="utf-8-sig"))["auditUi"]
    assert signature["reviewer"] == ui_signature["reviewer"]
    assert signature["recordDigest"] == ui_signature["displayedRecordDigest"]
    assert ui_mapping["total"] == ui_mapping["displayed"] == len(audit_rows)
    for key in ("occurredAt", "actor", "action", "outcome", "recordCount"):
        assert audit[key] == ui_mapping[key]

prior_path = BASE / "controls/baseline-c1c30fb2/previous-return.zip"
with zipfile.ZipFile(prior_path, metadata_encoding="gbk") as z:
    prior_names = [i.filename for i in z.infolist() if not i.is_dir()]
    pub_names = [name for name in prior_names if name.endswith("/02_Agent脱敏材料/publication-format.v2.json")]
    assert len(pub_names) == 1
    prior_pub_raw = z.read(pub_names[0])
    prior_pub = json.loads(prior_pub_raw, object_pairs_hook=unique)
    # The initial prior return carried an unrelated publication anchor. Reject
    # that anchor as this signature's baseline instead of merging the roots.
    unrelated_prior_anchor = {
        "workspaceId": prior_pub["workspaceId"], "epochId": prior_pub["epochId"],
        "rawSha256": sha(prior_pub_raw),
        "matchesThisSignature": prior_pub["workspaceId"] == signature["workspaceId"] and prior_pub["epochId"] == signature["epochId"],
    }
    assert unrelated_prior_anchor["matchesThisSignature"] is False
    prior_ledger_present = any(name.endswith("/release-signatures.jsonl") for name in prior_names)
    prior_audit_present = any(name.endswith("/audit-log.jsonl") for name in prior_names)

previous_publication_path = BASE / "controls/baseline-c1c30fb2/previous-publication.zip"
previous_publication_raw = previous_publication_path.read_bytes()
assert len(previous_publication_raw) == 7655
assert sha(previous_publication_raw) == "ca702289c404f2dca84343e10cad70a4d5b81e4395e50e3f4ea68aaccc90bd64"
with zipfile.ZipFile(previous_publication_path, metadata_encoding="gbk") as z:
    names = [i.filename for i in z.infolist() if not i.is_dir()]
    prefix = "02_Agent脱敏材料/"
    def load_canonical(name):
        raw = z.read(name)
        value = json.loads(raw, object_pairs_hook=unique)
        assert canonical(value) == raw
        return raw, value
    format_raw, publication_format = load_canonical(prefix + "publication-format.v2.json")
    assert set(publication_format) == {"schemaVersion", "protocol", "workspaceId", "epochId", "rootRole", "resourceKeys"}
    assert publication_format["schemaVersion"] == 2
    assert publication_format["protocol"] == "wb05-activation-v2"
    assert publication_format["rootRole"] == "publication" and publication_format["resourceKeys"] == ["publication"]
    assert publication_format["workspaceId"] == WORKSPACE and publication_format["epochId"] == signature["epochId"]
    genesis = sha(("WB05-GENESIS\n" + sha(format_raw) + "\npublication").encode("utf-8"))
    successors = [name for name in names if "/activation-v2/successors/" in name]
    assert successors == [prefix + "activation-v2/successors/next-" + genesis + ".json"]
    activation_raw, activation = load_canonical(successors[0])
    assert set(activation) == {"schemaVersion", "protocol", "workspaceId", "epochId", "resourceKey", "sequence", "predecessorDigest", "operationId", "tokenDigest", "requestDigest", "object"}
    assert activation["schemaVersion"] == 2 and activation["protocol"] == "wb05-activation-v2"
    assert activation["workspaceId"] == WORKSPACE and activation["epochId"] == signature["epochId"]
    assert activation["resourceKey"] == "publication" and type(activation["sequence"]) is int and activation["sequence"] == 1
    assert activation["predecessorDigest"] == genesis and sha(activation_raw) == signature["headDigest"]
    assert str(uuid.UUID(activation["operationId"])) == activation["operationId"]
    assert HEX64.fullmatch(activation["tokenDigest"]) and HEX64.fullmatch(activation["requestDigest"])
    obj = activation["object"]
    assert set(obj) == {"kind", "releaseId", "manifestSha256", "contentDigest", "entryCount", "byteCount", "sourcePlanDigest"}
    assert obj["kind"] == "publication" and obj["releaseId"] == RELEASE
    release_prefix = prefix + "versions/" + RELEASE + "/"
    manifest_raw, manifest = load_canonical(release_prefix + "manifest.json")
    assert set(manifest) == {"schemaVersion", "releaseVersion", "workspaceId", "epochId", "releaseId", "entries", "counts", "contentDigest", "provenance"}
    assert manifest["schemaVersion"] == 2 and manifest["releaseVersion"] == "wb05-publication-v2"
    assert manifest["workspaceId"] == WORKSPACE and manifest["epochId"] == signature["epochId"] and manifest["releaseId"] == RELEASE
    assert sha(manifest_raw) == obj["manifestSha256"] == signature["manifestDigest"]
    assert set(manifest["provenance"]) == {"sourcePlanDigest", "indexDigest", "reportDigest"}
    assert manifest["provenance"]["sourcePlanDigest"] == obj["sourcePlanDigest"] == signature["sourcePlanDigest"]
    entries = manifest["entries"]
    assert type(entries) is list and len(entries) == obj["entryCount"] == signature["materialCount"] == 3
    assert sha(canonical(entries)) == manifest["contentDigest"] == obj["contentDigest"] == signature["materialRoot"]
    paths = [row["path"] for row in entries]
    assert paths == sorted(set(paths), key=lambda path: path.encode("utf-8"))
    assert {"safety-report.json", "案件材料索引.md"}.issubset(paths)
    materials = []
    for entry in entries:
        assert set(entry) == {"path", "byteSize", "digest"}
        assert type(entry["byteSize"]) is int and 0 <= entry["byteSize"] <= 1048576
        assert HEX64.fullmatch(entry["digest"])
        assert entry["path"] in ("safety-report.json", "案件材料索引.md") or re.fullmatch(r"documents/[A-Za-z0-9._-]+\.md", entry["path"])
        name = release_prefix + entry["path"]
        assert names.count(name) == 1
        raw = z.read(name)
        assert len(raw) == entry["byteSize"] and sha(raw) == entry["digest"]
        materials.append({"path": entry["path"], "bytes": len(raw), "rawSha256": sha(raw)})
    total = sum(row["byteSize"] for row in entries)
    assert manifest["counts"] == {"entryCount": len(entries), "byteCount": total}
    assert total == obj["byteCount"] == 7150
    # provenance.indexDigest is the structured Agent index's semantic digest,
    # not the Markdown file's raw hash. The latter is independently covered by
    # the manifest material entry above; do not substitute the two quantities.
    index_markdown_raw_digest = sha(z.read(release_prefix + "案件材料索引.md"))
    report_raw = z.read(release_prefix + "safety-report.json")
    report = json.loads(report_raw, object_pairs_hook=unique)
    assert set(report) == {"schemaVersion", "publishVersion", "releaseId", "documents", "findings", "byKind", "byFamily", "stats", "reportDigest"}
    report_self_digest = sha(canonical({key: value for key, value in report.items() if key != "reportDigest"}))
    assert report_self_digest == report["reportDigest"] == manifest["provenance"]["reportDigest"] == signature["reportDigest"]
    assert report["releaseId"] == RELEASE
    stats = report["stats"]
    assert stats["converged"] is True
    assert type(stats["documentCount"]) is int and stats["documentCount"] == signature["reportDocumentCount"] == 1
    assert type(stats["refusedReferenceCount"]) is int and stats["refusedReferenceCount"] == signature["reportRefusedCount"] == 0
    publication_crosscheck = {
        "baselineGit": "c1c30fb2", "archiveBytes": len(previous_publication_raw), "archiveRawSha256": sha(previous_publication_raw),
        "formatBytes": len(format_raw), "formatRawSha256": sha(format_raw), "genesisDigest": genesis,
        "successorLinks": 1, "activationBytes": len(activation_raw), "activationRawSha256": sha(activation_raw),
        "signatureHeadDigestMatchesArchivedActivation": True,
        "manifestBytes": len(manifest_raw), "manifestRawSha256": sha(manifest_raw),
        "allThreeMaterialSizesAndRawHashesMatch": True, "materialByteTotal": total, "materials": materials,
        "reportRawSha256": sha(report_raw), "reportSemanticDigest": report_self_digest,
        "reportConverged": True, "reportDocumentCount": 1, "reportRefusedReferenceCount": 0,
        "sourcePlanDigestCrossReferencesMatch": True, "sourcePlanPreimageRecomputed": False,
        "structuredIndexDigestClaim": manifest["provenance"]["indexDigest"],
        "structuredIndexPreimageRecomputed": False, "indexMarkdownRawSha256": index_markdown_raw_digest,
        "currentTargetPublicationFilesystemRead": False, "nativeJournalIdentityElectionRerun": False,
    }

changed_signature = dict(signature, signedAt="2026-11-12T01:27:33.201Z")
changed_audit = dict(audit, occurredAt="2026-11-12T01:59:39.905587Z")
extra_field = dict(signature, previousDigest="0" * 64)
missing_field = dict(signature); missing_field.pop("headDigest")
bool_count = dict(signature, materialCount=True)
negative_controls = {
    "signatureSingleFieldChangeDetected": rejected(lambda: checked_signature(changed_signature)),
    "auditSingleFieldChangeDetected": rejected(lambda: checked_audit(changed_audit)),
    "signatureUnknownFieldDetected": rejected(lambda: checked_signature(extra_field)),
    "signatureMissingBindingFieldDetected": rejected(lambda: checked_signature(missing_field)),
    "boolIsNotMaterialCount": rejected(lambda: checked_signature(bool_count)),
    "duplicateJsonKeyDetected": rejected(lambda: jsonl(b'{"a":1,"a":2}\n')),
    "truncatedJsonlDetected": rejected(lambda: jsonl(sign_raw[:-1])),
}
assert archive.read_bytes() == before
result = {
    "schemaVersion": 1,
    "status": "PASS_SCOPED_SIGNATURE_AND_RECOVERY_AUDIT_METADATA_NOT_ACCEPTANCE",
    "method": "independent-stdlib-closed-schema-and-canonical-digest-recomputation",
    "sourceChecks": source_checks,
    "archive": {"bytes": len(before), "rawSha256": sha(before), "unchangedAfterRead": True,
                "legacyFilenameDecode": "gbk"},
    "signatureLedger": {"workspaceRelativePath": "04_审计与恢复/release-signatures.jsonl",
        "bytes": len(sign_raw), "rawSha256": sha(sign_raw), "records": 1,
        "newlineTerminated": True, "fieldCount": len(signature),
        "fieldNames": sorted(SIGNATURE_FIELDS), "record": signature,
        "fingerprint": signature_fp, "uiReviewerAndWhole32HexDigestMatch": True,
        "uniquenessKey": [signature[k] for k in ("workspaceId", "epochId", "headDigest")]},
    "recoveryAudit": {"workspaceRelativePath": "04_审计与恢复/audit-log.jsonl",
        "bytes": len(audit_raw), "rawSha256": sha(audit_raw), "records": 1,
        "newlineTerminated": True, "fieldCount": len(audit),
        "fieldNames": sorted(AUDIT_FIELDS), "record": audit,
        "fingerprint": audit_fp, "allSuppliedAuditUiFieldsMatch": True},
    "publicationBinding": {"workspaceId": signature["workspaceId"],
        "publicationEpochId": signature["epochId"], "caseStorageEpochId": storage["epochId"],
        "separatePublicationFormatBytes": len(format_raw), "separatePublicationFormatRawSha256": sha(format_raw),
        "separatePublicationFormatWorkspaceAndEpochMatch": True,
        "historicalPublicationOriginalsIndependentlyRehashed": True,
        "crosscheck": publication_crosscheck},
    "priorCaseCopy": {"rawSha256": sha(prior_path.read_bytes()),
        "signatureLedgerPresent": prior_ledger_present, "auditLogPresent": prior_audit_present,
        "embeddedPublicationAnchorRejectedAsUnrelated": unrelated_prior_anchor,
        "initialControlAssumption": "First run failed before result write because its prior-return embedded publication anchor was assumed to be the current case; corrected to reject it and use the separately preserved correct publication ZIP."},
    "controlCorrection": "Second run stopped before result write on an invalid assumption that provenance.indexDigest hashes Markdown bytes; raw Markdown is instead covered by its material digest. The structured index semantic digest preimage was not reconstructed.",
    "chainConclusion": "Both ledgers are individually fingerprinted records, not predecessor-hash chains. Signature headDigest binds a publication activation claim; it is not a prior-signature digest.",
    "negativeControls": negative_controls,
    "appOrWorkerStarted": False, "productModuleImported": False, "decryptionOrRecoveryPerformed": False,
    "gatesUpgraded": False,
    "limits": ["Self-consistency and returned-copy persistence do not authenticate the reviewer or make these unkeyed digests unforgeable.",
        "No original-machine NTFS identity/ACL or continuously observed clean process exit is proved by this manual ZIP copy.",
        "Current ZIP omits published output bytes. Its signature references match separately preserved c1c30fb2 publication originals; this is not a fresh read of current target-machine publication files.",
        "The archived one-link publication content chain was rehashed; native-held identity/journal election was not rerun. Source-plan digest cross-references match but source-plan and structured-index semantic digest preimages were not reconstructed.",
        "No authorization revocation rejection, expiry, version replacement, clean environment, G/full, formal/distribution/production or power-loss acceptance is claimed."]
}
out = BASE / "controls/signature-audit-result.json"
out.write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
print(json.dumps({"status": result["status"], "signatureFingerprint": signature_fp,
    "auditFingerprint": audit_fp, "signatureRows": 1, "auditRows": 1,
    "uiMatches": True, "archiveUnchanged": True,
    "separatePublicationFormatMatch": True, "unrelatedPriorReturnPublicationFormatRejected": unrelated_prior_anchor,
    "historicalPublicationCrosscheck": publication_crosscheck,
    "negativeControls": negative_controls}, ensure_ascii=False))
