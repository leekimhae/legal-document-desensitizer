"""The Win32 acceptance driver must wait for the controls it will press."""

import importlib.util
from pathlib import Path
from types import SimpleNamespace
import unittest
from unittest.mock import patch


DRIVER = Path(__file__).resolve().parents[2] / "tools" / "acceptance" / "answer-secret-prompt.py"
spec = importlib.util.spec_from_file_location("answer_secret_prompt", DRIVER)
driver = importlib.util.module_from_spec(spec)
spec.loader.exec_module(driver)


class ReadyWindowTests(unittest.TestCase):
    def test_waits_for_cancel_button_after_parent_window_appears(self):
        class User32:
            probes = 0

            def FindWindowW(self, _window_class, _title):
                return 123

            def GetDlgItem(self, _window, control_id):
                self.probes += 1
                return 0 if self.probes < 3 else 456

        user32 = User32()
        clock = SimpleNamespace(now=0.0)
        fake_time = SimpleNamespace(
            monotonic=lambda: clock.now,
            sleep=lambda seconds: setattr(clock, "now", clock.now + seconds),
        )
        with patch.object(driver, "user32", user32), patch.object(driver, "time", fake_time):
            self.assertEqual(driver.find_ready_window(1.0, (driver.IDCANCEL,)), 123)
        self.assertEqual(user32.probes, 3)

    def test_unready_button_times_out(self):
        user32 = SimpleNamespace(FindWindowW=lambda *_: 123, GetDlgItem=lambda *_: 0)
        clock = SimpleNamespace(now=0.0)
        fake_time = SimpleNamespace(
            monotonic=lambda: clock.now,
            sleep=lambda seconds: setattr(clock, "now", clock.now + seconds),
        )
        with patch.object(driver, "user32", user32), patch.object(driver, "time", fake_time):
            self.assertIsNone(driver.find_ready_window(0.05, (driver.IDCANCEL,)))


if __name__ == "__main__":
    unittest.main()
