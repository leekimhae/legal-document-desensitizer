#!/usr/bin/env python
# WB-02, C3.  Answers the native passphrase dialog, so the success path can be
# measured instead of argued about.
#
# Why this file exists.  `SecretPrompt.exe` owns a real Win32 dialog, and a test
# process cannot type into it - which is how the dialog came to be verified only
# by *refusals*: every existing reading was `CANCELLED` or `PROMPT_UNAVAILABLE`,
# and both are what a prompt that can never be answered also reports.  Driving
# the window from outside is the only way to separate "the lawyer changed their
# mind" from "the answer is unreachable".
#
# How.  `ctypes` reaches user32 directly, so no compiler and no native helper is
# involved.  The dialog is found by its registered class name, its field by its
# control id, and the answer is delivered the way a person delivers it: the text
# goes into the EDIT, then `WM_COMMAND` carrying `BN_CLICKED` goes to the parent.
# Nothing here reads or writes the secret channel - the prompt's fd 3 belongs to
# whoever spawned it, and this process only presses the buttons.  The passphrase
# is taken from the command line, handed to the dialog, and never printed.
#
# `cancel` and `close` exist because they are different refusals in the prompt's
# own terms: `WM_COMMAND IDCANCEL` is the 取消 button and `WM_CLOSE` is the
# caption bar's close button, and the design says both read as a cancellation
# rather than as a silent success with an empty passphrase.

from __future__ import annotations

import argparse
import ctypes
import json
import sys
import time

WINDOW_CLASS = "CaseRedactorSecretPrompt"
ID_FIELD = 1001
IDOK, IDCANCEL = 1, 2
WM_COMMAND, WM_CLOSE, WM_SETTEXT = 0x0111, 0x0010, 0x000C
BN_CLICKED = 0

user32 = ctypes.WinDLL("user32", use_last_error=True)
user32.FindWindowW.argtypes = [ctypes.c_wchar_p, ctypes.c_wchar_p]
user32.FindWindowW.restype = ctypes.c_void_p
user32.GetDlgItem.argtypes = [ctypes.c_void_p, ctypes.c_int]
user32.GetDlgItem.restype = ctypes.c_void_p
user32.SendMessageW.argtypes = [ctypes.c_void_p, ctypes.c_uint, ctypes.c_size_t, ctypes.c_ssize_t]
user32.SendMessageW.restype = ctypes.c_ssize_t
user32.PostMessageW.argtypes = [ctypes.c_void_p, ctypes.c_uint, ctypes.c_size_t, ctypes.c_ssize_t]
user32.PostMessageW.restype = ctypes.c_int

# `WM_SETTEXT`'s `lParam` is a string pointer while every other message here
# carries a handle, so it gets its own prototype: `ctypes` will not convert a
# `str` for a parameter declared `c_ssize_t`, and a silent truncation on x64 is
# exactly the kind of mistake this driver exists to rule out.
user32_text = ctypes.WinDLL("user32")
user32_text.SendMessageW.argtypes = [ctypes.c_void_p, ctypes.c_uint, ctypes.c_size_t, ctypes.c_wchar_p]
user32_text.SendMessageW.restype = ctypes.c_ssize_t


def find_ready_window(deadline: float, control_ids: tuple[int, ...]):
    """Wait until the dialog and the controls needed for this action exist.

    The native prompt creates its top-level window before creating the edit and
    buttons.  Finding the window alone can race that construction.
    """
    while time.monotonic() < deadline:
        found = user32.FindWindowW(WINDOW_CLASS, None)
        if found and all(user32.GetDlgItem(found, control_id) for control_id in control_ids):
            return int(found)
        time.sleep(0.02)
    return None


def click(parent: int, control_id: int) -> bool:
    control = user32.GetDlgItem(parent, control_id)
    if not control:
        return False
    user32.SendMessageW(parent, WM_COMMAND, (BN_CLICKED << 16) | control_id, ctypes.c_ssize_t(control))
    return True


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--mode", choices=["answer", "cancel", "close"], required=True)
    parser.add_argument("--text", default="")
    parser.add_argument("--timeout-ms", type=int, default=10_000)
    arguments = parser.parse_args()

    controls = (ID_FIELD, IDOK) if arguments.mode == "answer" else (IDCANCEL,) if arguments.mode == "cancel" else ()
    window = find_ready_window(time.monotonic() + arguments.timeout_ms / 1000, controls)
    if window is None:
        print(json.dumps({"ok": False, "code": "NO_WINDOW"}))
        return 2

    if arguments.mode == "answer":
        field = user32.GetDlgItem(window, ID_FIELD)
        if not field:
            print(json.dumps({"ok": False, "code": "NO_FIELD", "window": window}))
            return 3
        typed = user32_text.SendMessageW(field, WM_SETTEXT, 0, arguments.text)
        clicked = click(window, IDOK)
        report = {"ok": clicked, "code": "CLICKED_OK", "typed": typed, "window": window, "field": int(field)}
    elif arguments.mode == "cancel":
        clicked = click(window, IDCANCEL)
        report = {"ok": clicked, "code": "CLICKED_CANCEL", "window": window}
    else:
        posted = user32.PostMessageW(window, WM_CLOSE, 0, ctypes.c_ssize_t(0))
        report = {"ok": bool(posted), "code": "POSTED_CLOSE", "window": window}

    print(json.dumps(report))
    return 0 if report["ok"] else 4


if __name__ == "__main__":
    sys.exit(main())
