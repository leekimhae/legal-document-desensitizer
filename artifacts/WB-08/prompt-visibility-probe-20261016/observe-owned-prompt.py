"""Inspect only the supplied owned PID's fixed prompt window; enter no input."""
import argparse
import ctypes
from ctypes import wintypes
import json
import time

parser = argparse.ArgumentParser()
parser.add_argument("--pid", required=True, type=int)
parser.add_argument("--second-show", action="store_true")
args = parser.parse_args()
user32 = ctypes.WinDLL("user32", use_last_error=True)
callback_type = ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)
user32.EnumWindows.argtypes = [callback_type, wintypes.LPARAM]
user32.EnumWindows.restype = wintypes.BOOL
user32.GetWindowThreadProcessId.argtypes = [wintypes.HWND, ctypes.POINTER(wintypes.DWORD)]
user32.GetWindowThreadProcessId.restype = wintypes.DWORD
user32.GetClassNameW.argtypes = [wintypes.HWND, wintypes.LPWSTR, ctypes.c_int]
user32.GetClassNameW.restype = ctypes.c_int
user32.IsWindowVisible.argtypes = [wintypes.HWND]
user32.IsWindowVisible.restype = wintypes.BOOL
user32.GetDlgItem.argtypes = [wintypes.HWND, ctypes.c_int]
user32.GetDlgItem.restype = wintypes.HWND
user32.ShowWindow.argtypes = [wintypes.HWND, ctypes.c_int]
user32.ShowWindow.restype = wintypes.BOOL
user32.PostMessageW.argtypes = [wintypes.HWND, wintypes.UINT, wintypes.WPARAM, wintypes.LPARAM]
user32.PostMessageW.restype = wintypes.BOOL


def owned_windows():
    found = []

    @callback_type
    def visit(window, _):
        pid = wintypes.DWORD()
        user32.GetWindowThreadProcessId(window, ctypes.byref(pid))
        if pid.value == args.pid:
            name = ctypes.create_unicode_buffer(256)
            user32.GetClassNameW(window, name, len(name))
            if name.value == "CaseRedactorSecretPrompt":
                found.append(int(window))
        return True

    if not user32.EnumWindows(visit, 0):
        raise ctypes.WinError(ctypes.get_last_error())
    return found


report = {"pid": args.pid, "scope": "owned PID and CaseRedactorSecretPrompt class only",
          "secretInputPerformed": False, "windows": []}
deadline = time.monotonic() + 5
windows = []
while time.monotonic() < deadline:
    windows = owned_windows()
    if windows and all(user32.GetDlgItem(window, 1001) and user32.GetDlgItem(window, 2)
                       for window in windows):
        break
    time.sleep(0.025)

try:
    # Let the target finish its first ShowWindow and enter its message pump.
    if windows:
        time.sleep(0.25)
    for window in windows:
        item = {"hwnd": window, "visibleBefore": bool(user32.IsWindowVisible(window))}
        if args.second_show:
            item["secondShowPreviouslyVisible"] = bool(user32.ShowWindow(window, 5))
            time.sleep(0.1)
            item["visibleAfterSecondShow"] = bool(user32.IsWindowVisible(window))
        report["windows"].append(item)
finally:
    # Re-enumerate ownership immediately before posting a normal cancel/close.
    current = set(owned_windows())
    for item in report["windows"]:
        item["closePosted"] = item["hwnd"] in current and bool(user32.PostMessageW(item["hwnd"], 0x0010, 0, 0))

print(json.dumps(report))
