"""Static ZIP/Zstandard/TAR inspection; never install or execute package code."""
from pathlib import Path
import hashlib
import json
import subprocess
import zipfile

ROOT = Path(__file__).resolve().parent
PACKAGE = ROOT / "cobble-conda-0.1.4.conda"
EXPECTED = "71f035deb2df1d6be9a517fe11ee5bcc92f245d6e2141fb11124d20fc318022d"
assert hashlib.sha256(PACKAGE.read_bytes()).hexdigest() == EXPECTED
result = {"packageSha256": EXPECTED, "mode": "static-data-only", "members": [], "captures": []}
with zipfile.ZipFile(PACKAGE) as archive:
    assert len(archive.infolist()) == 3
    for member in archive.infolist():
        content = archive.read(member)
        result["members"].append({"path": member.filename, "bytes": len(content), "sha256": hashlib.sha256(content).hexdigest()})
    for part in ("info", "pkg"):
        compressed_name = f"{part}-cobble-0.1.4-pyhd8ed1ab_0.tar.zst"
        compressed_path = ROOT / f"conda-{part}-data.tar.zst"
        compressed_path.write_bytes(archive.read(compressed_name))
        listing = subprocess.run([r"C:\Windows\System32\tar.exe", "-tf", str(compressed_path)], check=True, capture_output=True)
        names = listing.stdout.decode("utf-8").splitlines()
        result[f"{part}Members"] = names
        if part == "info":
            chosen = [name for name in names if name.startswith("info/licenses/") or name.startswith("info/recipe/") or name in ("info/about.json", "info/index.json", "info/paths.json")]
        else:
            chosen = [name for name in names if name.endswith("/cobble/__init__.py") or name.endswith("/cobble/inflection.py") or name.endswith(".dist-info/METADATA")]
            chosen += [name for name in names if name.startswith("info/licenses/")]
        for index, name in enumerate(chosen):
            output = subprocess.run([r"C:\Windows\System32\tar.exe", "-xOf", str(compressed_path), name], check=True, capture_output=True)
            local_name = f"conda-{part}-{index:02d}-" + name.replace("/", "-")
            (ROOT / local_name).write_bytes(output.stdout)
            result["captures"].append({"tarMember": name, "file": local_name, "bytes": len(output.stdout), "sha256": hashlib.sha256(output.stdout).hexdigest()})
(ROOT / "conda-static-inspection.json").write_text(json.dumps(result, indent=2) + "\n", encoding="utf-8")
print(json.dumps({"packageSha256": EXPECTED, "infoMembers": result["infoMembers"], "captures": result["captures"]}, indent=2))
