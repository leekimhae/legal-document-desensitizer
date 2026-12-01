"""Create publisher-owned objects with an ACL for this AppContainer alone.

The chosen publication parent grants only non-inheriting creation rights. A new
staging directory or journal sibling therefore needs its own DACL at creation;
granting an inherited ACE on the parent would expose unrelated existing files.
"""
import ctypes
import os
import re
import sys

if sys.platform == 'win32':
    import msvcrt


class JobAclError(OSError):
    pass


class _SecurityAttributes(ctypes.Structure):
    _fields_ = [('length', ctypes.c_uint32), ('descriptor', ctypes.c_void_p),
                ('inherit', ctypes.c_int)]


def _winerror(stage):
    return JobAclError('%s: Windows error %d' % (stage, ctypes.get_last_error()))


def current_appcontainer_sid():
    """Return the process token's AppContainer SID; refuse ordinary processes."""
    if sys.platform == 'darwin':
        sid = os.environ.get('CASE_REDACTOR_SANDBOX_ID', '')
        if not re.fullmatch(r'darwin-sandbox-[a-f0-9]{16,64}', sid) or os.geteuid() == 0:
            raise JobAclError('publisher requires a non-root macOS sandbox')
        return sid
    if os.name != 'nt':
        raise JobAclError('publisher requires Windows AppContainer')
    kernel = ctypes.WinDLL('kernel32', use_last_error=True)
    advapi = ctypes.WinDLL('advapi32', use_last_error=True)
    kernel.GetCurrentProcess.restype = ctypes.c_void_p
    advapi.OpenProcessToken.argtypes = [ctypes.c_void_p, ctypes.c_uint32,
                                       ctypes.POINTER(ctypes.c_void_p)]
    advapi.GetTokenInformation.argtypes = [ctypes.c_void_p, ctypes.c_uint32,
                                           ctypes.c_void_p, ctypes.c_uint32,
                                           ctypes.POINTER(ctypes.c_uint32)]
    advapi.GetTokenInformation.restype = ctypes.c_int
    kernel.CloseHandle.argtypes = [ctypes.c_void_p]
    token = ctypes.c_void_p()
    if not advapi.OpenProcessToken(kernel.GetCurrentProcess(), 0x0008,
                                   ctypes.byref(token)):
        raise _winerror('OpenProcessToken')
    try:
        required = ctypes.c_uint32()
        is_container = ctypes.c_uint32()
        if not advapi.GetTokenInformation(token, 29, ctypes.byref(is_container),
                                          ctypes.sizeof(is_container),
                                          ctypes.byref(required)):
            raise _winerror('TokenIsAppContainer')
        if is_container.value != 1:
            raise JobAclError('publisher process is not an AppContainer')
        advapi.GetTokenInformation(token, 31, None, 0, ctypes.byref(required))
        if required.value < ctypes.sizeof(ctypes.c_void_p) or required.value > 4096:
            raise JobAclError('invalid AppContainer token size')
        buffer = ctypes.create_string_buffer(required.value)
        if not advapi.GetTokenInformation(token, 31, buffer, required.value,
                                          ctypes.byref(required)):
            raise _winerror('TokenAppContainerSid')
        sid_pointer = ctypes.c_void_p.from_buffer(buffer).value
        if not sid_pointer:
            raise JobAclError('AppContainer token lacks SID')
        advapi.ConvertSidToStringSidW.argtypes = [ctypes.c_void_p,
                                                  ctypes.POINTER(ctypes.c_void_p)]
        sid_text = ctypes.c_void_p()
        if not advapi.ConvertSidToStringSidW(sid_pointer, ctypes.byref(sid_text)):
            raise _winerror('ConvertSidToStringSidW')
        try:
            return ctypes.wstring_at(sid_text.value)
        finally:
            kernel.LocalFree.argtypes = [ctypes.c_void_p]
            kernel.LocalFree(sid_text)
    finally:
        kernel.CloseHandle(token)


def require_job_sid(sid):
    if sys.platform == 'darwin':
        if not isinstance(sid, str) or current_appcontainer_sid() != sid:
            raise JobAclError('publisher sandbox ID does not match its process')
        return
    if not isinstance(sid, str) or not re.fullmatch(r'S-1-15-2(?:-\d+){7}', sid):
        raise JobAclError('invalid publisher SID')
    if current_appcontainer_sid() != sid:
        raise JobAclError('publisher SID does not match its process token')


def _security(sid, directory):
    require_job_sid(sid)
    advapi = ctypes.WinDLL('advapi32', use_last_error=True)
    advapi.ConvertStringSecurityDescriptorToSecurityDescriptorW.argtypes = [
        ctypes.c_wchar_p, ctypes.c_uint32, ctypes.POINTER(ctypes.c_void_p),
        ctypes.c_void_p]
    flags = 'OICI' if directory else ''
    # OW keeps the object recoverable by its owner; SY permits OS recovery. The
    # job SID applies only to this newly created object and its descendants.
    sddl = 'D:P(A;%s;FA;;;%s)(A;%s;FA;;;OW)(A;%s;FA;;;SY)' % (
        flags, sid, flags, flags)
    descriptor = ctypes.c_void_p()
    if not advapi.ConvertStringSecurityDescriptorToSecurityDescriptorW(
            sddl, 1, ctypes.byref(descriptor), None):
        raise _winerror('ConvertStringSecurityDescriptorToSecurityDescriptorW')
    return descriptor, _SecurityAttributes(
        ctypes.sizeof(_SecurityAttributes), descriptor, 0)


def create_directory(path, sid):
    """Create one new staging directory with a job-only inheritable DACL."""
    if sys.platform == 'darwin':
        require_job_sid(sid)
        os.mkdir(path, 0o700)
        os.chmod(path, 0o700)
        return
    descriptor, attributes = _security(sid, True)
    kernel = ctypes.WinDLL('kernel32', use_last_error=True)
    kernel.CreateDirectoryW.argtypes = [ctypes.c_wchar_p,
                                        ctypes.POINTER(_SecurityAttributes)]
    kernel.CreateDirectoryW.restype = ctypes.c_int
    kernel.LocalFree.argtypes = [ctypes.c_void_p]
    try:
        if not kernel.CreateDirectoryW(path, ctypes.byref(attributes)):
            raise _winerror('CreateDirectoryW')
    finally:
        kernel.LocalFree(descriptor)


def create_file(path, sid):
    """Create one new `.next` file with delete permission for atomic replace."""
    if sys.platform == 'darwin':
        require_job_sid(sid)
        flags = os.O_WRONLY | os.O_CREAT | os.O_EXCL | getattr(os, 'O_NOFOLLOW', 0)
        fd = os.open(path, flags, 0o600)
        try:
            return os.fdopen(fd, 'wb')
        except BaseException:
            os.close(fd)
            raise
    descriptor, attributes = _security(sid, False)
    kernel = ctypes.WinDLL('kernel32', use_last_error=True)
    kernel.CreateFileW.argtypes = [ctypes.c_wchar_p, ctypes.c_uint32,
                                   ctypes.c_uint32,
                                   ctypes.POINTER(_SecurityAttributes),
                                   ctypes.c_uint32, ctypes.c_uint32,
                                   ctypes.c_void_p]
    kernel.CreateFileW.restype = ctypes.c_void_p
    kernel.CloseHandle.argtypes = [ctypes.c_void_p]
    kernel.LocalFree.argtypes = [ctypes.c_void_p]
    try:
        handle = kernel.CreateFileW(path, 0x40010000, 7,
                                    ctypes.byref(attributes), 1, 0x80, None)
        if handle == ctypes.c_void_p(-1).value:
            raise _winerror('CreateFileW')
    finally:
        kernel.LocalFree(descriptor)
    try:
        return os.fdopen(msvcrt.open_osfhandle(handle, os.O_WRONLY | os.O_BINARY),
                         'wb')
    except BaseException:
        kernel.CloseHandle(handle)
        raise
