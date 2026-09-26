"""Direct AppContainer access check for publisher safe-text ACLs."""

import json
import os
import sys


selected, report, late, raw_ocr, decisions, package = sys.argv[1:]


def readable(path):
    try:
        with open(path, "rb") as stream:
            stream.read(1)
        return True
    except PermissionError:
        return False


def listable(path):
    try:
        os.listdir(path)
        return True
    except PermissionError:
        return False


print(json.dumps({
    "selectedRead": readable(selected),
    "reportRead": readable(report),
    "lateRead": readable(late),
    "rawOcrRead": readable(raw_ocr),
    "decisionsRead": readable(decisions),
    "packageList": listable(package),
}, separators=(",", ":")))
