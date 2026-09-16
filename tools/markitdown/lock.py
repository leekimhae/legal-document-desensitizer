"""Explicit maintenance-only lock generation from reviewed Windows wheels.

Run with the build Python (pip/packaging available), never the product process.
--refresh-metadata explicitly permits PyPI metadata queries; package code is not executed.
"""
import argparse
from concurrent.futures import ThreadPoolExecutor
from email.parser import BytesParser
import hashlib
import io
import json
from pathlib import Path
import re
import stat
import sys
import urllib.request
import zipfile

REPO = Path(__file__).resolve().parents[2]
ROOT = REPO / "references/markitdown"
sys.dont_write_bytecode = True
sys.path.insert(0, str(REPO / "python-core"))
from desensitizer_core.markitdown_runtime import RuntimeIntegrityError, safe_relative


def write_json(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def canonical(name):
    return re.sub(r"[-_.]+", "-", name).lower()


def inspect_wheel(path):
    data = path.read_bytes()
    if len(data) > 200 * 1024 * 1024:
        raise ValueError("Oversized wheel")
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        seen, total = set(), 0
        for member in archive.infolist():
            try:
                name = safe_relative(member.orig_filename.rstrip("/"))
                safe_relative(member.filename.rstrip("/"))
            except RuntimeIntegrityError:
                raise ValueError("Unsafe wheel member") from None
            total += member.file_size
            if (name.casefold() in seen or stat.S_ISLNK(member.external_attr >> 16)
                    or member.flag_bits & 1 or total > 512 * 1024 * 1024):
                raise ValueError("Unsafe wheel archive")
            seen.add(name.casefold())
        metadata_path = next(n for n in archive.namelist() if n.endswith(".dist-info/METADATA"))
        meta = BytesParser().parsebytes(archive.read(metadata_path))
        name, version = canonical(meta["Name"]), meta["Version"]
        if not re.fullmatch(r"[a-z0-9]+(?:-[a-z0-9]+)*", name) or not re.fullmatch(r"[A-Za-z0-9_.+!-]+", version):
            raise ValueError("Unsafe package identity")
        entries, licenses, modules, license_payloads = [], [], set(), []
        for member in archive.infolist():
            if member.is_dir():
                continue
            content = archive.read(member)
            entries.append({"path": member.filename, "bytes": len(content),
                            "sha256": hashlib.sha256(content).hexdigest()})
            first = member.filename.split("/")[0]
            if not first.endswith((".dist-info", ".data", ".libs")):
                module = first.split(".")[0]
                if module.isidentifier():
                    modules.add(module)
            if ("license" in member.filename.lower() or "notice" in member.filename.lower()
                    or "copying" in member.filename.lower() or "copyright" in member.filename.lower()):
                # Preserve exact upstream legal files, including bundled native notices.
                target = ROOT / "licenses" / name / member.filename
                licenses.append(target.relative_to(ROOT).as_posix())
                license_payloads.append((target, content))
        supplemental_path = ROOT / "supplemental-licenses.json"
        if supplemental_path.exists():
            for source in json.loads(supplemental_path.read_text("utf-8")):
                if source["package"] == name:
                    content = (ROOT / safe_relative(source["path"])).read_bytes()
                    if hashlib.sha256(content).hexdigest() != source["sha256"]:
                        raise ValueError("Supplemental license hash mismatch")
                    licenses.append(source["path"])
        return {"name": name, "version": version, "filename": path.name,
                "bytes": len(data), "sha256": hashlib.sha256(data).hexdigest(),
                "requiresDist": meta.get_all("Requires-Dist", []),
                "license": meta.get("License-Expression") or "See bundled license files",
                "licenseFiles": sorted(licenses)}, entries, modules, license_payloads


def fetch_metadata(artifact):
    url = f'https://pypi.org/pypi/{artifact["name"]}/{artifact["version"]}/json'
    with urllib.request.urlopen(url, timeout=30) as response:
        document = json.load(response)
    candidates = [v for v in document["urls"] if v["filename"] == artifact["filename"]]
    if len(candidates) != 1 or candidates[0]["digests"]["sha256"] != artifact["sha256"]:
        raise ValueError("Wheel differs from official PyPI artifact")
    record = candidates[0]
    if record["yanked"]:
        raise ValueError("Yanked artifact rejected")
    artifact["url"] = record["url"]
    artifact["metadataUrl"] = url
    return {"name": artifact["name"], "version": artifact["version"], "source": url,
            "vulnerabilities": document.get("vulnerabilities", []),
            "metadataSha256": hashlib.sha256(json.dumps(document, sort_keys=True).encode()).hexdigest()}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--refresh-metadata", action="store_true", required=True)
    args = parser.parse_args()
    assert args.refresh_metadata
    from packaging.requirements import Requirement
    from packaging.markers import default_environment

    artifacts, entries, modules, license_payloads = [], [], set(), []
    for wheel in sorted((REPO / ".runtime/markitdown-wheelhouse").glob("*.whl")):
        artifact, files, names, payloads = inspect_wheel(wheel)
        artifacts.append(artifact)
        entries.extend(files)
        modules.update(names)
        license_payloads.extend(payloads)
    versions = {a["name"]: a["version"] for a in artifacts}
    if versions.get("markitdown") != "0.1.7":
        raise ValueError("Expected reviewed MarkItDown 0.1.7")
    if any(n.startswith(("azure", "openai", "youtube", "boto", "anthropic")) for n in versions):
        raise ValueError("Cloud SDK in closure")
    if len({e["path"].casefold() for e in entries}) != len(entries):
        raise ValueError("Cross-wheel file collision")
    environment = {**default_environment(), "sys_platform": "win32", "os_name": "nt",
                   "platform_system": "Windows", "platform_machine": "AMD64",
                   "python_version": "3.12", "python_full_version": "3.12.10"}
    dependencies = []
    for artifact in artifacts:
        selected = set()
        for raw in artifact["requiresDist"]:
            req = Requirement(raw)
            extras = ("", "docx", "pdf") if artifact["name"] == "markitdown" else ("",)
            if req.marker and not any(req.marker.evaluate({**environment, "extra": e}) for e in extras):
                continue
            dep = canonical(req.name)
            if dep not in versions or versions[dep] not in req.specifier:
                raise ValueError(f"Unsatisfied Windows dependency: {artifact['name']} -> {req}")
            selected.add(f"pkg:pypi/{dep}@{versions[dep]}")
        dependencies.append({"ref": f'pkg:pypi/{artifact["name"]}@{artifact["version"]}',
                             "dependsOn": sorted(selected)})
    with ThreadPoolExecutor(max_workers=6) as pool:
        audits = list(pool.map(fetch_metadata, artifacts))
    if any(a["vulnerabilities"] for a in audits):
        write_json(ROOT / "vulnerability-review.json", {"status": "blocked", "packages": audits})
        raise ValueError("Known vulnerability found; review before lock publication")
    for artifact in artifacts:
        if not artifact["licenseFiles"]:
            raise ValueError(f'Missing license material: {artifact["name"]}')
    # No archive-derived filesystem mutation occurs until all identities, members,
    # dependency edges, official artifact hashes and advisories have been checked.
    for target, content in license_payloads:
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(content)
    lock = {"schemaVersion": 1, "python": "3.12.10", "platform": "win_amd64",
            "markitdown": "0.1.7", "extras": ["docx", "pdf"],
            "formats": ["docx", "txt", "html", "pdf"], "artifacts": artifacts,
            "topLevelModules": sorted(modules), "files": sorted(entries, key=lambda e: e["path"])}
    write_json(ROOT / "runtime-lock.json", lock)
    requirements = ["# CPython 3.12.10 / Windows x64; generated by tools/markitdown/lock.py",
                    "# Rebuild only from the local wheelhouse with --no-index --require-hashes."]
    requirements += [f'{a["name"]}{"[docx,pdf]" if a["name"] == "markitdown" else ""}=={a["version"]} --hash=sha256:{a["sha256"]}' for a in artifacts]
    (REPO / "python-core/requirements-markitdown.lock").write_text("\n".join(requirements) + "\n", "utf-8")
    components = [{"type": "library", "bom-ref": f'pkg:pypi/{a["name"]}@{a["version"]}',
                   "name": a["name"], "version": a["version"],
                   "purl": f'pkg:pypi/{a["name"]}@{a["version"]}',
                   "hashes": [{"alg": "SHA-256", "content": a["sha256"]}],
                   "licenses": [{"license": {"name": a["license"]}}],
                   "externalReferences": [{"type": "distribution", "url": a["url"]}]} for a in artifacts]
    write_json(ROOT / "sbom.cdx.json", {"bomFormat": "CycloneDX", "specVersion": "1.6",
               "version": 1, "components": components, "dependencies": dependencies})
    write_json(ROOT / "vulnerability-review.json", {"status": "no-known-advisories",
               "reviewDate": "2026-09-08", "database": "PyPI JSON API vulnerabilities (OSV/PyPA advisory data)",
               "limitation": "Point-in-time advisory lookup; not a guarantee of absence of vulnerabilities. Rescan on upgrade and release.",
               "packages": audits})
    notice = ["# T03.1 MarkItDown third-party notices", "",
              "Exact unmodified license and native-library notices are retained under licenses/.",
              "The offline artifact must include this directory and the SBOM.", ""]
    for a in artifacts:
        if not a["licenseFiles"]:
            raise ValueError(f'Missing license material: {a["name"]}')
        notice += [f'## {a["name"]} {a["version"]}', "", a["license"], ""]
        notice += [f'- [{p}]({p})' for p in a["licenseFiles"]]
        notice += [""]
    (ROOT / "NOTICE.md").write_text("\n".join(notice), "utf-8")
    print(json.dumps({"packages": len(artifacts), "files": len(entries), "wheelsBytes": sum(a["bytes"] for a in artifacts)}))


if __name__ == "__main__":
    main()
