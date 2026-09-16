import json
from pathlib import Path
import subprocess
import sys
import unittest


CORE = Path(__file__).parents[1] / "desensitizer_core" / "__main__.py"
EXPECTED = {"protocol": "t01.1-self-check.v1", "python": "3.12.10", "status": "ok"}


class SelfCheckTests(unittest.TestCase):
    def run_core(self, *arguments: str) -> subprocess.CompletedProcess[str]:
        return subprocess.run(
            [sys.executable, str(CORE), *arguments],
            shell=False,
            check=False,
            capture_output=True,
            text=True,
        )

    def test_self_check_is_exact_and_quiet(self) -> None:
        result = self.run_core("--self-check")

        self.assertEqual(result.returncode, 0)
        self.assertEqual(json.loads(result.stdout), EXPECTED)
        self.assertEqual(result.stdout.strip(), json.dumps(EXPECTED, separators=(",", ":"), sort_keys=True))
        self.assertEqual(result.stderr, "")

    def test_extra_arguments_are_rejected(self) -> None:
        result = self.run_core("--self-check", "extra")

        self.assertEqual(result.returncode, 2)
        self.assertEqual(result.stdout, "")
        self.assertIn("usage:", result.stderr)


if __name__ == "__main__":
    unittest.main()
