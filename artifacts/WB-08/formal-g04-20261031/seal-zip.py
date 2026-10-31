"""Exclusive, raw-byte G04 failure archive; never executes product code."""
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import zipfile

ROOT = Path("E:/CodexData/Projects/2026案件脱敏软件/artifacts/WB-08/formal-g04-20261031")
CAPSULE = ROOT / "capsule"
ZIP = ROOT / "WB08-G04-失败原件-20261031.zip"
META = ROOT / "zip-roundtrip.json"


def sha(raw):
    return hashlib.sha256(raw).hexdigest()


def main():
    assert not ZIP.exists() and not META.exists(), "exclusive outputs already exist"
    manifest_raw = (CAPSULE / "manifest.json").read_bytes()
    manifest = json.loads(manifest_raw)
    assert manifest["status"] == "SEALED_FAILED_G04_RAW_ONLY_NOT_ACCEPTANCE"
    assert manifest["files"] == len(manifest["rows"]) == 89
    members = {}
    for row in manifest["rows"]:
        member = row["member"]
        path = PurePosixPath(member)
        assert not path.is_absolute() and ".." not in path.parts
        assert str(path) == member and "\\" not in member and ":" not in member
        name = "capsule/" + member
        assert name.casefold() not in {x.casefold() for x in members}
        raw = (CAPSULE / member).read_bytes()
        assert len(raw) == row["bytes"] and sha(raw) == row["rawSha256"]
        assert raw == Path(row["source"]).read_bytes(), "source changed"
        members[name] = raw
    members["capsule/manifest.json"] = manifest_raw
    assert len(members) == 90
    with zipfile.ZipFile(ZIP, "x", compression=zipfile.ZIP_DEFLATED, compresslevel=9) as archive:
        for name, raw in members.items():
            archive.writestr(name, raw)
    with zipfile.ZipFile(ZIP, "r") as archive:
        assert archive.testzip() is None
        assert len(archive.infolist()) == 90
        assert set(archive.namelist()) == set(members)
        for name, raw in members.items():
            assert archive.read(name) == raw
            assert (ROOT / name).read_bytes() == raw, "capsule changed"
    for row in manifest["rows"]:
        assert Path(row["source"]).read_bytes() == members["capsule/" + row["member"]]
    raw_zip = ZIP.read_bytes()
    result = {
        "schemaVersion": 1,
        "status": "FAILED_G04_RAW_ARCHIVE_VERIFIED_NOT_ACCEPTANCE",
        "runId": manifest["runId"],
        "zip": str(ZIP),
        "bytes": len(raw_zip),
        "rawSha256": sha(raw_zip),
        "members": 90,
        "allMembersRawMatched": True,
        "capsuleManifestRawSha256": sha(manifest_raw),
        "sourceAndCapsuleRechecked": True,
        "GCount": 0,
        "NativeCount": 0,
        "fullCount": 0,
    }
    with META.open("x", encoding="utf-8", newline="\n") as stream:
        json.dump(result, stream, ensure_ascii=False, indent=2)
        stream.write("\n")
        stream.flush()
        os.fsync(stream.fileno())
    print(json.dumps(result, ensure_ascii=False))


if __name__ == "__main__":
    main()
