"""Summarize a synthetic CI worker's OS crash report without application output."""
import json
from pathlib import Path
import re
import subprocess
import sys
import time


def label(value):
    return re.sub(r"[^a-zA-Z0-9_.$ +():/-]", "", str(value))[:180]


def summarize_crash(pid):
    roots = (Path.home() / "Library/Logs/DiagnosticReports", Path("/Library/Logs/DiagnosticReports"))
    for root in roots:
        for path in root.glob("*.ips"):
            if not path.name.lower().startswith(("python", "sandbox-exec")):
                continue
            if not path.is_file() or path.stat().st_size > 12_000_000:
                continue
            try:
                raw = path.read_text()
                obj, end = json.JSONDecoder().raw_decode(raw)
                if "pid" not in obj:
                    obj = json.loads(raw[end:].strip())
                if obj.get("pid") != pid:
                    continue
                termination = obj.get("termination", {})
                result = {k: label(termination[k]) for k in ("namespace", "code", "indicator") if k in termination}
                reasons = str(termination.get("reasons", [])) + str(termination.get("details", []))
                result["libraries"] = sorted(set(re.findall(r"[\w.+-]+\.(?:dylib|framework)", reasons)))[:15]
                threads = obj.get("threads", [])
                thread = next((t for t in threads if t.get("triggered")), {})
                frames = thread.get("frames", [])
                images = obj.get("usedImages", [])
                result["stack"] = []
                for frame in frames[:15]:
                    index = frame.get("imageIndex", -1)
                    lib = images[index].get("name", "") if 0 <= index < len(images) else ""
                    result["stack"].append([label(lib), label(frame.get("symbol", ""))])
                return result
            except (OSError, ValueError, TypeError):
                continue
    return None


def sandbox_denials(pid):
    predicate = f'(subsystem == "com.apple.sandbox.reporting" OR process == "kernel" OR process == "sandboxd") AND eventMessage CONTAINS "{pid}" AND eventMessage CONTAINS "deny"'
    result = subprocess.run(["/usr/bin/sudo", "-n", "/usr/bin/log", "show", "--debug", "--info", "--last", "90s", "--style", "compact", "--predicate", predicate],
                            capture_output=True, text=True, timeout=7, check=False)
    denials = set()
    for line in result.stdout.splitlines():
        match = re.search(r"deny(?:\(\d+\))?\s+([\w-]+)(?:\s+(\S+))?", line)
        if match:
            operation, target = match.groups()
            target = target or ""
            if not (target.startswith(("/System/", "/usr/", "/dev/", "/System/Volumes/"))
                    or re.fullmatch(r"com\.apple\.[\w.-]+", target)):
                target = "<other>"
            denials.add((label(operation), label(target)))
    return sorted(denials)


if __name__ == "__main__":
    worker_pid = int(sys.argv[1])
    report = None
    for _ in range(5):
        report = summarize_crash(worker_pid)
        if report:
            break
        time.sleep(0.6)
    try:
        denied = sandbox_denials(worker_pid)
    except (OSError, subprocess.TimeoutExpired):
        denied = []
    print(json.dumps({"crash": report, "denials": denied}))
