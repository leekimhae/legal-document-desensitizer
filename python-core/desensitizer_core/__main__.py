import json
import sys


PAYLOAD = {"protocol": "t01.1-self-check.v1", "python": "3.12.10", "status": "ok"}


def main(argv: list[str]) -> int:
    if argv != ["--self-check"]:
        print("usage: python __main__.py --self-check", file=sys.stderr)
        return 2

    print(json.dumps(PAYLOAD, ensure_ascii=True, separators=(",", ":"), sort_keys=True))
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
