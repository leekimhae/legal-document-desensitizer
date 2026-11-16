"""Synthetic archive/metadata tests only; no case body, guest, product or archive extraction."""
import copy
import importlib.util
import json
import ntpath
import tempfile
import unittest
import zipfile
import sys
from pathlib import Path

sys.dont_write_bytecode = True
SPEC = importlib.util.spec_from_file_location("r16_verifier", Path(__file__).with_name("verify-r16-evidence.py"))
V = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(V)


def raw_json(value):
    return (json.dumps(value, ensure_ascii=False, sort_keys=True) + "\n").encode("utf-8")


class Fixture:
    def __init__(self, test):
        self.temp = tempfile.TemporaryDirectory(prefix="r16-zip-synthetic-")
        test.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.host = self.root / V.RUN
        self.collection = self.root / "returned"
        self.host.mkdir()
        self.collection.mkdir()
        self.exe = ntpath.join(V.INSTALL, "runtime", "electron", "electron.exe")
        self.capture = b'{"kind":"synthetic current capture, no business body"}\n'
        self.scan = b'{"kind":"synthetic immutable scan container"}\n'
        self.originals = {}
        self.materials = []
        for number in range(6):
            material_id = "00000000-0000-4000-8000-" + str(number + 1).zfill(12)
            data = ("SYNTHETIC ORIGINAL " + str(number)).encode("ascii")
            stored = ntpath.join(V.CASE, "01_原始材料", "fixture", material_id + ".txt")
            self.originals[stored] = data
            self.materials.append(dict(materialId=material_id, status="PASS", name=str(number)+".txt", sourcePath="C:\\SyntheticInputs\\"+str(number)+".txt", storedPath=stored, sourceBytes=len(data), receiptBytes=len(data), storedBytes=len(data), sourceSha256=V.digest(data), receiptSha256=V.digest(data), storedSha256=V.digest(data)))
        self.frozen = [dict(path="C:\\OldFrozen\\" + str(number), id="文件 ID 为 0x"+format(number+0xabc,"032x"), sddl="synthetic-sddl-"+str(number)) for number in range(86)]
        self.prior = {"run":"full15-20261116-01", "status":"R15_CLOSED_BEFORE_CASE_CAPTURED"}
        for field, count in [("oldPinnedFiles",4),("protectedEvidenceFiles",7)]:
            self.prior[field] = [dict(path="C:\\Prior\\"+field+str(i)+".json", bytes=i+1, sha256=V.digest((field+str(i)).encode()), expectedSha256=V.digest((field+str(i)).encode()), match=True) for i in range(count)]
        self.prior["preservedCases"] = []
        for case, count in enumerate([31,13]):
            files = [dict(relativePath="metadata/file-"+str(i)+".json", bytes=i+1, sha256=V.digest((str(case)+"-"+str(i)).encode()), match=True) for i in range(count)]
            self.prior["preservedCases"].append(dict(source="C:\\PriorCases\\"+str(case), expectedFiles=count, actualFiles=count, files=files, **{"pass":True}))
        self.step = dict(status="PASS", receiptCount=1, errors=[], workspace=dict(workspaceId=V.WORKSPACE, caseRoot=V.CASE, publishRoot=ntpath.join(V.OUTPUT,"正例","02_Agent脱敏材料")), product=dict(mainPid=V.PRODUCT_PID, startedUtc=V.PRODUCT_STARTED, exe=self.exe), materials=self.materials)
        self.settled = dict(run=V.RUN, workspaceId=V.WORKSPACE, complete=True, errors=[], missing=[], unboundRoutes=[], materials=[dict(materialId=row["materialId"], routes=[dict(status="succeeded", errorCode=None)]) for row in self.materials])
        self.proof = dict(run=V.RUN, workspaceId=V.WORKSPACE, status="CURRENT_SCAN_VALID", valid=True, scanContainerSha256=V.digest(self.scan), sourceBindings=[dict(documentId=row["materialId"],textLength=10,textSha256=row["sourceSha256"]) for row in self.materials])
        self.audit = dict(run=V.RUN, workspaceId=V.WORKSPACE, mode="strict-r16", status="FACTS_ONLY", admissionAllowed=True, step3Pass=False)
        self.preflight = dict(run=V.RUN, round=16, status="PREFLIGHT_PASS_NO_PRODUCT_START", frozenDirectoryCount=86, frozenDirectories=self.frozen)
        self.preflight["criticalPins"] = [dict(path="synthetic/product-"+str(i),bytes=i+1,sha256=V.digest(("product-"+str(i)).encode())) for i in range(5)]
        self.error = dict(run=V.RUN, round=16, status="FAIL", step=3, workspaceId=V.WORKSPACE, productPid=V.PRODUCT_PID, productStartedUtc=V.PRODUCT_STARTED, phase="READ_REVIEW_DATA_ON03_BEFORE_GROUPING", message="CONTROL_NOT_AVAILABLE synthetic fixture", finishedUtc="2026-11-16T09:48:46.6176121Z", **{field:False for field in ["groupGenerationSubmitted","resolveInvoked","step3Pass","steps4Through10Executed","nextRoundStarted","retryOrRelabelPerformed"]})
        self.error_receipt = dict(success=False, finished=self.error["finishedUtc"])
        self.close = dict(status="CLOSED", normalCloseRequested=True, forceUsed=False, remaining=[], before=dict(pid=V.PRODUCT_PID,path=self.exe))
        self.identity = dict(status="PASS",pid=V.PRODUCT_PID,session=1,expectedStartedUtc=V.PRODUCT_STARTED,force=False,path=self.exe,actualStartTime="/Date(1794821003561)/")
        self.policy = dict(effective="Restricted",scopes=[dict(scope=scope,policy="Undefined") for scope in ["MachinePolicy","UserPolicy","Process","CurrentUser","LocalMachine"]],processEnvironment=None,psVersion="5.1.26100.9818",apartment="STA",identity="DESKTOP-NTBK127\\小李",session=1,elevated=False,commandLine='"C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe" -NoProfile -NonInteractive -STA -WindowStyle Hidden -EncodedCommand SYNTHETIC',noBypass=True)
        source_materials = [dict(sourcePath=row["sourcePath"],storedPath=row["storedPath"],expectedSha256=row["sourceSha256"],expectedBytes=row["sourceBytes"],source=dict(bytes=row["sourceBytes"],sha256=row["sourceSha256"]),stored=dict(bytes=row["storedBytes"],sha256=row["storedSha256"]),match=True) for row in self.materials]
        self.protection = dict(run=V.RUN,round=16,workspaceId=V.WORKSPACE,processes=[],network=[dict(Name="Ethernet0",Status="Disconnected")],executionPolicy=self.policy,sourceMaterials=source_materials,directories=[dict(row,expectedId=row["id"],expectedSddl=row["sddl"],idMatch=True,sddlMatch=True) for row in self.frozen],oldPinnedFiles=copy.deepcopy(self.prior["oldPinnedFiles"]),protectedEvidenceFiles=copy.deepcopy(self.prior["protectedEvidenceFiles"]),preservedCases=copy.deepcopy(self.prior["preservedCases"]),forbiddenBusinessEvidence=[],recoveredMappingAbsent=True,steps=V.STEPS.copy())
        self.protection.update(criticalPins=[dict(row,match=True) for row in self.preflight["criticalPins"]],oldCasesNotCopied=True,sourceFilesNotMoved=True,caseContentCopied=True,step09Executed=False,step10Executed=False,round17Started=False)
        self.binding = dict(run=V.RUN,round=16,workspaceId=V.WORKSPACE,runDir=V.RUN_DIR,caseRoot=V.CASE,outputRoot=V.OUTPUT,install=V.INSTALL,product=dict(pid=V.PRODUCT_PID,startedUtc=V.PRODUCT_STARTED,path=self.exe))
        self.stdout = b'{"success":false,"fixture":true}\n'
        self.stderr = b""
        self.zip_overrides = {}
        self.extra_entries = []
        self.remove_entries = set()
        self.manifest_mutation = None
        self.source_override = None
        self.result_mutation = None
        self.payload_additions = {}
        self.directory_payloads = {}
        self.build()

    def build(self):
        raw = {"step01-materials.json":raw_json(self.step),"step02-settled-originals.json":raw_json(self.settled),"review-capture-fixture.json":self.capture,"preflight-binding.json":raw_json(self.preflight)}
        self.proof["evidenceRefs"] = dict(workspaceId=V.WORKSPACE)
        for key,name in [("scan","review-capture-fixture.json"),("resolve","review-capture-fixture.json"),("parsedSources","step02-settled-originals.json"),("step01","step01-materials.json")]:
            self.proof["evidenceRefs"][key] = dict(path="C:\\SyntheticHost\\"+name,sha256=V.digest(raw[name]))
        self.audit["currentScanProof"] = copy.deepcopy(self.proof)
        raw["step03-current-scan-valid.json"] = raw_json(self.proof)
        raw["step03-current-scan-audit.json"] = raw_json(self.audit)
        raw["first-error-bridge-receipt.json"] = raw_json(self.error_receipt)
        self.error["sourceReceiptSha256"] = V.digest(raw["first-error-bridge-receipt.json"])
        raw["first-error.json"] = raw_json(self.error)
        raw["first-error-runtime.stdout.txt"],raw["first-error-runtime.stderr.txt"] = self.stdout,self.stderr
        raw["normal-close-identity-check.json"] = raw_json(self.identity)
        raw["bridge-r16-control-close-after-failure.json"] = raw_json(dict(success=True,output=[self.close]))
        self.protection["normalClose"] = dict(self.close,sourceReceiptSha256=V.digest(raw["bridge-r16-control-close-after-failure.json"]))
        for name,data in raw.items():
            (self.host/name).write_bytes(data)
        prior_dir=self.root/"full15-20261116-01"
        prior_dir.mkdir(exist_ok=True)
        (prior_dir/"protection-before-case.json").write_bytes(raw_json(self.prior))
        payload={"runtime/"+name:data for name,data in raw.items()}
        for stored,data in self.originals.items():
            payload["new-case-after-normal-close/"+ntpath.relpath(stored,V.CASE).replace("\\","/")]=data
        payload["new-case-after-normal-close/04_审计与恢复/state-v2/scan/objects/fixture.json"]=self.scan
        payload.update(self.payload_additions)
        roots={"runtime":V.RUN_DIR,"new-case-after-normal-close":V.CASE,"output":V.OUTPUT}
        sources=[]
        for name,data in payload.items():
            prefix,relative=name.split("/",1)
            metadata=dict(bytes=len(data),sha256=V.digest(data))
            sources.append(dict(archivePath=name,source=ntpath.join(roots[prefix],*relative.split("/")),role=prefix,before=metadata.copy(),copied=metadata.copy(),after=metadata.copy(),stable=True))
        if self.source_override:
            self.source_override(sources)
        directories=[dict(archivePath=prefix+"/",source=source) for prefix,source in roots.items()]
        manifest=dict(run=V.RUN,round=16,workspaceId=V.WORKSPACE,sources=sources,directories=directories,steps=V.STEPS.copy(),businessReplayed=False,oldCasesCopied=False,recoveredMappingAbsent=True,sourceFilesNotMoved=True)
        if self.manifest_mutation:
            self.manifest_mutation(manifest)
        self.manifest=manifest
        self.archive=self.collection/"synthetic-r16.zip"
        with zipfile.ZipFile(self.archive,"w",compression=zipfile.ZIP_STORED) as archive:
            for row in directories:
                archive.writestr(row["archivePath"],self.directory_payloads.get(row["archivePath"],b""))
            for name,data in payload.items():
                if name not in self.remove_entries:
                    archive.writestr(name,self.zip_overrides.get(name,data))
            for name,data in self.extra_entries:
                archive.writestr(name,data)
            for name,value in [("collection-manifest.json",manifest),("protection-after-stop.json",self.protection),("closeout-binding.json",self.binding)]:
                archive.writestr(name,raw_json(value))
        self.result=dict(status="COLLECTED_STOPPED_R16_EVIDENCE",run=V.RUN,round=16,path=str(self.archive),bytes=self.archive.stat().st_size,sha256=V.sha_file(self.archive),steps=V.STEPS.copy(),businessReplayed=False,productStarted=False)
        if self.result_mutation:
            self.result_mutation(self.result)
        (self.collection/"result.json").write_bytes(raw_json(self.result))
        return self

    def verify(self):
        return V.verify(self.collection,self.host)


class VerifierTests(unittest.TestCase):
    def reject(self, fixture, code):
        fixture.build()
        with self.assertRaisesRegex(V.VerificationError,code):
            fixture.verify()

    def test_positive_archive_does_not_promote_scan_admission_or_step03(self):
        result=Fixture(self).verify()
        self.assertEqual(result["status"],"PASS")
        self.assertEqual(result["businessResult"],"FAIL")
        self.assertFalse(result["step3Pass"])
        self.assertEqual([row["status"] for row in result["steps"]],V.STEPS)
        self.assertTrue(result["sourceSnapshotsStable"])

    def test_zip_total_digest_and_size(self):
        for field,value,code in [("sha256","0"*64,"ZIP_SHA256"),("bytes",1,"ZIP_SIZE")]:
            with self.subTest(field=field):
                fixture=Fixture(self)
                fixture.result_mutation=lambda result,f=field,v=value:result.__setitem__(f,v)
                self.reject(fixture,code)

    def test_crc_rejects_damage_even_with_updated_outer_digest(self):
        fixture=Fixture(self)
        data=bytearray(fixture.archive.read_bytes())
        offset=data.index(b"SYNTHETIC ORIGINAL 0")
        data[offset]^=1
        fixture.archive.write_bytes(data)
        fixture.result["sha256"]=V.sha_file(fixture.archive)
        (fixture.collection/"result.json").write_bytes(raw_json(fixture.result))
        with self.assertRaisesRegex(V.VerificationError,"ZIP_CRC"):
            fixture.verify()

    def test_exact_zip_member_set(self):
        for extra in [True,False]:
            fixture=Fixture(self)
            if extra:
                fixture.extra_entries=[("runtime/unlisted.json",b"{}")]
            else:
                fixture.remove_entries={"runtime/step01-materials.json"}
            self.reject(fixture,"ZIP_EXACT_MEMBER_SET")

    def test_directory_entry_cannot_hide_payload_bytes(self):
        fixture=Fixture(self);fixture.directory_payloads["output/"]=b"HIDDEN SYNTHETIC PAYLOAD"
        self.reject(fixture,"DECLARED_EMPTY_DIRECTORY_MISSING")

    def test_collector_cannot_recursively_include_its_own_output_tree(self):
        fixture=Fixture(self)
        fixture.payload_additions["runtime/closeout-20261116-01/result.json"]=b"{}"
        self.reject(fixture,"COLLECTOR_OUTPUT_RECURSION_FORBIDDEN")

    def test_duplicate_case_collision_and_unsafe_paths(self):
        for name,code in [("runtime/STEP01-MATERIALS.JSON","COLLISION"),("../escape.json","UNSAFE_ZIP_PATH"),("runtime/recovered-mapping.json","FORBIDDEN"),("runtime/step03-initial-groups.intent.json","FORBIDDEN"),("runtime/step04-preview.intent.json","FORBIDDEN"),("new-case-after-normal-close/04_审计与恢复/state-v2/resolve/objects/x.json","RESOLVE_CONTENT")]:
            with self.subTest(name=name):
                fixture=Fixture(self);fixture.extra_entries=[(name,b"{}")]
                self.reject(fixture,code)

    def test_per_member_digest_is_independent_of_outer_sha(self):
        fixture=Fixture(self)
        fixture.zip_overrides["runtime/review-capture-fixture.json"]=b"changed same archive member"
        self.reject(fixture,"MEMBER_SIZE_OR_SHA256")

    def test_before_copied_after_all_must_match(self):
        for part in ["before","copied","after"]:
            fixture=Fixture(self)
            fixture.source_override=lambda rows,p=part:rows[0][p].__setitem__("sha256","0"*64)
            self.reject(fixture,"SOURCE_BEFORE_AFTER")

    def test_stability_claim_required(self):
        fixture=Fixture(self);fixture.source_override=lambda rows:rows[0].__setitem__("stable",False)
        self.reject(fixture,"SOURCE_NOT_STABLE")

    def test_old_case_content_path_is_not_a_current_source(self):
        fixture=Fixture(self)
        fixture.source_override=lambda rows:rows[-1].__setitem__("source","C:\\PriorCases\\old\\object.json")
        self.reject(fixture,"SOURCE_NOT_CURRENT_RUN_OR_CASE")

    def test_workspace_binding_must_be_current_uuid(self):
        fixture=Fixture(self);fixture.binding["workspaceId"]="00000000-0000-4000-8000-000000000099"
        self.reject(fixture,"CLOSEOUT_CURRENT_ROOT_BINDING")

    def test_six_originals_and_scan_container_required(self):
        fixture=Fixture(self)
        original_name=next(row["archivePath"] for row in fixture.manifest["sources"] if "/01_原始材料/" in row["archivePath"])
        fixture.remove_entries={original_name}
        self.reject(fixture,"ZIP_EXACT_MEMBER_SET")
        fixture=Fixture(self);fixture.proof["scanContainerSha256"]="0"*64
        self.reject(fixture,"ACTIVE_SCAN_CONTAINER")

    def test_changed_step01_storage_or_step02_route_fails(self):
        fixture=Fixture(self);fixture.step["materials"][0]["storedSha256"]="0"*64
        self.reject(fixture,"STEP01_SOURCE_OR_STORAGE")
        fixture=Fixture(self);fixture.settled["materials"][0]["routes"][0]["status"]="failed"
        self.reject(fixture,"STEP02_ROUTE_NOT_SUCCEEDED")

    def test_scan_admission_and_later_control_ready_do_not_make_step03_pass(self):
        fixture=Fixture(self);fixture.audit["step3Pass"]=True
        self.reject(fixture,"SCAN_ADMISSION_IS_NOT_STEP03_PASS")
        fixture=Fixture(self);fixture.protection["steps"][2]="PASS"
        self.reject(fixture,"PROTECTION_STOP_BOUNDARY")

    def test_error_receipt_and_original_streams_are_retained(self):
        fixture=Fixture(self);fixture.error_receipt["success"]=True
        self.reject(fixture,"FIRST_ERROR_RECEIPT")
        fixture=Fixture(self);fixture.stderr=b"invented error"
        self.reject(fixture,"ORIGINAL_ERROR_STREAMS")

    def test_no_post_error_execution_or_relabel(self):
        for field in ["groupGenerationSubmitted","resolveInvoked","step3Pass","steps4Through10Executed","nextRoundStarted","retryOrRelabelPerformed"]:
            fixture=Fixture(self);fixture.error[field]=True
            self.reject(fixture,"LATER_BUSINESS_OR_RETRY")

    def test_directory86_identity_and_acl_against_original_preflight(self):
        for field in ["id","sddl"]:
            fixture=Fixture(self);fixture.protection["directories"][0][field]="0x"+format(999999,"032x") if field=="id" else "changed"
            self.reject(fixture,"FROZEN_DIRECTORY_ID_OR_SDDL")
        fixture=Fixture(self);fixture.protection["directories"].pop()
        self.reject(fixture,"FROZEN86_DIRECTORY_SET")

    def test_same_directory_hex_identity_accepts_native_display_and_case_differences(self):
        fixture=Fixture(self)
        baseline=fixture.frozen[0]["id"]
        fixture.protection["directories"][0]["id"]="0x"+baseline.rsplit("0x",1)[1].upper()
        self.assertEqual(fixture.build().verify()["status"],"PASS")
        fixture.protection["directories"][0]["id"]="0x"+format(0xabd,"032x")
        self.reject(fixture,"FROZEN_DIRECTORY_ID_OR_SDDL")

    def test_old_file_match_flags_cannot_redefine_original_r15_hash(self):
        fixture=Fixture(self)
        row=fixture.protection["oldPinnedFiles"][0]
        row["sha256"]=row["expectedSha256"]="0"*64
        self.reject(fixture,"OLD_BYTES_DIFFER_FROM_ORIGINAL_R15")
        fixture=Fixture(self);fixture.protection["protectedEvidenceFiles"][0]["match"]=False
        self.reject(fixture,"OLD_SEVEN_EVIDENCE")

    def test_original_r15_sha_only_pin_schema_does_not_imply_a_null_file_size(self):
        fixture=Fixture(self)
        for row in fixture.prior["oldPinnedFiles"]:
            row.pop("bytes")
        result=fixture.build().verify()
        self.assertEqual(result["status"],"PASS")
        self.assertEqual(result["legacyOldPinCoverage"]["sha256ComparedToOriginal"],4)
        self.assertEqual(result["legacyOldPinCoverage"]["originalSizeBaselinesRecorded"],0)

    def test_sha_only_legacy_pins_still_require_exact_original_sha_and_keep_known_size_checks(self):
        fixture=Fixture(self)
        for row in fixture.prior["oldPinnedFiles"]:
            row.pop("bytes")
        fixture.protection["oldPinnedFiles"][0]["sha256"]="0"*64
        fixture.protection["oldPinnedFiles"][0]["expectedSha256"]="0"*64
        self.reject(fixture,"OLD_BYTES_DIFFER_FROM_ORIGINAL_R15")
        fixture=Fixture(self)
        fixture.protection["oldPinnedFiles"][0]["bytes"]+=1
        self.reject(fixture,"OLD_BYTES_DIFFER_FROM_ORIGINAL_R15")

    def test_five_deployed_product_pins_match_the_original_preflight(self):
        fixture=Fixture(self);fixture.protection["criticalPins"][0]["sha256"]="0"*64
        self.reject(fixture,"DEPLOYED_PRODUCT_PIN_CHANGED")
        fixture=Fixture(self);fixture.protection["criticalPins"][0]["bytes"]+=1
        self.reject(fixture,"DEPLOYED_PRODUCT_PIN_CHANGED")

    def test_collection_metadata_cannot_claim_replay_or_later_pass(self):
        fixture=Fixture(self);fixture.result_mutation=lambda result:result.__setitem__("productStarted",True)
        self.reject(fixture,"COLLECTION_RESULT_STOP_BOUNDARY")
        fixture=Fixture(self);fixture.manifest_mutation=lambda manifest:manifest.__setitem__("oldCasesCopied",True)
        self.reject(fixture,"MANIFEST_PRESERVATION_BOUNDARY")
        fixture=Fixture(self);fixture.protection["step10Executed"]=True
        self.reject(fixture,"PROTECTION_PRESERVATION_BOUNDARY")

    def test_preserved31_and13_membership_and_bytes(self):
        fixture=Fixture(self);fixture.protection["preservedCases"][0]["files"][0]["sha256"]="0"*64
        self.reject(fixture,"PRESERVED_OLD_CASE_FILE_CHANGED")
        fixture=Fixture(self);fixture.protection["preservedCases"][1]["actualFiles"]=12
        self.reject(fixture,"OLD_CASES_COVERAGE")

    def test_source_six_current_storage_rechecked(self):
        fixture=Fixture(self);fixture.protection["sourceMaterials"][0]["source"]["sha256"]="0"*64
        self.reject(fixture,"SIX_SOURCE_MATERIALS_CHANGED")

    def test_natural_close_requires_the_original_pid_time_and_receipt(self):
        fixture=Fixture(self);fixture.close["forceUsed"]=True
        self.reject(fixture,"NORMAL_CLOSE_IDENTITY_REQUIRED")
        fixture=Fixture(self);fixture.identity["actualStartTime"]="/Date(1)/"
        self.reject(fixture,"NORMAL_CLOSE_OBSERVED_START_TIME")

    def test_offline_and_ordinary_ps51_sta_policy(self):
        for mutate,code in [(lambda f:f.protection["network"][0].__setitem__("Status","Up"),"PHYSICAL_OFFLINE"),(lambda f:f.policy.__setitem__("elevated",True),"ORDINARY_PS51_STA"),(lambda f:f.policy.__setitem__("apartment","MTA"),"ORDINARY_PS51_STA"),(lambda f:f.policy.__setitem__("effective","Bypass"),"ORDINARY_PS51_STA"),(lambda f:f.policy.__setitem__("commandLine",f.policy["commandLine"]+" -ExecutionPolicy Bypass"),"ORIGINAL_POLICY_FLAGS"),(lambda f:f.policy.__setitem__("commandLine",f.policy["commandLine"].replace("powershell.exe","fakepowershell.exe")),"ORIGINAL_POLICY_FLAGS")]:
            fixture=Fixture(self);mutate(fixture)
            self.reject(fixture,code)


if __name__ == "__main__":
    unittest.main()
