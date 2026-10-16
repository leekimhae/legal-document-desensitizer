"""Observe and close only a test-owned SecretPrompt PID. Never enter text."""
import argparse
import ctypes
from ctypes import wintypes
import json
import time

parser = argparse.ArgumentParser()
parser.add_argument('--pid', type=int, required=True)
args = parser.parse_args()
user32 = ctypes.WinDLL('user32', use_last_error=True)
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
            if name.value == 'CaseRedactorSecretPrompt':
                found.append(int(window))
        return True

    if not user32.EnumWindows(visit, 0):
        raise ctypes.WinError(ctypes.get_last_error())
    return found


report = {'pid': args.pid, 'secretInputPerformed': False, 'windows': []}
deadline = time.monotonic() + 5
windows = []
while time.monotonic() < deadline:
    windows = owned_windows()
    if windows and all(user32.GetDlgItem(window, 1001) and user32.GetDlgItem(window, 2)
                       for window in windows):
        break
    time.sleep(0.025)

try:
    if windows:
        # Observe after the target's first ShowWindow, without changing visibility.
        time.sleep(0.25)
    for window in windows:
        report['windows'].append({'hwnd': window, 'visible': bool(user32.IsWindowVisible(window))})
finally:
    # Recheck PID ownership immediately before normal close; never target a class globally.
    current = set(owned_windows())
    for window in current:
        posted = bool(user32.PostMessageW(window, 0x0010, 0, 0))
        for item in report['windows']:
            if item['hwnd'] == window:
                item['closePosted'] = posted

print(json.dumps(report))
