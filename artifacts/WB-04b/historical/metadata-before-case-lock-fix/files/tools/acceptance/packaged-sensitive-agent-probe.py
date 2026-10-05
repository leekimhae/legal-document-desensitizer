"""QA probe reports OS open results only, never document bytes."""
import json
import os
import sys


def readable(path):
    try:
        fd = os.open(path, os.O_RDONLY)
        os.close(fd)
        return True
    except PermissionError:
        return False


print(json.dumps({"publicationRead": readable(sys.argv[1]),
                  "privateRead": readable(sys.argv[2])}, separators=(",", ":")))
