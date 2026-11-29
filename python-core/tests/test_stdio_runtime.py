"""Owned Windows handles test real child redirection without AppContainer or models."""
import ctypes
from ctypes import wintypes
import json
import os
from pathlib import Path
import struct
import subprocess
import sys
import tempfile
import unittest
import uuid

sys.dont_write_bytecode = True
REPO = Path(__file__).absolute().parents[2]
sys.path.insert(0, str(REPO / "python-core"))
ENVIRONMENT_KEY = "CASE_REDACTOR_QUIET_HANDLE"
PRIVATE = b"PRIVATE_STDIO_SENTINEL"


def framed(value):
    body = json.dumps(value, separators=(",", ":")).encode("utf-8")
    return struct.pack(">I", len(body)) + body


def frames(body):
    result = []
    while body:
        if len(body) < 4:
            raise AssertionError("incomplete safe frame")
        size = struct.unpack(">I", body[:4])[0]
        if not 0 < size <= 1048576 or len(body) < 4 + size:
            raise AssertionError("invalid safe frame")
        result.append(json.loads(body[4:4 + size]))
        body = body[4 + size:]
    return result


NOISE = '''
def noisy():
    import ctypes, logging, warnings
    from ctypes import wintypes
    print("PRIVATE_STDIO_SENTINEL", flush=True)
    print("PRIVATE_STDIO_SENTINEL", file=sys.stderr, flush=True)
    logging.error("PRIVATE_STDIO_SENTINEL")
    warnings.warn("PRIVATE_STDIO_SENTINEL")
    os.write(1, b"PRIVATE_STDIO_SENTINEL")
    os.write(2, b"PRIVATE_STDIO_SENTINEL")
    kernel = ctypes.WinDLL("kernel32", use_last_error=True)
    kernel.GetStdHandle.argtypes = [wintypes.DWORD]
    kernel.GetStdHandle.restype = wintypes.HANDLE
    kernel.WriteFile.argtypes = [wintypes.HANDLE, ctypes.c_void_p, wintypes.DWORD,
                               ctypes.POINTER(wintypes.DWORD), ctypes.c_void_p]
    kernel.WriteFile.restype = wintypes.BOOL
    for number in (-11, -12):
        written = wintypes.DWORD()
        if not kernel.WriteFile(kernel.GetStdHandle(number), b"PRIVATE_STDIO_SENTINEL", 22,
                                ctypes.byref(written), None):
            raise RuntimeError("PRIVATE_STDIO_SENTINEL")
'''


@unittest.skipUnless(os.name == "nt", "real inherited Windows handles")
class StdioRuntimeTests(unittest.TestCase):
    def kernel(self):
        kernel = ctypes.WinDLL("kernel32", use_last_error=True)
        kernel.GetFileType.argtypes = [wintypes.HANDLE]
        kernel.GetFileType.restype = wintypes.DWORD
        return kernel

    def child(self, script, *, value=None, fd=None, request=None):
        import msvcrt
        env = os.environ.copy()
        env.pop(ENVIRONMENT_KEY, None)
        startup = subprocess.STARTUPINFO()
        handle = msvcrt.get_osfhandle(fd) if fd is not None else None
        if handle is not None:
            os.set_handle_inheritable(handle, True)
            startup.lpAttributeList = {"handle_list": [handle]}
            if value is None:
                value = str(handle)
        if value is not None:
            env[ENVIRONMENT_KEY] = value
        bootstrap = "import sys,os\nsys.dont_write_bytecode=True\nsys.path.insert(0," + repr(str(REPO / "python-core")) + ")\n"
        try:
            process = subprocess.Popen([sys.executable, "-I", "-B", "-c", bootstrap + script],
                stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                env=env, close_fds=True, startupinfo=startup)
        finally:
            if handle is not None:
                os.set_handle_inheritable(handle, False)
        try:
            if request is not None:
                process.stdin.write(framed(request))
                process.stdin.flush()
            process.wait(timeout=10)
            output, error = process.stdout.read(), process.stderr.read()
            self.assertNotIn(PRIVATE, output + error)
            self.assertEqual(error, b"")
            return process.returncode, output
        finally:
            if process.poll() is None:
                process.kill()
            process.wait(timeout=5)
            for stream in (process.stdin, process.stdout, process.stderr):
                stream.close()

    def request(self, method):
        return dict(protocolVersion=1, type="request", requestId=str(uuid.uuid4()),
            caseId=str(uuid.uuid4()), jobId=str(uuid.uuid4()), method=method, params={}, timeoutMs=30000)

    def worker_script(self, worker, *, deny_nul=True, noise=True):
        script = "from desensitizer_core import " + worker + " as w\n"
        if deny_nul:
            script += r'''
real_open = os.open
def deny_open(path, *args, **kwargs):
    if os.fspath(path) in (os.devnull, r"\\.\NUL"):
        raise PermissionError("PRIVATE_STDIO_SENTINEL")
    return real_open(path, *args, **kwargs)
os.open = deny_open
'''
        if noise:
            script += NOISE
            if worker == "sidecar_worker":
                script += '''
original_run = w.run_worker
def run_noisy(source, output, cwd):
    noisy()
    if "CASE_REDACTOR_QUIET_HANDLE" in os.environ:
        raise RuntimeError("PRIVATE_STDIO_SENTINEL")
    return original_run(source, output, cwd)
w.run_worker = run_noisy
'''
            else:
                script += '''
def initialize(progress):
    noisy()
    if "CASE_REDACTOR_QUIET_HANDLE" in os.environ:
        raise RuntimeError("PRIVATE_STDIO_SENTINEL")
    progress("checking", 10)
    progress("loading-model", 40)
    return dict(w._READY, modelRevision="a" * 64, productionReady=False)
w.initialize = initialize
'''
        elif worker == "mineru_worker":
            script += '''
def initialize(progress):
    progress("checking", 10)
    progress("loading-model", 40)
    return dict(w._READY, modelRevision="a" * 64, productionReady=False)
w.initialize = initialize
'''
        script += '''
try:
    code = w.main()
except BaseException:
    code = 2
os._exit(code)
'''
        return script

    def test_shared_redirection_is_implemented(self):
        self.assertTrue((REPO / "python-core/desensitizer_core/stdio_runtime.py").is_file(),
                        "shared inherited quiet handle runtime is missing")

    def test_each_worker_uses_inherited_nul_when_opening_nul_is_denied_and_keeps_all_noise_private(self):
        for worker, method in (("sidecar_worker", "core.status"), ("mineru_worker", "mineru.initialize")):
            with self.subTest(worker=worker), open(r"\\.\NUL", "wb", buffering=0) as sink:
                import msvcrt
                self.assertEqual(self.kernel().GetFileType(msvcrt.get_osfhandle(sink.fileno())), 2)
                request = self.request(method)
                code, output = self.child(self.worker_script(worker), fd=sink.fileno(), request=request)
                self.assertEqual(code, 0)
                actual = frames(output)
                self.assertEqual(actual[0]["type"], "progress")
                self.assertEqual(actual[0]["stage"], "starting")
                self.assertEqual(actual[0]["sequence"], 1)
                self.assertEqual(actual[0]["requestId"], request["requestId"])
                self.assertEqual(actual[-1]["type"], "result")
                self.assertEqual(actual[-1]["result"], {"core": "ready"} if worker == "sidecar_worker"
                    else {"engine": "mineru", "state": "ready", "device": "cpu",
                          "modelRevision": "a" * 64, "productionReady": False})

    def test_absent_handle_keeps_the_existing_nul_mode(self):
        for worker, method in (("sidecar_worker", "core.status"), ("mineru_worker", "mineru.initialize")):
            with self.subTest(worker=worker):
                code, output = self.child(self.worker_script(worker, deny_nul=False), request=self.request(method))
                self.assertEqual(code, 0)
                self.assertEqual(frames(output)[0]["stage"], "starting")

    def test_bad_decimal_values_fail_closed_without_frames_or_exception_text(self):
        for value in ("", "0", "-1", "+4", " 4", "4 ", "04", "0x4", "４", "18446744073709551616", "18446744073709551615"):
            for worker in ("sidecar_worker", "mineru_worker"):
                with self.subTest(value=value, worker=worker):
                    method = "core.status" if worker == "sidecar_worker" else "mineru.initialize"
                    code, output = self.child(self.worker_script(worker, deny_nul=False, noise=False),
                                              value=value, request=self.request(method))
                    self.assertEqual((code, output), (2, b""))

    def test_pipe_and_disk_handles_are_rejected_by_both_workers(self):
        read_fd, write_fd = os.pipe()
        try:
            with tempfile.TemporaryFile() as disk:
                for fd in (write_fd, disk.fileno()):
                    for worker in ("sidecar_worker", "mineru_worker"):
                        with self.subTest(worker=worker, device="pipe" if fd == write_fd else "disk"):
                            method = "core.status" if worker == "sidecar_worker" else "mineru.initialize"
                            code, output = self.child(self.worker_script(worker, deny_nul=False, noise=False),
                                                      fd=fd, request=self.request(method))
                            self.assertEqual((code, output), (2, b""))
        finally:
            os.close(write_fd)
            os.close(read_fd)

    def test_closed_inherited_handle_is_rejected_by_both_workers(self):
        close_handle = r'''
import ctypes
from ctypes import wintypes
kernel = ctypes.WinDLL("kernel32", use_last_error=True)
kernel.CloseHandle.argtypes = [wintypes.HANDLE];kernel.CloseHandle.restype = wintypes.BOOL
if not kernel.CloseHandle(int(os.environ["CASE_REDACTOR_QUIET_HANDLE"])):
    os._exit(3)
'''
        for worker, method in (("sidecar_worker", "core.status"), ("mineru_worker", "mineru.initialize")):
            with self.subTest(worker=worker), open(r"\\.\NUL", "wb", buffering=0) as sink:
                code, output = self.child(close_handle + self.worker_script(worker, deny_nul=False, noise=False),
                                          fd=sink.fileno(), request=self.request(method))
                self.assertEqual((code, output), (2, b""))

    def test_rejected_pipe_handle_and_protected_fd_are_closed_and_internal_env_is_removed(self):
        read_fd, write_fd = os.pipe()
        script = r'''
import ctypes, msvcrt
from ctypes import wintypes
try:
    from desensitizer_core.stdio_runtime import redirect_standard_output
except BaseException:
    os._exit(2)
kernel = ctypes.WinDLL("kernel32", use_last_error=True)
kernel.GetFileType.argtypes = [wintypes.HANDLE];kernel.GetFileType.restype = wintypes.DWORD
kernel.GetCurrentProcess.restype = wintypes.HANDLE
kernel.GetProcessHandleCount.argtypes = [wintypes.HANDLE, ctypes.POINTER(wintypes.DWORD)]
handle = int(os.environ["CASE_REDACTOR_QUIET_HANDLE"])
before = wintypes.DWORD();after = wintypes.DWORD()
kernel.GetProcessHandleCount(kernel.GetCurrentProcess(), ctypes.byref(before))
try:
    redirect_standard_output()
except BaseException:
    kernel.GetProcessHandleCount(kernel.GetCurrentProcess(), ctypes.byref(after))
    closed = kernel.GetFileType(handle) == 0
    ok = closed and after.value == before.value - 1 and "CASE_REDACTOR_QUIET_HANDLE" not in os.environ
    os.write(1, b'{"closed":true}\n' if ok else b'{"closed":false}\n')
    os._exit(0)
os._exit(3)
'''
        try:
            code, output = self.child(script, fd=write_fd)
            self.assertEqual(code, 0)
            self.assertEqual(json.loads(output), {"closed": True})
        finally:
            os.close(write_fd)
            os.close(read_fd)

    def test_failed_setup_closes_inherited_sink_and_temporary_protocol_descriptor(self):
        script = r'''
import ctypes, msvcrt
from ctypes import wintypes
from desensitizer_core.stdio_runtime import redirect_standard_output
kernel = ctypes.WinDLL("kernel32", use_last_error=True)
kernel.GetFileType.argtypes = [wintypes.HANDLE];kernel.GetFileType.restype = wintypes.DWORD
kernel.GetCurrentProcess.restype = wintypes.HANDLE
kernel.GetProcessHandleCount.argtypes = [wintypes.HANDLE, ctypes.POINTER(wintypes.DWORD)]
handle = int(os.environ["CASE_REDACTOR_QUIET_HANDLE"])
report = os.dup(1)
before = wintypes.DWORD();after = wintypes.DWORD()
kernel.GetProcessHandleCount(kernel.GetCurrentProcess(), ctypes.byref(before))
def deny(*args, **kwargs):
    raise PermissionError("PRIVATE_STDIO_SENTINEL")
MODE
try:
    redirect_standard_output()
except BaseException:
    kernel.GetProcessHandleCount(kernel.GetCurrentProcess(), ctypes.byref(after))
    ok = kernel.GetFileType(handle) == 0 and after.value == before.value - 1 and "CASE_REDACTOR_QUIET_HANDLE" not in os.environ
    os.write(report, b'{"closed":true}\n' if ok else b'{"closed":false}\n')
    os.close(report)
    os._exit(0)
os._exit(3)
'''
        modes = {
            "protocol-dup": "os.dup = deny",
            "crt-redirect": "os.dup2 = deny",
            "crt-takeover": "msvcrt.open_osfhandle = deny",
            "win32-redirect": "kernel.SetStdHandle = lambda *args: 0\nctypes.WinDLL = lambda *args, **kwargs: kernel",
            "crt-redirect-stderr": '''
real_dup2 = os.dup2
redirect_calls = 0
def redirect_second(*args, **kwargs):
    global redirect_calls
    redirect_calls += 1
    if redirect_calls == 2:
        return deny()
    return real_dup2(*args, **kwargs)
os.dup2 = redirect_second
''',
            "win32-redirect-stderr": '''
real_set = kernel.SetStdHandle
real_set.argtypes = [wintypes.DWORD, wintypes.HANDLE];real_set.restype = wintypes.BOOL
redirect_calls = 0
def redirect_second(*args):
    global redirect_calls
    redirect_calls += 1
    return 0 if redirect_calls == 2 else real_set(*args)
kernel.SetStdHandle = redirect_second
ctypes.WinDLL = lambda *args, **kwargs: kernel
''',
        }
        for mode, body in modes.items():
            with self.subTest(mode=mode), open(r"\\.\NUL", "wb", buffering=0) as sink:
                code, output = self.child(script.replace("MODE", body), fd=sink.fileno())
                self.assertEqual(code, 0)
                self.assertEqual(json.loads(output), {"closed": True})


if __name__ == "__main__":
    unittest.main()
