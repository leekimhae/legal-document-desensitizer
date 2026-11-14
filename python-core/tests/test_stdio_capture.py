"""Exercise real Windows output handles without models or parsing jobs."""
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest


REPO = Path(__file__).absolute().parents[2]


@unittest.skipUnless(os.name == "nt", "Windows inherited handles")
class CapturedOutputTests(unittest.TestCase):
    def test_separate_library_streams_survive_abrupt_exit_without_polluting_protocol(self):
        import msvcrt

        with tempfile.TemporaryDirectory() as temporary:
            stdout_path = Path(temporary) / "worker.stdout.log"
            stderr_path = Path(temporary) / "worker.stderr.log"
            with stdout_path.open("xb", buffering=0) as output, stderr_path.open("xb", buffering=0) as error:
                handles = [msvcrt.get_osfhandle(stream.fileno()) for stream in (output, error)]
                for handle in handles:
                    os.set_handle_inheritable(handle, True)
                environment = os.environ.copy()
                environment.pop("CASE_REDACTOR_QUIET_HANDLE", None)
                environment["CASE_REDACTOR_STDOUT_HANDLE"] = str(handles[0])
                environment["CASE_REDACTOR_STDERR_HANDLE"] = str(handles[1])
                startup = subprocess.STARTUPINFO()
                startup.lpAttributeList = {"handle_list": handles}
                script = r'''
import os, sys, ctypes, faulthandler
from ctypes import wintypes
sys.dont_write_bytecode = True
sys.path.insert(0, ROOT)
from desensitizer_core.stdio_runtime import redirect_standard_output
wire = redirect_standard_output()
if not faulthandler.is_enabled():
    os._exit(75)
os.write(wire, b"protocol-only\n")
os.write(1, b"stdout-native\n")
os.write(2, b"stderr-native\n")
print("stdout-python", flush=True)
print("stderr-python", file=sys.stderr, flush=True)
kernel = ctypes.WinDLL("kernel32", use_last_error=True)
kernel.GetStdHandle.argtypes = [wintypes.DWORD]
kernel.GetStdHandle.restype = wintypes.HANDLE
kernel.WriteFile.argtypes = [wintypes.HANDLE, ctypes.c_void_p, wintypes.DWORD, ctypes.POINTER(wintypes.DWORD), ctypes.c_void_p]
kernel.WriteFile.restype = wintypes.BOOL
for code, text in ((-11, b"stdout-win32\n"), (-12, b"stderr-win32\n")):
    count = wintypes.DWORD()
    if not kernel.WriteFile(kernel.GetStdHandle(wintypes.DWORD(code)), text, len(text), ctypes.byref(count), None):
        os._exit(74)
def trace_probe():
    faulthandler.dump_traceback(file=sys.stderr, all_threads=True)
trace_probe()
os._exit(73)
'''.replace("ROOT", repr(str(REPO / "python-core")))
                try:
                    process = subprocess.run([sys.executable, "-I", "-B", "-u", "-c", script],
                        env=environment, startupinfo=startup, close_fds=True, capture_output=True, timeout=15)
                finally:
                    for handle in handles:
                        os.set_handle_inheritable(handle, False)
            self.assertEqual(process.returncode, 73, process.stderr)
            self.assertEqual(process.stdout, b"protocol-only\n")
            self.assertEqual(process.stderr, b"")
            self.assertEqual(stdout_path.read_bytes().replace(b"\r\n", b"\n"),
                b"stdout-native\nstdout-python\nstdout-win32\n")
            stderr = stderr_path.read_bytes().replace(b"\r\n", b"\n")
            self.assertTrue(stderr.startswith(b"stderr-native\nstderr-python\nstderr-win32\n"))
            self.assertIn(b"in trace_probe", stderr)


if __name__ == "__main__":
    unittest.main()
