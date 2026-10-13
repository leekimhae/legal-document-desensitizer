from pathlib import Path
import sys


try:
    Path(sys.argv[1]).read_bytes()
except PermissionError:
    raise SystemExit(13)

raise SystemExit(0)
