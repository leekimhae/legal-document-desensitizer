# Native replacement error reference

The recorded inner HResult`0x80070497` maps to Win32`1175`. Microsoft's [ReplaceFile documentation](https://learn.microsoft.com/en-us/windows/win32/api/winbase/nf-winbase-replacefilea) names that code `ERROR_UNABLE_TO_REMOVE_REPLACED` and describes failure to delete the file being replaced.

This does not identify antivirus, a sharing violation or a permanent permission problem. In our exact synthetic failure, the previous completed write was rolled back and all eleven target hashes matched their original values. That state comes from local hash inspection, not an assumption from the documentation.
