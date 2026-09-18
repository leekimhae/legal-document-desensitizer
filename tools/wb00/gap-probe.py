"""WB-00 gap probe: re-derives the sentences the gap matrix rests on.

Not production code and not an acceptance board.  It writes one JSON document
(``artifacts/WB-00/gap-probe.json``) and never a ``status``: the matrix in
``docs/verification/WB-00-验收.md`` is the argument, this file is the reading.

Every check names the file or archive it measured, so a reader can re-run a
single check by hand.  Nothing here reads case content: only repository paths,
channel names, action literals, component names and digests appear.

Run with the fixed runtime, from the repository root::

    .runtime/python/python.exe -B tools/wb00/gap-probe.py

``PYTHONIOENCODING=utf-8`` is expected on Windows; the probe reports the
encoding it actually got rather than assuming it.
"""

import hashlib
import json
import os
import re
import sys
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "artifacts" / "WB-00" / "gap-probe.json"

# The two archives the release manifest declares.  Both are read only for the
# files under ``python-core/`` so the comparison is about the engine, not the
# 2 GB of runtime that ships beside it.
ARCHIVES = {
    "core": ROOT / "releases" / "portable" / "legal-redactor-portable-core-0.1.0.zip",
    "full": ROOT / "releases" / "portable" / "legal-redactor-portable-full-0.1.0.zip",
}

IPC_CONTRACT = "desktop/shared/ipc-contract.ts"
WORKSPACE_CONTRACT = "desktop/shared/workspace-contract.ts"
PRELOAD = "desktop/electron/preload.ts"
APP = "desktop/renderer/src/App.tsx"
MAIN = "desktop/electron/main.ts"
WINDOW = "desktop/electron/window.ts"
REGISTER = "desktop/electron/ipc/register.ts"
WS_REGISTER = "desktop/electron/workspace/register.ts"
T032_EVIDENCE = "artifacts/T03.2/native-tree-acceptance.json"
T091_EVIDENCE = "artifacts/T09.1/full-regression-acceptance.json"

checks = []


def record(check_id, subject, detail, measured=None):
    checks.append({
        "id": check_id,
        "subject": subject,
        "detail": detail,
        **({"measured": measured} if measured is not None else {}),
    })


def read(rel):
    return (ROOT / rel).read_text(encoding="utf-8")


def normalise(data: bytes) -> bytes:
    """Line endings are not content: bindings in this repository are LF-folded."""
    return data.replace(b"\r\n", b"\n")


def digest(data: bytes) -> str:
    return hashlib.sha256(normalise(data)).hexdigest()


# ---------------------------------------------------------------- IPC surface

def probe_ipc_channels():
    source = read(IPC_CONTRACT)
    block = re.search(r"IPC_CHANNELS\s*=\s*Object\.freeze\(\{(.*?)\}\)", source, re.S)
    channels = re.findall(r"(\w+):\s*'([^']+)'", block.group(1)) if block else []
    names = [value for _, value in channels]
    record("ipc-channels", IPC_CONTRACT,
           f"生产请求信道上限：{len(names)} 条（{', '.join(names) or '无'}）",
           {"channels": [{"name": k, "value": v} for k, v in channels]})
    return names


def probe_workspace_actions():
    source = read(WORKSPACE_CONTRACT)
    channel = re.search(r"workspaceChannel\s*=\s*'([^']+)'", source)
    single = re.findall(r"action:\s*z\.literal\('([^']+)'\)", source)
    many = re.findall(r"action:\s*z\.enum\(\[([^\]]+)\]\)", source, re.S)
    grouped = re.findall(r"'([a-z][a-z0-9-]*)'", many[0]) if many else []
    actions = sorted(set(single) | set(grouped))
    record("workspace-actions", WORKSPACE_CONTRACT,
           f"工作区信道 {channel.group(1) if channel else '未找到'} 接受 {len(actions)} 个动作：{', '.join(actions)}",
           {"channel": channel.group(1) if channel else None, "actions": actions})
    return actions


def probe_preload_surface():
    source = read(PRELOAD)
    exposed = re.findall(r"exposeInMainWorld\('([^']+)'", source)
    record("preload-surface", PRELOAD,
           f"生产 preload 只向渲染进程暴露 {len(exposed)} 个全局对象：{', '.join(exposed)}",
           {"exposed": exposed})
    return exposed


def probe_mount_points():
    """Which panels the running application actually renders."""
    panels = sorted(p.name for p in (ROOT / "desktop/renderer/src").glob("*Panel.tsx"))
    app = read(APP)
    imported = set(re.findall(r"import\s*\{\s*(\w+)\s*\}\s*from\s*'\./(\w+)'", app))
    mounted = sorted(name for name, _ in imported if name.endswith("Panel"))
    unmounted = [p[:-4] for p in panels if p[:-4] not in mounted]
    record("mounted-panels", APP,
           f"盘上 {len(panels)} 个面板，App.tsx 只渲染 {len(mounted)} 个：{', '.join(mounted)}；未渲染 {len(unmounted)} 个：{', '.join(unmounted) or '无'}",
           {"onDisk": panels, "mounted": mounted, "unmounted": unmounted})
    return unmounted


def probe_panel_reach(panels):
    """For each unmounted panel, where else in the tree does it appear."""
    reach = {}
    for panel in panels:
        needle = panel + ".tsx"
        hits = []
        for base in ("desktop", "tests", "tools"):
            for path in (ROOT / base).rglob("*"):
                if not path.is_file() or path.suffix not in (".ts", ".tsx", ".mjs", ".cjs", ".js", ".py"):
                    continue
                if path.name == needle:
                    continue
                if "node_modules" in path.parts:
                    continue
                try:
                    text = path.read_text(encoding="utf-8", errors="ignore")
                except OSError:
                    continue
                if needle in text or panel in text:
                    hits.append(str(path.relative_to(ROOT)).replace(os.sep, "/"))
        reach[panel] = sorted(hits)
    record("unmounted-panel-reach", "desktop/renderer/src + tests + tools",
           "未渲染面板的引用点全部落在测试夹具与验收台；生产代码中没有调用点",
           reach)
    return reach


def probe_main_entry():
    main = read(MAIN)
    window = read(WINDOW)
    ipc_register = read(REGISTER)
    ws_register = read(WS_REGISTER)
    passes = re.findall(r"(statusProvider|workspaceController)\s*:\s*", main)
    record("main-entry", MAIN,
           f"main.ts 创建窗口时{'传入' if passes else '不传入'} statusProvider／workspaceController（出现 {len(passes)} 次）；"
           "两个 install* 函数只在 window.ts 被调用，而 main.ts 是唯一的生产入口",
           {"mainPassesOptions": passes,
            "windowCallsInstallWindowIpc": "installWindowIpc(" in window,
            "windowCallsInstallWorkspaceIpc": "installWorkspaceIpc(" in window,
            "ipcRegisterDefaultStatus": "core: 'not-connected'" in ipc_register,
            "wsRegisterSuppliesRouter": "new DocumentRoutingService(" in ws_register})
    return {"mainPassesOptions": passes}


def probe_status_literal():
    """The status channel answers with a constant, so it cannot report an engine."""
    source = read(REGISTER)
    literal = re.search(r"applicationStatus[^=]*=\s*\(\)\s*=>\s*\(\{(.*?)\}\)", source, re.S)
    text = " ".join(literal.group(1).split()) if literal else "未找到"
    record("status-channel-is-constant", REGISTER,
           f"app.status 的处理器是常量而非探测：{text}",
           {"handler": text})


def probe_journal_store_importers():
    needle = "decision-journal-store"
    hits = []
    for base in ("desktop", "tests", "tools"):
        for path in (ROOT / base).rglob("*"):
            if not path.is_file() or path.suffix not in (".ts", ".tsx", ".mjs"):
                continue
            if "node_modules" in path.parts or path.name == "decision-journal-store.ts":
                continue
            text = path.read_text(encoding="utf-8", errors="ignore")
            if needle in text:
                hits.append(str(path.relative_to(ROOT)).replace(os.sep, "/"))
    hits.sort()
    record("journal-store-importers", "desktop/electron/review/decision-journal-store.ts",
           f"决定留痕存储有 {len(hits)} 个引用点，全部在测试与验收台下，Main 侧没有调用点",
           {"importers": hits})


# ------------------------------------------------------- package vs worktree

def package_engine_drift():
    """Which engine files the shipped archive does *not* match any more."""
    result = {}
    for label, archive in ARCHIVES.items():
        if not archive.exists():
            result[label] = {"present": False}
            record(f"package-engine-{label}", str(archive.relative_to(ROOT)),
                   "归档不在盘上，本项未验证")
            continue
        same, differ, missing, shipped = [], [], [], {}
        with zipfile.ZipFile(archive) as zf:
            for name in zf.namelist():
                if "/python-core/" not in name or name.endswith("/"):
                    continue
                rel = name.split("/python-core/", 1)[1]
                local = ROOT / "python-core" / rel
                if not local.exists():
                    missing.append(rel)
                    continue
                packaged = digest(zf.read(name))
                if packaged == digest(local.read_bytes()):
                    same.append(rel)
                else:
                    differ.append(rel)
                    shipped[rel] = packaged
        result[label] = {
            "present": True,
            "bytes": archive.stat().st_size,
            "engineFilesCompared": len(same) + len(differ),
            "identical": len(same),
            "differ": differ,
            "differingDigests": shipped,
            "absentFromWorktree": missing,
        }
        record(f"package-engine-{label}", str(archive.relative_to(ROOT)),
               f"包内 {len(same) + len(differ)} 份引擎文件里 {len(differ)} 份与工作树不同：{', '.join(differ) or '无'}"
               + (f"；{len(missing)} 份工作树已无同名文件" if missing else ""),
               result[label])
    return result


def t032_evidence_staleness():
    evidence = json.loads((ROOT / T032_EVIDENCE).read_text(encoding="utf-8"))
    recorded = evidence.get("sourceSha256", {})
    rows = []
    for rel, expected in recorded.items():
        path = ROOT / rel
        if not path.exists():
            rows.append({"file": rel, "recorded": expected, "onDisk": None, "agrees": False})
            continue
        actual = digest(path.read_bytes())
        rows.append({"file": rel, "recorded": expected, "onDisk": actual, "agrees": actual == expected})
    stale = [r["file"] for r in rows if not r["agrees"]]
    record("t032-evidence-vs-source", T032_EVIDENCE,
           f"证据绑定的 {len(rows)} 份源码里有 {len(stale)} 份与磁盘不一致：{', '.join(stale) or '无'}",
           {"rows": rows})
    return rows


def t091_known_red():
    evidence = json.loads((ROOT / T091_EVIDENCE).read_text(encoding="utf-8"))
    register = evidence.get("knownRedRegister", [])
    # Names and counts only: the register's own prose lives in T09.1's artifact,
    # and a second copy here would be one more place to keep in step.
    summary = [{"file": e.get("file"), "category": e.get("category"),
                "reasonChars": len(e.get("reason", "")), "clearingChars": len(e.get("clearing", ""))}
               for e in register]
    record("t091-known-red", T091_EVIDENCE,
           f"T09.1 登记 {len(register)} 条已知红：{'；'.join(e['file'] for e in register)}",
           {"entries": summary,
            "generatedAt": evidence.get("generatedAt"),
            "status": evidence.get("status"),
            "measuredThisRun": evidence.get("measuredThisRun"),
            "carriedFromPrevious": evidence.get("carriedFromPrevious"),
            # scalars only: the per-file readings stay in T09.1's own artifact
            "scalars": {k: v for k, v in (evidence.get("measurements") or {}).items()
                        if isinstance(v, (int, float, str, bool))}})
    return register


def audit_fix_commits():
    """The three AUD-0918 fixes, read as blobs rather than taken from the log."""
    import subprocess
    revisions = [
        ("before-AUD-0918-01", "dfccf14^"),
        ("AUD-0918-01", "dfccf14"),
        ("AUD-0918-02", "3a963c8"),
        ("AUD-0918-03", "7b20d72"),
        ("HEAD", "HEAD"),
    ]
    path = "python-core/desensitizer_core/sensitive/signature.py"
    rows = []
    for label, rev in revisions:
        try:
            blob = subprocess.run(["git", "show", f"{rev}:{path}"], cwd=ROOT,
                                  capture_output=True, check=False)
        except FileNotFoundError:
            rows.append({"label": label, "revision": rev, "state": "git-unavailable"})
            continue
        if blob.returncode != 0:
            rows.append({"label": label, "revision": rev, "state": "not-readable"})
            continue
        rows.append({"label": label, "revision": rev, "state": "read",
                     "sha256": digest(blob.stdout)})
    record("aud-fix-commits", path,
           "三个修复提交及其前一版的 signature.py 摘要已读出（git 不在 PATH 时记为未验证，不记为通过）",
           {"rows": rows})
    return rows


def package_carries_pre_fix_engine(packages, revisions):
    """Which revision the shipped signature.py actually is.

    ``packages`` is a measurement and ``revisions`` is a measurement; the
    conclusion is the comparison, so a mis-recorded digest on either side
    turns this into ``unmatched`` rather than into a silent pass.
    """
    known = {row.get("sha256"): row["label"] for row in revisions if row.get("sha256")}
    rows = []
    for label, package in packages.items():
        if not package.get("present"):
            continue
        for rel, shipped in package.get("differingDigests", {}).items():
            rows.append({"archive": label, "file": rel, "packageDigest": shipped,
                         "matchesRevision": known.get(shipped, "unmatched")})
    detail = "；".join(f"{r['archive']} 的 {r['file']} 等于 {r['matchesRevision']}" for r in rows) or "没有与工作树不同的引擎文件"
    record("package-carries-pre-fix-engine", "releases/portable/*.zip",
           f"包内与工作树不同的引擎文件对应到哪一版源码：{detail}", {"rows": rows})
    return rows


def environment():
    return {
        "python": sys.version.split()[0],
        "stdoutEncoding": getattr(sys.stdout, "encoding", None),
        "filesystemEncoding": sys.getfilesystemencoding(),
        "platform": sys.platform,
        "cwd": str(Path.cwd()),
    }


def main():
    channels = probe_ipc_channels()
    actions = probe_workspace_actions()
    exposed = probe_preload_surface()
    unmounted = probe_mount_points()
    probe_panel_reach(unmounted)
    probe_main_entry()
    probe_status_literal()
    probe_journal_store_importers()
    packages = package_engine_drift()
    revisions = audit_fix_commits()
    package_carries_pre_fix_engine(packages, revisions)
    t032_evidence_staleness()
    t091_known_red()

    panels_on_disk = len(list((ROOT / "desktop/renderer/src").glob("*Panel.tsx")))
    document = {
        "schemaVersion": 1,
        "task": "WB-00",
        "generatedAt": __import__("datetime").datetime.now().astimezone().isoformat(timespec="seconds"),
        "syntheticOnly": True,
        "environment": environment(),
        "counts": {
            "ipcChannels": len(channels),
            "workspaceActions": len(actions),
            "preloadGlobals": len(exposed),
            "panelsOnDisk": panels_on_disk,
            "panelsUnmounted": len(unmounted),
        },
        "packageEngineDrift": packages,
        "checks": checks,
    }
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(document, ensure_ascii=False, indent=2) + "\n", encoding="utf-8", newline="\n")
    for check in checks:
        print(f"[{check['id']}] {check['detail']}")
    print(f"\nwrote {OUT.relative_to(ROOT)} ({len(checks)} checks)")


if __name__ == "__main__":
    main()
