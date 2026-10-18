"""Create synthetic T-machine inputs; verify archive bytes without extracting 1 GiB."""
import hashlib
import json
from pathlib import Path
import zipfile

ROOT = Path(__file__).resolve().parents[4]
OUT = ROOT / "releases/portable/WB08-BATCH-UX-20261018/test-inputs"
REPORT = Path(__file__).with_name("input-packs-verification.json")
MIB = 1024 * 1024


def sha(data):
    return hashlib.sha256(data).hexdigest()


def member(name):
    item = zipfile.ZipInfo(name, (2026, 10, 18, 0, 0, 0))
    item.create_system = 0
    return item


def build(name, files, instruction):
    target = OUT / name
    records = []
    with zipfile.ZipFile(target, "x") as archive:
        archive.writestr(member("说明.txt"), instruction.encode("utf-8"),
                         compress_type=zipfile.ZIP_DEFLATED, compresslevel=1)
        for filename, data in files:
            archive.writestr(member("materials/" + filename), data,
                             compress_type=zipfile.ZIP_DEFLATED, compresslevel=1)
            records.append({"path": "materials/" + filename,
                            "bytes": len(data), "sha256": sha(data)})
    # Independent ZIP read validates CRC, decompressed sizes and full hashes.
    with zipfile.ZipFile(target) as archive:
        assert sorted(archive.namelist()) == sorted(["说明.txt"] + [r["path"] for r in records])
        for record in records:
            digest = hashlib.sha256()
            count = 0
            with archive.open(record["path"]) as stream:
                while block := stream.read(MIB):
                    count += len(block)
                    digest.update(block)
            assert count == record["bytes"]
            assert digest.hexdigest() == record["sha256"]
    return {"archive": str(target.relative_to(ROOT)), "archiveBytes": target.stat().st_size,
            "archiveSha256": sha(target.read_bytes()), "fileCount": len(records),
            "materialBytes": sum(r["bytes"] for r in records), "files": records,
            "crcSizeAndShaVerified": True}


def basic_files():
    source = ROOT / "artifacts/WB-08/t-ui-synthetic-inputs-20261017/package/01-首轮正例-仅这4件"
    names = ["synthetic-small-scan.pdf", "txt-utf8.txt", "UI-真实标题与重复.txt", "UI-标题首段同文.txt"]
    assert sorted(p.name for p in source.iterdir()) == sorted(names)
    for name in names:
        yield name, (source / name).read_bytes()


def capacity_files():
    pattern = b"Generated public synthetic capacity test text. Import and reopen only.\n"
    for number in range(1, 34):
        header = f"WB08 SYNTHETIC CAPACITY FILE {number:02d}; NOT FOR PARSING TESTS.\n".encode("ascii")
        remaining = 32 * MIB - len(header)
        fill = (pattern * ((remaining + len(pattern) - 1) // len(pattern)))[:remaining]
        yield f"capacity-{number:02d}.txt", header + fill


if __name__ == "__main__":
    OUT.mkdir(parents=True, exist_ok=True)
    basic = build("01-基础功能测试-4份合成材料.zip", basic_files(),
                  "解压后只选择 materials 文件夹导入，共4份合成材料。用于批量解析、切页、重试和后续复核预览。扫描PDF保留原始受控样本字节。\n")
    capacity = build("02-容量测试-1056MiB-仅导入复开.zip", capacity_files(),
                     "解压后只选择 materials 文件夹导入，共33份合成TXT，每份32MiB，合计1056MiB（1,107,296,256字节）。\n"
                     "仅验证整夹导入、份数/总大小与关闭后重新打开。不要对本包执行解析、识别或导出：它包含超长填充文本，另受文本长度/输出限额保护。\n"
                     "压缩包很小，解压后实际占用约1.03GiB；导入还会创建内部副本，请留足磁盘空间。实际功能流程使用01基础包。\n")
    assert basic["fileCount"] == 4
    assert capacity["fileCount"] == 33
    assert capacity["materialBytes"] == 1107296256
    assert all(r["bytes"] == 32 * MIB for r in capacity["files"])
    assert len({r["sha256"] for r in capacity["files"]}) == 33
    result = {"task": "WB08-BATCH-UX-01-TINPUTS", "status": "passed",
              "scope": "synthetic archive generation and full CRC/size/SHA readback only",
              "tRetest": "NOT_RUN", "basic": basic, "capacityImportOnly": capacity}
    REPORT.write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps({"status": "passed", "basicFiles": 4, "capacityFiles": 33,
                      "capacityBytes": capacity["materialBytes"],
                      "capacityZipBytes": capacity["archiveBytes"], "tRetest": "NOT_RUN"}))
