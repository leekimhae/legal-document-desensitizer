"""One-job private parser. The only public bytes are strictly framed safe metadata.

Main authorizes the material and pins its ancestry; the worker independently checks
the granted file handle, immutable source digest and fixed internal output layout.
No raw document, pathname, library log or exception enters the protocol channel.

Case methods include scan, resolve, vault-seal, manual and region-plan. Only
vault-seal takes a secret, on the second non-JSON frame shape decided by
`read_secret` below.
"""
import sys
sys.dont_write_bytecode = True

import base64
from contextlib import ExitStack
import hashlib
import hmac
import importlib
import json
import os
from pathlib import Path
import queue
import re
import stat
import struct
import threading
import time
import traceback
import uuid

# Isolated embedded Python excludes the script directory and ignores PYTHONPATH.
# Only this fixed installation package root is added, never cwd or caller paths.
_CORE_ROOT = str(Path(__file__).absolute().parents[1])
if _CORE_ROOT not in sys.path:
    sys.path.insert(0, _CORE_ROOT)
from desensitizer_core.stdio_runtime import redirect_standard_output
MAX_INPUT_BYTES = 32 * 1024 * 1024
MAX_OUTPUT_BYTES = 32 * 1024 * 1024
MAX_FRAME_BYTES = 1048576
MAX_SECRET_BYTES = 4096
_UUID = re.compile(r"[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\Z")
_HASH = re.compile(r"[0-9a-f]{64}\Z")
_NATIVE_ID = re.compile(r"[0-9a-f]{8}:[0-9a-f]{16}\Z")
_IDENTITY = {"protocolVersion", "requestId", "caseId", "jobId"}
_ERRORS = {"PROTOCOL_ERROR": "通信协议校验失败。", "INTERNAL_ERROR": "操作未能完成。",
           "CANCELLED": "操作已取消。", "TIMEOUT": "操作已超时。",
           "RESOURCE_LIMIT": "请求数量已达上限。",
           "PDF_ENCRYPTED": "PDF 已加密，无法读取。", "INVALID_PDF": "PDF 文件无效或已损坏。",
           "DOCUMENT_LIMIT_EXCEEDED": "文档超出处理限制。",
           "MARKITDOWN_RUNTIME_INTEGRITY": "MarkItDown 运行环境完整性校验失败。"}
_SAMPLE_ERRORS = frozenset(("PDF_ENCRYPTED", "INVALID_PDF", "DOCUMENT_LIMIT_EXCEEDED",
                            "MARKITDOWN_RUNTIME_INTEGRITY"))
# An engine code travels with its own name and no catalogue entry of ours: the
# message a user sees for `SENSITIVE_VAULT_*` belongs to the layer that raised
# it (§4.3.1), and inventing a second message here would be a second reading of
# one refusal.  This is the placeholder for the frame only.
_ENGINE_MESSAGE = "操作未能完成。"
# The case methods share one param shape: a case root to read from, one job
# output directory to write to, both pinned by identity, and an opaque `input`
# carrying the stage's own vocabulary.  The host checks the two identities and
# the two paths; what `input` may contain is this module's business.
_CASE_METHODS = ("sensitive.migrate-vault", "sensitive.audit-read", "sensitive.audit-verify", "sensitive.recovery-session", "sensitive.signature", "sensitive.scan", "sensitive.resolve", "sensitive.vault-seal",
                 "sensitive.manual", "sensitive.region-plan", "sensitive.region-final-plan",
                 "sensitive.region-render", "sensitive.publish-safe-text")
_CASE_PARAMS = frozenset(("inputPath", "outputPath", "inputIdentity", "outputDirectoryIdentity",
                          "format", "sourceSha256", "input"))
_PUBLISH_METHODS = ("publish.inspect", "publish.recover", "publish.rollback", "publish.publish",
                    "publish.plan", "publish.prepare")
_PUBLISH_PARAMS = frozenset(("rootPath", "rootIdentity", "rootKey"))
_PUBLISH_FILE = re.compile(r"documents/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.md\Z")
_PUBLISH_FILE_BUDGET = 1_048_576
_AGENT_METHOD = "agent.read-material"
_WINDOWS_RENAME_RETRY = os.name == "nt"
_WINDOWS_RENAME_WINERRORS = frozenset((5, 32, 33))
_WINDOWS_RENAME_RETRY_DELAYS = (0.01, 0.02, 0.03, 0.04, 0.05)
_SECRET_LABEL = b"SEN1"
# The readings a case-level scan receipt carries about the *run* rather than about
# any one document.  Taken from the engine's own per-text receipt rather than
# retyped from the policy, so "which rules produced these findings" is evidence
# the scanner produced and not a second opinion this module holds.
_CASE_SCAN_PROVENANCE = ("ruleSetVersion", "policyVersion", "foldingVersion", "enabled", "disabled")


def convert_document(data, format):
    # Import third-party integration only after main has protected all output
    # handles. Import-time logs and failures must be just as private as parsing.
    from desensitizer_core.markitdown_runtime import REPO, activate_runtime, is_confined_job
    if is_confined_job():
        activate_runtime(ancestry_boundary=REPO)
    from desensitizer_core.markitdown_adapter import convert_document as convert
    return convert(data, format)


def sample_pdf_document(data):
    from desensitizer_core.markitdown_runtime import REPO, activate_runtime, is_confined_job
    if is_confined_job():
        activate_runtime(ancestry_boundary=REPO)
    from desensitizer_core.markitdown_adapter import sample_pdf
    return sample_pdf(data)


class ProtocolError(Exception):
    def __init__(self):
        super().__init__("PROTOCOL_ERROR")


class WorkerError(Exception):
    def __init__(self, code="INTERNAL_ERROR"):
        self.code = code if code in _ERRORS else "INTERNAL_ERROR"
        super().__init__(self.code)


class EngineError(Exception):
    """An engine's own code, carried to Main unchanged.

    §4.3.1 splits the two tables on purpose: the IPC set above is this worker's
    vocabulary, while `SENSITIVE_VAULT_*`, `SENSITIVE_POLICY_*` and their
    siblings belong to the engine and are *passed through* by Main.  Folding an
    engine code into `WorkerError` would silently rewrite it to
    `INTERNAL_ERROR` - the refusal would still happen, and the lawyer would be
    told the wrong reason - so the two are separate classes and the wire
    distinguishes them by which of the two a caller raised.
    """

    def __init__(self, code):
        if type(code) is not str or not re.fullmatch(r"[A-Z][A-Z0-9_]*", code):
            raise WorkerError("INTERNAL_ERROR")
        self.code = code
        super().__init__(self.code)


def _object(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise ProtocolError()
        result[key] = value
    return result


def _read_exact(stream, length):
    data = bytearray()
    while len(data) < length:
        chunk = stream.read(length - len(data))
        if not chunk:
            raise ProtocolError()
        data.extend(chunk)
    return bytes(data)


def _uuid(value):
    return type(value) is str and _UUID.fullmatch(value) is not None


def _validate_sealed_publish_params(request):
    """Keep the publisher frame to digest and native-identity references only."""
    params = request["params"]
    planned = request["method"] == "publish.plan"
    prepared = request["method"] == "publish.prepare"
    expected = ({"releaseId", "safeText", "safePages"} if planned else
                (set() if prepared else _PUBLISH_PARAMS) | {"releaseId", "sourcePlanDigest", "indexDigest",
                                   "reportDigest", "safeText", "safePages"})
    if "publicationBinding" in params or prepared:
        expected |= {"publicationBinding"}
        binding = params.get("publicationBinding")
        if (type(binding) is not dict or set(binding) != {"workspaceId", "epochId"}
                or binding["workspaceId"] != request["caseId"] or not _uuid(binding["epochId"])
                or not (planned or prepared)):
            raise ProtocolError()
    if prepared:
        expected |= {"candidate"}
        candidate = params.get("candidate")
        if (type(candidate) is not dict or set(candidate) != {"path", "identity", "files"}
                or type(candidate["path"]) is not str or not 4 <= len(candidate["path"]) <= 1024
                or "\0" in candidate["path"] or type(candidate["identity"]) is not str
                or not _NATIVE_ID.fullmatch(candidate["identity"])):
            raise ProtocolError()
        files = candidate['files']
        if (type(files) is not list or not 3 <= len(files) <= 512 or any(
                type(item) is not dict or set(item) != {'name', 'identity'}
                or type(item['name']) is not str or not re.fullmatch(
                    r'(safety-report\.json|案件材料索引\.md|documents/[a-f0-9-]{36}\.md|assets/[a-f0-9]{64}\.png)', item['name'])
                or type(item['identity']) is not str or not _NATIVE_ID.fullmatch(item['identity']) for item in files)
                or len({item['name'] for item in files}) != len(files)):
            raise ProtocolError()
    if (set(params) != expected
            or not _uuid(params["releaseId"])
            or (not planned and any(type(params[key]) is not str or not _HASH.fullmatch(params[key])
                                    for key in ("sourcePlanDigest", "indexDigest", "reportDigest")))):
        raise ProtocolError()
    package, pages = params["safeText"], params["safePages"]
    if (type(package) is not dict or set(package) != {"packagePath", "packageIdentity",
                                                  "contextDigest", "files"}
            or type(package["packagePath"]) is not str
            or not 4 <= len(package["packagePath"]) <= 1024
            or "\0" in package["packagePath"]
            or type(package["packageIdentity"]) is not str
            or not _NATIVE_ID.fullmatch(package["packageIdentity"])
            or type(package["contextDigest"]) is not str
            or not _HASH.fullmatch(package["contextDigest"])
            or type(package["files"]) is not list
            or not 2 <= len(package["files"]) <= 65
            or type(pages) is not list or len(pages) > 1280):
        raise ProtocolError()
    names = []
    for item in package["files"]:
        if (type(item) is not dict or set(item) != {"name", "bytes", "sha256", "identity"}
                or type(item["name"]) is not str
                or item["name"] != "safety-report.json" and not _PUBLISH_FILE.fullmatch(item["name"])
                or type(item["bytes"]) is not int or item["bytes"] < 0
                or type(item["sha256"]) is not str or not _HASH.fullmatch(item["sha256"])
                or type(item["identity"]) is not str or not _NATIVE_ID.fullmatch(item["identity"])):
            raise ProtocolError()
        names.append(item["name"])
    if names[-1] != "safety-report.json" or len(set(names)) != len(names) \
            or any(name == "safety-report.json" for name in names[:-1]):
        raise ProtocolError()
    seen_pages = set()
    for item in pages:
        if (type(item) is not dict or set(item) != {"sha256", "bytes", "identity"}
                or type(item["sha256"]) is not str or not _HASH.fullmatch(item["sha256"])
                or type(item["bytes"]) is not int or item["bytes"] < 1
                or type(item["identity"]) is not str or not _NATIVE_ID.fullmatch(item["identity"])
                or item["sha256"] in seen_pages):
            raise ProtocolError()
        seen_pages.add(item["sha256"])


def _validate(value):
    if (type(value) is not dict or type(value.get("protocolVersion")) is not int
            or value["protocolVersion"] != 1
            or any(not _uuid(value.get(key)) for key in ("requestId", "jobId", "caseId"))):
        raise ProtocolError()
    if value.get("type") == "cancel":
        if set(value) != _IDENTITY | {"type", "reason"} or value["reason"] not in ("CANCELLED", "TIMEOUT"):
            raise ProtocolError()
    elif value.get('type') == 'recovery.command':
        if set(value) != _IDENTITY | {'type', 'stage', 'data'} or type(value['data']) is not dict:
            raise ProtocolError()
        data = value['data']
        stage = value['stage']
        if stage == 'confirm':
            if (set(data) != {'warningSha256', 'warningText', 'actor'}
                    or type(data['warningSha256']) is not str or not _HASH.fullmatch(data['warningSha256'])
                    or type(data['warningText']) is not str or not 1 <= len(data['warningText']) <= 4096
                    or type(data['actor']) is not str or not 1 <= len(data['actor']) <= 64):
                raise ProtocolError()
        elif stage == 'run':
            from desensitizer_core.sensitive import recovery
            if (set(data) != {'grantId', 'commitContext'} or type(data['grantId']) is not str
                    or re.fullmatch('[a-f0-9]{32}', data['grantId']) is None):
                raise ProtocolError()
            try:
                recovery._commit_context(data['commitContext'])
            except recovery.RecoveryError:
                raise ProtocolError() from None
        elif stage == 'commit':
            if (set(data) != {'containerSha256'} or type(data['containerSha256']) is not str
                    or not _HASH.fullmatch(data['containerSha256'])):
                raise ProtocolError()
        else:
            raise ProtocolError()
    elif value.get("type") == "request":
        if (set(value) != _IDENTITY | {"type", "method", "params", "timeoutMs"}
                or type(value["timeoutMs"]) is not int or not 1 <= value["timeoutMs"] <= 1800000
                or type(value["params"]) is not dict):
            raise ProtocolError()
        params = value["params"]
        if value["method"] == "core.status":
            if params:
                raise ProtocolError()
        elif value['method'] in ('sensitive.audit-read', 'sensitive.audit-verify'):
            _validate_audit_params(params, value['method'] == 'sensitive.audit-verify')
            if value['timeoutMs'] > 60_000:
                raise ProtocolError()
        elif value['method'] == 'sensitive.migrate-vault':
            if (set(params) != {'oldCaseId', 'newCaseId', 'mode', 'envelopeBase64', 'oldSaltRecordBase64', 'newSaltRecordBase64', 'targetEnvelopeBase64'}
                    or not _uuid(params['oldCaseId']) or not _uuid(params['newCaseId'])
                    or params['oldCaseId'] == params['newCaseId'] or params['newCaseId'] != value['caseId']
                    or params['mode'] not in ('reencrypt', 'verify')
                    or (params['mode'] == 'verify') != (params['targetEnvelopeBase64'] is not None)
                    or any(type(params[key]) is not str or not 1 <= len(params[key]) <= maximum
                           for key, maximum in [('envelopeBase64', 700000), ('oldSaltRecordBase64', 8192), ('newSaltRecordBase64', 8192)])
                    or (params['targetEnvelopeBase64'] is not None and (type(params['targetEnvelopeBase64']) is not str or not 1 <= len(params['targetEnvelopeBase64']) <= 700000))
                    or value['timeoutMs'] > 600000):
                raise ProtocolError()
        elif value['method'] == 'sensitive.recovery-session':
            if (set(params) != {'envelopeBase64', 'saltRecordBase64', 'caseRootIdentity',
                               'recoveryDirectoryIdentity', 'inputDigest'}
                    or type(params['envelopeBase64']) is not str or not 1 <= len(params['envelopeBase64']) <= 700_000
                    or type(params['saltRecordBase64']) is not str or not 1 <= len(params['saltRecordBase64']) <= 8192
                    or any(type(params[key]) is not str or not _NATIVE_ID.fullmatch(params[key])
                           for key in ('caseRootIdentity', 'recoveryDirectoryIdentity'))
                    or type(params['inputDigest']) is not str or not _HASH.fullmatch(params['inputDigest'])
                    or value['timeoutMs'] > 600_000):
                raise ProtocolError()
        elif value['method'] == 'sensitive.signature':
            signature_keys = {'manifestBase64', 'manifestSha256', 'report', 'materialReadings',
                              'reviewer', 'signedAt', 'correlationId', 'ledgerBase64'}
            if 'publicationBinding' in params:
                from desensitizer_core.publish import signature_v2
                from desensitizer_core.sensitive.signature import SignatureError
                try:
                    binding = signature_v2._binding(params['publicationBinding'])
                    if binding['workspaceId'] != value['caseId']:
                        raise ValueError()
                except (ValueError, SignatureError):
                    raise ProtocolError() from None
                signature_keys.add('publicationBinding')
            if set(params) != signature_keys \
                    or type(params['manifestBase64']) is not str \
                    or type(params['manifestSha256']) is not str \
                    or not _HASH.fullmatch(params['manifestSha256']) \
                    or type(params['materialReadings']) is not list \
                    or type(params['reviewer']) is not str \
                    or type(params['signedAt']) is not str \
                    or type(params['correlationId']) is not str \
                    or (params['report'] is not None and type(params['report']) is not dict) \
                    or (params['ledgerBase64'] is not None and type(params['ledgerBase64']) is not str):
                raise ProtocolError()
        elif value["method"] in _CASE_METHODS:
            if (set(params) != _CASE_PARAMS
                    or params["format"] != "txt"
                    or type(params["sourceSha256"]) is not str or not _HASH.fullmatch(params["sourceSha256"])
                    or any(type(params[key]) is not str or not _NATIVE_ID.fullmatch(params[key])
                           for key in ("inputIdentity", "outputDirectoryIdentity"))
                    or any(type(params[key]) is not str or not 1 <= len(params[key]) <= 32767
                           or "\0" in params[key] for key in ("inputPath", "outputPath"))
                    or type(params["input"]) is not dict):
                raise ProtocolError()
        elif value["method"] in _PUBLISH_METHODS:
            method = value["method"]
            if method in ("publish.plan", "publish.prepare"):
                _validate_sealed_publish_params(value)
            else:
                expected = _PUBLISH_PARAMS | ({"adopt", "releaseId", "expectedPointerSha256", "expectedManifestSha256"} if method == "publish.recover"
                                              and params.get("adopt") is True else
                                              {"adopt"} if method == "publish.recover" else
                                              {"releaseId"} if method == "publish.rollback" else set())
                if method == "publish.recover" and "publishedWitness" in params:
                    expected = expected | {"publishedWitness"}
                if ((method != "publish.publish" and set(params) != expected)
                        or type(params.get("rootPath")) is not str
                        or not 4 <= len(params["rootPath"]) <= 1024
                        or "\0" in params["rootPath"]
                        or type(params.get("rootIdentity")) is not str
                        or not _NATIVE_ID.fullmatch(params["rootIdentity"])
                        or type(params.get("rootKey")) is not str
                        or not _HASH.fullmatch(params["rootKey"])
                        or (method == "publish.recover" and type(params["adopt"]) is not bool)
                        or (method == "publish.recover" and params["adopt"]
                            and not _uuid(params["releaseId"]))
                        or (method == "publish.recover" and params["adopt"]
                            and params["expectedPointerSha256"] is not None
                            and (type(params["expectedPointerSha256"]) is not str
                                 or not _HASH.fullmatch(params["expectedPointerSha256"])))
                        or (method == "publish.recover" and params["adopt"]
                            and (type(params["expectedManifestSha256"]) is not str
                                 or not _HASH.fullmatch(params["expectedManifestSha256"])))
                        or (method == "publish.rollback" and not _uuid(params["releaseId"]))):
                    raise ProtocolError()
                if "publishedWitness" in params:
                    witness = params["publishedWitness"]
                    if (type(witness) is not dict or set(witness) != {
                            "releaseId", "manifestSha256", "expectedPointerSha256", "previousReleaseId"}
                            or not _uuid(witness["releaseId"])
                            or witness["previousReleaseId"] is not None and not _uuid(witness["previousReleaseId"])
                            or any(type(witness[key]) is not str or not _HASH.fullmatch(witness[key])
                                   for key in ("manifestSha256", "expectedPointerSha256"))):
                        raise ProtocolError()
                if method == "publish.publish":
                    _validate_sealed_publish_params(value)
        elif value["method"] == _AGENT_METHOD:
            if (set(params) != {"filePath", "fileIdentity", "relativePath", "sourceSha256",
                                "sourceBytes", "releaseId"}
                    or type(params["filePath"]) is not str
                    or not 4 <= len(params["filePath"]) <= 1024
                    or type(params["fileIdentity"]) is not str
                    or not _NATIVE_ID.fullmatch(params["fileIdentity"])
                    or type(params["relativePath"]) is not str
                    or not _PUBLISH_FILE.fullmatch(params["relativePath"])
                    or type(params["sourceSha256"]) is not str
                    or not _HASH.fullmatch(params["sourceSha256"])
                    or type(params["sourceBytes"]) is not int
                    or not 0 <= params["sourceBytes"] <= _PUBLISH_FILE_BUDGET
                    or not _uuid(params["releaseId"])):
                raise ProtocolError()
        elif value["method"] in ("document.convert", "document.pdf-sample"):
            if (set(params) != {"inputPath", "outputPath", "format", "sourceSha256", "inputIdentity", "outputDirectoryIdentity"}
                    or params["format"] not in ("txt", "html", "docx", "pdf")
                    or type(params["sourceSha256"]) is not str or not _HASH.fullmatch(params["sourceSha256"])
                    or any(type(params[key]) is not str or not _NATIVE_ID.fullmatch(params[key])
                           for key in ("inputIdentity", "outputDirectoryIdentity"))
                    or any(type(params[key]) is not str or not 1 <= len(params[key]) <= 32767
                           or "\0" in params[key] for key in ("inputPath", "outputPath"))):
                raise ProtocolError()
            if (value["method"] == "document.pdf-sample"
                    and (params["format"] != "pdf" or Path(params["outputPath"]).name != "pdf-sample.json")):
                raise ProtocolError()
        else:
            raise ProtocolError()
    else:
        raise ProtocolError()
    return value


def read_message(stream):
    try:
        length = struct.unpack(">I", _read_exact(stream, 4))[0]
        if not 1 <= length <= MAX_FRAME_BYTES:
            raise ProtocolError()
        body = _read_exact(stream, length).decode("utf-8", errors="strict")
        def invalid_constant(_):
            raise ProtocolError()
        return _validate(json.loads(body, object_pairs_hook=_object, parse_constant=invalid_constant))
    except (ValueError, TypeError, KeyError, UnicodeError, RecursionError, OSError):
        raise ProtocolError() from None


class SecretFrame:
    """The passphrase, as it arrived, and the ability to forget it.

    A `bytes` would have been simpler and would also have been copyable into a
    log line by accident.  Wrapping it in an object with one reader and one
    `wipe` makes "the secret was dropped when the job ended" a thing a caller
    can do rather than a thing a reviewer has to believe.
    """

    __slots__ = ("_body",)

    def __init__(self, body):
        self._body = bytearray(body)

    def take(self):
        return bytes(self._body)

    def wipe(self):
        for index in range(len(self._body)):
            self._body[index] = 0
        self._body = bytearray()


def read_frame(stream):
    """Read one frame off the wire and say which of the two shapes it is.

    A secret frame is `SEN1` + 8 bytes of salt + a 4-byte big-endian length + the
    body, and it is *not* JSON.  Running it through the JSON reader first would
    mean the bytes went through a deserialiser - and possibly into an error
    message - before anyone had decided they were a secret, so the label is
    tested first and exactly.

    Returns `("message", value)`, `("secret", SecretFrame)`, or `None` at end of
    stream.
    """
    header = _read_exact_or_none(stream, 4)
    if header is None:
        return None
    length = struct.unpack(">I", header)[0]
    if not 1 <= length <= MAX_FRAME_BYTES:
        raise ProtocolError()
    body = _read_exact(stream, length)
    if len(body) >= 16 and body[:4] == _SECRET_LABEL:
        declared = struct.unpack(">I", body[12:16])[0]
        # Both lengths have to agree: the outer one is what the transport framed,
        # the inner one is what the sender said it was sending, and a frame whose
        # two accounts of its own size disagree is not a frame to guess about.
        if declared != len(body) - 16 or not 1 <= declared <= MAX_SECRET_BYTES:
            raise ProtocolError()
        return "secret", SecretFrame(body[16:])
    def invalid_constant(_):
        raise ProtocolError()
    try:
        text = body.decode("utf-8", errors="strict")
        return "message", _validate(json.loads(text, object_pairs_hook=_object,
                                               parse_constant=invalid_constant))
    except (ValueError, TypeError, KeyError, UnicodeError, RecursionError, OSError):
        raise ProtocolError() from None


def _read_exact_or_none(stream, length):
    """`_read_exact`, but a clean end-of-stream is `None` rather than an error.

    A partial header is not end-of-stream: the peer promised a length and then
    went away, and that is a protocol failure like any other.
    """
    data = bytearray()
    while len(data) < length:
        chunk = stream.read(length - len(data))
        if not chunk:
            if not data:
                return None
            raise ProtocolError()
        data.extend(chunk)
    return bytes(data)


def _path(raw):
    path = Path(raw)
    if (not path.is_absolute() or any(part in (".", "..") for part in re.split(r"[\\/]", raw))
            or any(re.search(r'[\x00-\x1f<>:"|?*]', part) or part.endswith((".", " "))
                   for part in path.parts[1:])):
        raise WorkerError()
    if os.name == "nt" and not re.fullmatch(r"[A-Za-z]:\\", path.anchor):
        raise WorkerError()
    return path


def _same_path(left, right):
    return os.path.normcase(str(left)) == os.path.normcase(str(right))


def _plain(info, directory=False):
    if (getattr(info, "st_file_attributes", 0) & getattr(stat, "FILE_ATTRIBUTE_REPARSE_POINT", 0x400)
            or (not stat.S_ISDIR(info.st_mode) if directory else not stat.S_ISREG(info.st_mode) or info.st_nlink != 1)):
        raise WorkerError()


def _open_verified(path, expected_identity, directory=False):
    """Open only the granted object, never enumerate/read ancestor directories.

    Windows normalized final-name validation detects redirected ancestry. Main's
    checked volume/file identity binds the volume even when DOS volume-name
    resolution is unavailable inside AppContainer. Read-only sharing also pins
    the input identity/content until its bytes have been hashed.
    """
    if os.name == "nt":
        import ctypes
        from ctypes import wintypes
        import msvcrt
        kernel = ctypes.WinDLL("kernel32", use_last_error=True)
        kernel.CreateFileW.argtypes = [wintypes.LPCWSTR, wintypes.DWORD, wintypes.DWORD, ctypes.c_void_p,
                                      wintypes.DWORD, wintypes.DWORD, wintypes.HANDLE]
        kernel.CreateFileW.restype = wintypes.HANDLE
        kernel.CloseHandle.argtypes = [wintypes.HANDLE]
        kernel.GetFinalPathNameByHandleW.argtypes = [wintypes.HANDLE, wintypes.LPWSTR, wintypes.DWORD, wintypes.DWORD]
        kernel.GetFinalPathNameByHandleW.restype = wintypes.DWORD
        kernel.GetFileInformationByHandle.argtypes = [wintypes.HANDLE, ctypes.c_void_p]
        handle = kernel.CreateFileW(str(path), 0x80 if directory else 0x80000000,
                                    3 if directory else 1, None, 3,
                                    0x00200000 | (0x02000000 if directory else 0), None)
        if handle == ctypes.c_void_p(-1).value:
            raise WorkerError()
        try:
            # BY_HANDLE_FILE_INFORMATION begins with the file attribute DWORD.
            information = (ctypes.c_byte * 52)()
            if not kernel.GetFileInformationByHandle(handle, information):
                raise WorkerError()
            attributes = ctypes.cast(information, ctypes.POINTER(wintypes.DWORD))[0]
            if attributes & 0x400 or bool(attributes & 0x10) != directory:
                raise WorkerError()
            fields = struct.unpack("<13I", bytes(information))
            actual_identity = f"{fields[7]:08x}:{fields[11]:08x}{fields[12]:08x}"
            if actual_identity != expected_identity:
                raise WorkerError()
            name = ctypes.create_unicode_buffer(32768)
            # VOLUME_NAME_NONE (4) retains FILE_NAME_NORMALIZED (0). Unlike a
            # DOS/volume-GUID query it does not require the blocked Mount Manager.
            # The checked volume serial + file index above prevents a same-name
            # cross-volume redirection from passing this full volume-relative check.
            length = kernel.GetFinalPathNameByHandleW(handle, name, len(name), 4)
            if not 0 < length < len(name) or not _same_path(name.value, str(path)[2:]):
                raise WorkerError()
            descriptor = msvcrt.open_osfhandle(handle, os.O_RDONLY | os.O_BINARY)
            handle = None
        finally:
            if handle is not None:
                kernel.CloseHandle(handle)
    else:
        if not _same_path(path.resolve(strict=True), path):
            raise WorkerError()
        descriptor = os.open(path, os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0))
    try:
        info = os.fstat(descriptor)
        _plain(info, directory)
        if os.name != "nt" and f"{info.st_dev:08x}:{info.st_ino:016x}" != expected_identity:
            raise WorkerError()
        return descriptor
    except BaseException:
        os.close(descriptor)
        raise


def prepare_conversion(request, cwd):
    """Return bounded verified bytes; callers never receive original exceptions."""
    try:
        params = request["params"]
        work = _path(str(cwd))
        source, output = _path(params["inputPath"]), _path(params["outputPath"])
        sample = request["method"] == "document.pdf-sample"
        extensions = (".html", ".htm") if params["format"] == "html" else ("." + params["format"],)
        expected_output = work / ('pdf-sample.json' if sample else 'document.md')
        if (work.name != request["jobId"] or work.parent.name != "02_解析中间产物"
                or work.parent.parent.name != request["caseId"] or not _same_path(output, expected_output)
                or source.parent.parent.name != "01_原始材料"
                or not _same_path(source.parent.parent.parent, work.parent.parent)
                or not _uuid(source.parent.name) or not _uuid(source.stem)
                or source.suffix not in extensions or os.path.lexists(output)
                or os.path.lexists(work / 'mineru-request.json') or os.path.lexists(work / 'pdf-sample.json')):
            raise WorkerError()
        directory = _open_verified(work, params["outputDirectoryIdentity"], True)
        os.close(directory)
        descriptor = _open_verified(source, params["inputIdentity"])
        with os.fdopen(descriptor, "rb") as stream:
            before = os.fstat(stream.fileno())
            if not 0 < before.st_size <= MAX_INPUT_BYTES:
                raise WorkerError()
            data = stream.read(MAX_INPUT_BYTES + 1)
            after = os.fstat(stream.fileno())
            if (len(data) != before.st_size or len(data) > MAX_INPUT_BYTES
                    or (before.st_dev, before.st_ino, before.st_size, before.st_mtime_ns)
                    != (after.st_dev, after.st_ino, after.st_size, after.st_mtime_ns)
                    or hashlib.sha256(data).hexdigest() != params["sourceSha256"]):
                raise WorkerError()
        return data
    except (OSError, ValueError, KeyError, TypeError):
        raise WorkerError() from None


# --------------------------------------------------------------------------
# The case methods are bounded calculations over Main-supplied case inputs;
# the ledger, the idempotency token and the container's four-element binding
# belong to Main, which is the only party that can see two requests at once.
# What arrives here is one already-decided request, and what leaves is the
# result payload that request's own ledger row will carry.
# --------------------------------------------------------------------------
def _case_inputs(request, cwd):
    """Open the case root and the job's output directory, and read the input.

    The two identities and the two paths are re-checked here against the shape
    §4.2.3 pins, and the case root is opened read-only through the granted
    handle: the worker must not be able to reach a directory the grant did not
    cover merely because it was handed a path.
    """
    params = request["params"]
    work = _path(str(cwd))
    root = _path(params["inputPath"])
    if not _same_path(work, _path(params["outputPath"])):
        raise WorkerError()
    directory = _open_verified(work, params["outputDirectoryIdentity"], True)
    os.close(directory)
    descriptor = _open_verified(root, params["inputIdentity"], True)
    os.close(descriptor)
    return root, work


def _case_documents(payload):
    """The documents a case method was handed, in the order it was handed them.

    The order is the caller's and is not re-sorted: two runs over the same case
    have to produce the same `inputDigest`, and a reader that re-ordered them
    would make a replay look like a different intent.
    """
    documents = payload.get("documents")
    if not isinstance(documents, list) or not documents:
        raise WorkerError()
    checked = []
    for entry in documents:
        if (not isinstance(entry, dict) or set(entry) != {"documentId", "text"}
                or not isinstance(entry["documentId"], str) or not entry["documentId"]
                or type(entry["text"]) is not str):
            raise WorkerError()
        checked.append({"documentId": entry["documentId"], "text": entry["text"]})
    return checked


def case_scan(request, cwd):
    """`sensitive.scan`: one receipt for each of the case's documents, under the
    provenance of the run that produced them."""
    # `desensitizer_core.sensitive.__init__` re-exports the *function* `scan`,
    # so `from ...sensitive import scan` binds the function and not the module
    # that owns it.  `importlib` names the module unambiguously.
    scan_module = importlib.import_module("desensitizer_core.sensitive.scan")
    categories_module = importlib.import_module("desensitizer_core.sensitive.categories")
    _case_inputs(request, cwd)
    payload = request["params"]["input"]
    policy = payload.get("policy")
    documents = _case_documents(payload)
    receipts = []
    provenance = {}
    try:
        for document in documents:
            receipt = scan_module.scan(document["text"], policy)
            if not receipts:
                # These five are properties of the *run*, not of the document, so
                # they travel once beside the list instead of being repeated in
                # every entry.  They cannot be dropped either: a stored receipt
                # that does not say which rule set, policy and fold produced its
                # findings cannot be read back once any of the three moves.
                provenance = {key: receipt[key] for key in _CASE_SCAN_PROVENANCE}
            receipts.append({
                "documentId": document["documentId"],
                "textLength": receipt["textLength"],
                "textSha256": hashlib.sha256(document["text"].encode("utf-8")).hexdigest(),
                "findings": receipt["findings"],
                "stats": receipt["stats"],
            })
    except scan_module.ScanError as error:
        raise EngineError(error.code) from None
    except categories_module.CategoryError as error:
        raise EngineError(error.code) from None
    return {"engine": "sensitive", "state": "complete", "productionReady": False,
            "receipt": {**provenance, "documents": receipts}}


def case_resolve(request, cwd):
    """`sensitive.resolve`: one case-wide resolution over the same documents."""
    # Same shadowing hazard as `case_scan`: `sensitive/__init__` names the
    # `resolution` package's members, so the module is reached via `importlib`.
    resolution_module = importlib.import_module("desensitizer_core.sensitive.resolution")
    categories_module = importlib.import_module("desensitizer_core.sensitive.categories")
    _case_inputs(request, cwd)
    payload = request["params"]["input"]
    policy = payload.get("policy")
    documents = _case_documents(payload)
    decisions = payload.get("decisions") or ()
    if not isinstance(decisions, (list, tuple)):
        raise WorkerError()
    try:
        resolved = resolution_module.resolve(
            [{"documentId": document["documentId"], "text": document["text"]} for document in documents],
            policy, decisions)
    except resolution_module.ResolutionError as error:
        raise EngineError(error.code) from None
    except categories_module.CategoryError as error:
        raise EngineError(error.code) from None
    return {"engine": "sensitive", "state": "complete", "productionReady": False,
            "receipt": resolved}


def case_manual(request, cwd):
    """Run a manual-rule step on Main's case snapshot; Main owns its durable trail."""
    module = importlib.import_module("desensitizer_core.sensitive.manual")
    _case_inputs(request, cwd)
    payload = request["params"]["input"]
    if set(payload) != {"operation", "documents", "listing", "journal", "salt", "request", "actor", "at"}:
        raise WorkerError()
    operation = payload["operation"]
    if operation not in ("plan", "apply", "revoke", "state"):
        raise WorkerError()
    try:
        journal = payload["journal"]
        if journal is None:
            journal = module.new_journal(payload["listing"]["reviewVersion"], payload["salt"])
        documents = payload["documents"]
        listing = payload["listing"]
        salt = payload["salt"]
        if operation == "plan":
            result = {"plan": module.plan_manual(documents, listing, journal, payload["request"], salt)}
        elif operation == "apply":
            added = module.add_rule(journal, documents, listing, payload["request"],
                                    payload["actor"], payload["at"], salt)
            result = {"journal": added["journal"], "plan": added["plan"],
                      "draft": module.compose(documents, listing, added["journal"], salt)}
        elif operation == "revoke":
            changed = module.revoke_rule(journal, documents, listing, payload["request"],
                                         payload["actor"], payload["at"], salt)
            result = {"journal": changed, "draft": module.compose(documents, listing, changed, salt)}
        else:
            result = {"journal": journal, "draft": module.compose(documents, listing, journal, salt)}
    except module.ManualError as error:
        raise EngineError(error.code) from None
    except (KeyError, TypeError, ValueError):
        raise WorkerError() from None
    return {"engine": "sensitive", "state": "complete", "productionReady": False,
            "receipt": result}


def case_region_plan(request, cwd):
    """Return coordinates only; no image bytes or publishable product leave this op."""
    module = importlib.import_module("desensitizer_core.sensitive.regions")
    payload = _region_index(request, cwd)
    try:
        plan = module.plan_regions(payload["materials"], payload["receipt"], verified_images=True,
                                   case_documents=payload['caseDocuments'])
    except module.RegionError as error:
        raise EngineError(error.code) from None
    if len(json.dumps(plan, ensure_ascii=False).encode('utf-8')) > MAX_FRAME_BYTES - 4096:
        raise EngineError('RESOURCE_LIMIT')
    return {"engine": "sensitive", "state": "complete", "productionReady": False,
            "receipt": plan}


REGION_INDEX_LIMIT = 32 * 1024 * 1024
REGION_JOB_INPUT_LIMIT = 256 * 1024 * 1024
REGION_JOB_OUTPUT_LIMIT = 256 * 1024 * 1024


def _region_bytes(path, identity, size, digest, limit):
    if type(size) is int and size > limit:
        raise EngineError('RESOURCE_LIMIT')
    if (type(identity) is not str or not _NATIVE_ID.fullmatch(identity)
            or type(size) is not int or not 0 < size
            or type(digest) is not str or not _HASH.fullmatch(digest)):
        raise EngineError('SENSITIVE_REGION_INPUT_INVALID')
    try:
        descriptor = _open_verified(path, identity)
        with os.fdopen(descriptor, 'rb') as stream:
            body = stream.read(limit + 1)
    except WorkerError:
        raise EngineError('SENSITIVE_REGION_REGION_STALE') from None
    except OSError:
        raise EngineError('SENSITIVE_REGION_REGION_STALE') from None
    if len(body) != size or hashlib.sha256(body).hexdigest() != digest:
        raise EngineError('SENSITIVE_REGION_REGION_STALE')
    return body


def _region_index(request, cwd, *, render=False, extra_keys=()):
    """Only the fixed job-owned index may name fixed job-owned PNG pages."""
    module = importlib.import_module('desensitizer_core.sensitive.regions')
    _case_inputs(request, cwd)
    params = request['params']['input']
    required = {'indexSha256', 'indexBytes', 'indexIdentity'}
    if set(params) != required | ({'planDigest'} if render else set()) | set(extra_keys):
        raise EngineError('SENSITIVE_REGION_INPUT_INVALID')
    if render and (type(params['planDigest']) is not str
                   or not _HASH.fullmatch(params['planDigest'])):
        raise EngineError('SENSITIVE_REGION_INPUT_INVALID')
    root = Path(cwd) / 'region-input'
    index_path = root / 'index.json'
    body = _region_bytes(index_path, params['indexIdentity'], params['indexBytes'],
                         params['indexSha256'], REGION_INDEX_LIMIT)
    try:
        index = json.loads(body.decode('utf-8'))
    except (UnicodeError, ValueError):
        raise EngineError('SENSITIVE_REGION_INPUT_INVALID') from None
    if (type(index) is not dict or set(index) != {'version', 'sourceKind', 'materials', 'caseDocuments',
            'receipt', 'decision', 'manualDraft', 'pages'}
            or index['version'] != 'region-input-v2'
            or index['sourceKind'] != 'ocr-verified-files'
            or type(index['materials']) is not list or type(index['caseDocuments']) is not list
            or type(index['pages']) is not list
            or not 1 <= len(index['materials']) <= module.MAX_DOCUMENTS):
        raise EngineError('SENSITIVE_REGION_INPUT_INVALID')
    if any(type(material) is not dict or type(material.get('documentId')) is not str
           or type(material.get('pages')) is not list
           or not 1 <= len(material['pages']) <= module.MAX_PAGES
           or any(type(page) is not dict or type(page.get('page')) is not int
                  or type(page.get('imageSha256')) is not str
                  or type(page.get('width')) is not int or type(page.get('height')) is not int
                  or type(page.get('channels')) is not int for page in material['pages'])
           for material in index['materials']):
        raise EngineError('SENSITIVE_REGION_INPUT_INVALID')
    expected = [(material_index, page_index, material['documentId'], page)
                for material_index, material in enumerate(index['materials'], 1)
                for page_index, page in enumerate(material['pages'], 1)]
    if not expected or len(expected) > module.MAX_DOCUMENTS * module.MAX_PAGES \
            or len(expected) != len(index['pages']):
        raise EngineError('SENSITIVE_REGION_INPUT_INVALID')
    total = len(body)
    for (material_index, page_index, document_id, page), file in zip(expected, index['pages']):
        name = f'page-{material_index:04d}-{page_index:04d}.png'
        if (type(file) is not dict or set(file) != {'documentId', 'page', 'name',
                'bytes', 'sha256', 'identity'} or file['name'] != name
                or file['documentId'] != document_id or file['page'] != page_index
                or page['page'] != page_index or page['imageSha256'] != file['sha256']):
            raise EngineError('SENSITIVE_REGION_INPUT_INVALID')
        total += file['bytes'] if type(file['bytes']) is int else REGION_JOB_INPUT_LIMIT + 1
        if total > REGION_JOB_INPUT_LIMIT:
            raise EngineError('RESOURCE_LIMIT')
        blob = _region_bytes(root / name, file['identity'], file['bytes'],
                             file['sha256'], module.MAX_IMAGE_BYTES)
        try:
            geometry = module.read_dimensions(blob)
        except module.PngError:
            raise EngineError('SENSITIVE_REGION_INPUT_INVALID') from None
        if geometry != (page['width'], page['height'], page['channels']):
            raise EngineError('SENSITIVE_REGION_REGION_STALE')
    return index


def case_region_final_plan(request, cwd):
    module = importlib.import_module('desensitizer_core.sensitive.regions')
    index = _region_index(request, cwd)
    try:
        plan = module.plan_final_regions(index['materials'], index['receipt'],
                  index['decision'], index['manualDraft'], verified_images=True,
                  case_documents=index['caseDocuments'])
    except module.RegionError as error:
        raise EngineError(error.code) from None
    if len(json.dumps(plan, ensure_ascii=False).encode('utf-8')) > MAX_FRAME_BYTES - 4096:
        raise EngineError('RESOURCE_LIMIT')
    return {'engine': 'sensitive', 'state': 'complete', 'productionReady': False,
            'receipt': plan}


def _publish_document_id(release_id, source_id):
    """Stable v4-shaped release name from a length-delimited internal ID."""
    raw = source_id.encode('utf-8')
    digest = hashlib.sha256(b'WB04a-safe-document-v1\0' + release_id.encode('ascii')
                            + len(raw).to_bytes(4, 'big') + raw).digest()
    return str(uuid.UUID(bytes=digest[:16], version=4))


def _commit_safe_text_directory(temporary, output, control=None):
    """Commit once, with only the bounded Windows sharing retries used by atomic writes."""
    for attempt in range(len(_WINDOWS_RENAME_RETRY_DELAYS) + 1):
        try:
            os.rename(temporary, output)
            return
        except OSError as error:
            if (not _WINDOWS_RENAME_RETRY
                    or getattr(error, 'winerror', None) not in _WINDOWS_RENAME_WINERRORS
                    or attempt == len(_WINDOWS_RENAME_RETRY_DELAYS)):
                raise
        time.sleep(_WINDOWS_RENAME_RETRY_DELAYS[attempt])
        if control is not None:
            control.check_running()


def case_publish_safe_text(request, cwd, control=None):
    """Build only reviewed, sanitized text inside the case job's fixed output."""
    from desensitizer_core.publish import agent_index, final_text, safe_markdown
    from desensitizer_core.sensitive import regions

    params = request['params']
    reference = params['input']
    if (set(reference) != {'indexSha256', 'indexBytes', 'indexIdentity',
                           'releaseId', 'expectedContextDigest'}
            or params['sourceSha256'] != reference['indexSha256']
            or not _uuid(reference['releaseId'])
            or type(reference['expectedContextDigest']) is not str
            or not _HASH.fullmatch(reference['expectedContextDigest'])):
        raise EngineError('SENSITIVE_REGION_INPUT_INVALID')
    index = _region_index(request, cwd, extra_keys={'releaseId', 'expectedContextDigest'})
    try:
        plan = regions.plan_final_regions(index['materials'], index['receipt'],
                index['decision'], index['manualDraft'], verified_images=True,
                case_documents=index['caseDocuments'])
        if not plan['publishable']:
            raise EngineError('SENSITIVE_REGION_AGENT_UNPUBLISHABLE')
        if plan['contextDigest'] != reference['expectedContextDigest']:
            raise EngineError('SENSITIVE_RELEASE_PLAN_STALE')
        documents = [{'documentId': item['documentId'], 'text': item['text']}
                     for item in index['caseDocuments']]
        reviewed = final_text.derive_final_text(documents, index['receipt'],
                                                index['decision'], index['manualDraft'])
        release_id = reference['releaseId']
        renamed, seen = [], set()
        for document in reviewed:
            document_id = _publish_document_id(release_id, document['documentId'])
            if document_id in seen:
                raise EngineError('SENSITIVE_PUBLISH_DOCUMENT_DUPLICATE')
            seen.add(document_id)
            renamed.append({'documentId': document_id, 'markdown': document['markdown']})
        safe = safe_markdown.sanitize_with_text(renamed, release_id)
    except regions.RegionError as error:
        raise EngineError(error.code) from None
    except safe_markdown.PublishError as error:
        raise EngineError(error.code) from None

    if len(safe['documents']) != len(renamed):
        raise WorkerError()
    payloads = []
    for source, document in zip(renamed, safe['documents']):
        name = f'documents/{source["documentId"]}.md'
        if document['path'] != f'versions/{release_id}/{name}':
            raise WorkerError()
        body = document['markdown'].encode('utf-8')
        if len(body) > agent_index.MAX_FILE_BYTES:
            raise EngineError(agent_index.CODE_ENTRY_TOO_LARGE)
        payloads.append((name, body))
    report = safe['report']
    report_bytes = agent_index._encode_document(report)
    if len(report_bytes) > agent_index.MAX_FILE_BYTES:
        raise EngineError(agent_index.CODE_ENTRY_TOO_LARGE)
    payloads.append((agent_index.SAFETY_REPORT_NAME, report_bytes))

    output = Path(cwd) / 'publish-safe-text'
    temporary = Path(cwd) / 'publish-safe-text.tmp'
    if os.path.lexists(output) or os.path.lexists(temporary):
        raise EngineError('SENSITIVE_PUBLISH_STAGING_INVALID')
    if control is not None:
        control.check_running()
    temporary.mkdir()
    (temporary / 'documents').mkdir()
    files = []
    for name, body in payloads:
        if control is not None:
            control.check_running()
        target = temporary / name
        with target.open('xb') as stream:
            stream.write(body)
            stream.flush()
            os.fsync(stream.fileno())
        with target.open('rb') as stream:
            observed = stream.read(agent_index.MAX_FILE_BYTES + 1)
        if len(observed) != len(body) or hashlib.sha256(observed).digest() != hashlib.sha256(body).digest():
            raise EngineError('SENSITIVE_PUBLISH_STAGING_INVALID')
        files.append({'name': name, 'bytes': len(body),
                      'sha256': hashlib.sha256(body).hexdigest()})
    if control is not None:
        control.check_running()
    _commit_safe_text_directory(temporary, output, control)
    return {'engine': 'sensitive', 'state': 'complete', 'operation': 'publish-safe-text',
            'productionReady': False,
            'receipt': {'releaseId': release_id, 'contextDigest': plan['contextDigest'],
                        'reportDigest': report['reportDigest'], 'files': files}}


def case_region_render(request, cwd, control=None):
    module = importlib.import_module('desensitizer_core.sensitive.regions')
    index = _region_index(request, cwd, render=True)
    try:
        plan = module.plan_final_regions(index['materials'], index['receipt'],
                  index['decision'], index['manualDraft'], verified_images=True,
                  case_documents=index['caseDocuments'])
        if plan['planDigest'] != request['params']['input']['planDigest']:
            raise module.RegionError('SENSITIVE_REGION_REGION_STALE')
        if not plan['publishable']:
            raise module.RegionError('SENSITIVE_REGION_AGENT_UNPUBLISHABLE')
        output = Path(cwd) / 'region-output'
        output.mkdir()
        produced, total = [], 0
        for material_index, material in enumerate(index['materials'], 1):
            for page_index, page in enumerate(material['pages'], 1):
                if control is not None:
                    control.check_running()
                source_name = f'page-{material_index:04d}-{page_index:04d}.png'
                source = index['pages'][len(produced)]
                blob = _region_bytes(Path(cwd) / 'region-input' / source_name,
                                     source['identity'], source['bytes'], source['sha256'],
                                     module.MAX_IMAGE_BYTES)
                boxes = plan['materials'][material_index - 1]['pages'][page_index - 1]['boxes']
                painted = module.paint_final_page(page, blob, boxes)
                result = base64.b64decode(painted.pop('image'))
                total += len(result)
                if total > REGION_JOB_OUTPUT_LIMIT:
                    raise EngineError('RESOURCE_LIMIT')
                name = source_name
                temporary = output / ('.' + name + '.tmp')
                with temporary.open('xb') as stream:
                    stream.write(result)
                    stream.flush()
                    os.fsync(stream.fileno())
                if control is not None:
                    control.check_running()
                os.rename(temporary, output / name)
                produced.append({'documentId': material['documentId'], 'page': page_index,
                                 'name': name, 'bytes': len(result),
                                 'sha256': hashlib.sha256(result).hexdigest(),
                                 **{key: value for key, value in painted.items()
                                    if key not in ('bytes', 'outputSha256')}})
        receipt = {'planDigest': plan['planDigest'], 'contextDigest': plan['contextDigest'],
                   'pages': produced}
        body = json.dumps(receipt, sort_keys=True, separators=(',', ':')).encode('utf-8')
        if len(body) > MAX_FRAME_BYTES - 4096:
            raise EngineError('RESOURCE_LIMIT')
        temporary = output / '.receipt.tmp'
        with temporary.open('xb') as stream:
            stream.write(body)
            stream.flush()
            os.fsync(stream.fileno())
        if control is not None:
            control.check_running()
        os.rename(temporary, output / 'receipt.json')
        return {'engine': 'sensitive', 'state': 'complete', 'productionReady': False,
                'receipt': receipt}
    except module.RegionError as error:
        raise EngineError(error.code) from None


def case_vault_seal(request, cwd, secret):
    """`sensitive.vault-seal`: derive the case key, seal the mapping, write it.

    Two derivations happen here and they are not interchangeable.  The
    passphrase is low-entropy, so it goes through a passphrase KDF
    (`derive_master`) with the salt named by `03_实体与映射/vault-passphrase.json`;
    only the 32-byte result is the `master` that `vault.py` expects, and HKDF is
    applied to that.  Feeding the passphrase straight to HKDF would skip the
    expensive step the whole design rests on, and the salt file exists precisely
    so the second run of the same case re-derives the same master.

    The three readings a `vault.seal` result is made of - count, digest and key
    fingerprint - are all non-secret, and they are produced here rather than by
    the caller because the caller must never hold the key.

    The seal product does not go in the job's output directory *as a product*, and
    that is the one thing that separates this action's layout from `scan`/`resolve`.
    The design puts the case's mapping at `03_实体与映射/mapping.json` - a fixed
    path inside the case root (§4.9.4) - because it is the case's mapping, not a
    per-job product: the next seal has to find and replace the previous one, and a
    reader looking for "this case's mapping" must not have to guess which job wrote
    it.  But that path holds the *container*, and the container is Main's, so this
    worker does not write there: it hands the bare envelope back and Main wraps it.
    What lands in the job's own output directory is that envelope as a transport
    file, which is the only write surface this job's grant covers - see
    `_commit_case`.
    """
    container_module = importlib.import_module("desensitizer_core.sensitive.container")
    vault_module = importlib.import_module("desensitizer_core.sensitive.vault")
    passphrase_module = importlib.import_module("desensitizer_core.sensitive.passphrase")
    if not secret:
        raise EngineError("SENSITIVE_VAULT_KEY_UNAVAILABLE")
    root, _work = _case_inputs(request, cwd)
    payload = request["params"]["input"]
    case_id = request["caseId"]
    records = payload.get("records")
    envelope_salt_hex = payload.get("envelopeSaltHex")
    if not isinstance(envelope_salt_hex, str) or not re.fullmatch(r"[0-9a-f]{32}", envelope_salt_hex):
        raise EngineError("SENSITIVE_VAULT_INPUT_INVALID")
    salt = bytes.fromhex(envelope_salt_hex)
    # The passphrase record has to be on disk before a seal can happen: it is
    # what makes the master reproducible after a restart, and inventing a salt
    # here would seal the case under a key nothing but this process can find
    # again.  A missing record is therefore its own named refusal rather than a
    # fresh salt.
    record_path = root / passphrase_module.salt_file_relative()
    try:
        record = passphrase_module.parse_record(record_path.read_bytes())
    except FileNotFoundError:
        raise EngineError("SENSITIVE_VAULT_PASSPHRASE_RECORD_MISSING") from None
    except passphrase_module.PassphraseError as error:
        raise EngineError(error.code) from None
    try:
        passphrase_module.assert_domain_separated(record, envelope_salt_hex)
    except passphrase_module.PassphraseError as error:
        raise EngineError(error.code) from None
    # The salt file holds the passphrase KDF's parameters; a vault built from
    # them and the passphrase is the only thing that can re-derive this case's
    # key, so any refusal here is a refusal to seal rather than a fresh start.
    master = passphrase_module.derive_master(
        bytes(secret), bytes.fromhex(record["saltHex"]), record["kdf"], record["params"])
    try:
        vault = vault_module.CaseVault(case_id, master, salt)
        try:
            envelope = vault.seal(records)
            receipt = vault_module.envelope_receipt(envelope)
        finally:
            vault.close()
    except vault_module.VaultError as error:
        raise EngineError(error.code) from None
    finally:
        # The master is the only secret this function makes, and nothing outside
        # the two calls above needs it.
        master = None
    # `receipt` is returned exactly as `envelope_receipt` produced it, and nothing
    # is added to it: the wire answer is that function's 16 fields and no others.
    # `sensitiveVaultReceiptSchema` is a `strictObject`, so a seventeenth key is
    # not a harmless superset - it is a parse failure that Main can only report as
    # an unnamed error.  A `keyFingerprint` was derived and attached here for a
    # while; nothing in the repository ever read it (not Main, not the ledger, not
    # the schema), and the design authorises precisely the 16 readings
    # (`resultPayload` ＝ `envelope_receipt` 的非秘密读数, §4.9.4).  It is
    # therefore not derived and not attached.  Recording "this case is sealed
    # under this key" is a legitimate want, but it needs a designed home rather
    # than a seventeenth field on a closed shape.
    return {"engine": "sensitive", "state": "complete", "productionReady": False,
            "receipt": receipt,
            # The envelope travels as the product body, and Main wraps it in the
            # commit container on its own side.  That split is not an accident of
            # who runs first: the container carries `operationId`, `requestDigest`
            # and the ledger's `preStateDigest`, all of which Main owns - it is
            # Main that writes the ledger row and knows the predecessor - so a
            # container assembled here would be this process guessing at values
            # only its caller holds.  What the worker knows and Main cannot is the
            # ciphertext, and it reaches Main as this job's own output file rather
            # than as a wire field: the answer sent back stays the 16 non-secret
            # readings, which is what §4.7.4.4's (i) requires of it.
            "_container": envelope}


def _validate_audit_params(params, verify):
    if not verify:
        if set(params) != {'logBase64', 'logSha256', 'limit'} or type(params['logBase64']) is not str \
                or len(params['logBase64']) > 1_048_576 or type(params['logSha256']) is not str \
                or not _HASH.fullmatch(params['logSha256']) or type(params['limit']) is not int \
                or not 1 <= params['limit'] <= 100:
            raise ProtocolError()
        return
    if set(params) != {'envelopeBase64', 'saltRecordBase64', 'entities', 'documents'} or \
            type(params['envelopeBase64']) is not str or not 1 <= len(params['envelopeBase64']) <= 700_000 or \
            type(params['saltRecordBase64']) is not str or not 1 <= len(params['saltRecordBase64']) <= 8192:
        raise ProtocolError()
    def identifier(value):
        return type(value) is str and bool(re.fullmatch(r'[A-Za-z0-9_.-]{1,128}', value))
    entities, documents = params['entities'], params['documents']
    if entities is not None:
        if type(entities) is not list or len(entities) > 2000:
            raise ProtocolError()
        for item in entities:
            if type(item) is not dict or set(item) != {'entityId', 'categoryId', 'token', 'ordinal'} or \
                    not identifier(item['entityId']) or not identifier(item['categoryId']) or len(item['categoryId']) > 64 or \
                    type(item['token']) is not str or len(item['token']) > 40 or \
                    (item['ordinal'] is not None and (type(item['ordinal']) is not int or not 0 <= item['ordinal'] <= 2_147_483_647)):
                raise ProtocolError()
    if documents is not None:
        if type(documents) is not list or len(documents) > 4096:
            raise ProtocolError()
        for item in documents:
            if type(item) is not dict or set(item) != {'documentId', 'findings'} or \
                    not identifier(item['documentId']) or type(item['findings']) is not list or len(item['findings']) > 20_000:
                raise ProtocolError()
            for finding in item['findings']:
                if type(finding) is not dict or set(finding) != {'entityId', 'suggestedToken'} or \
                        (finding['entityId'] is not None and not identifier(finding['entityId'])) or \
                        (finding['suggestedToken'] is not None and
                         (type(finding['suggestedToken']) is not str or len(finding['suggestedToken']) > 40)):
                    raise ProtocolError()


def case_audit_read(request):
    import base64
    import binascii
    from desensitizer_core.sensitive import audit
    try:
        params = request['params']
        _validate_audit_params(params, False)
        raw = base64.b64decode(params['logBase64'], validate=True)
        if hashlib.sha256(raw).hexdigest() != params['logSha256']:
            raise audit.AuditError()
        result = audit.validate_product_entries(raw, request['caseId'], params['limit'])
        return {'engine': 'sensitive', 'state': 'complete', 'productionReady': False, 'receipt': result}
    except audit.AuditError as error:
        raise EngineError(error.code) from None
    except (ValueError, TypeError, KeyError, binascii.Error, ProtocolError):
        raise EngineError('SENSITIVE_AUDIT_INPUT_INVALID') from None


def case_audit_verify(request, control):
    import base64
    import binascii
    from desensitizer_core.sensitive import verify, passphrase
    secret = master = None
    try:
        params = request['params']
        _validate_audit_params(params, True)
        envelope = json.loads(base64.b64decode(params['envelopeBase64'], validate=True), object_pairs_hook=_object)
        record = passphrase.parse_record(base64.b64decode(params['saltRecordBase64'], validate=True))
        passphrase.assert_domain_separated(record, envelope['salt'])
        control.check()
        secret = control.take_secret()
        master = bytearray(passphrase.derive_master(secret, bytes.fromhex(record['saltHex']), record['kdf'], record['params']))
        control.check()
        result = verify.verify_mapping(request['caseId'], master, envelope, params['entities'], params['documents'])
        result['issues'] = list(dict.fromkeys(code for code, _detail in result['issues']))
        control.check()
        return {'engine': 'sensitive', 'state': 'complete', 'productionReady': False, 'receipt': result}
    except (verify.IntegrityError, passphrase.PassphraseError) as error:
        raise EngineError(error.code) from None
    except (ValueError, TypeError, KeyError, binascii.Error, ProtocolError):
        raise EngineError('SENSITIVE_INTEGRITY_INPUT_INVALID') from None
    finally:
        if isinstance(secret, bytearray): secret[:] = b'\0' * len(secret)
        if isinstance(master, bytearray): master[:] = b'\0' * len(master)


def case_migrate_vault(request, control):
    import base64
    import binascii
    from desensitizer_core.sensitive import migration_v2, vault, passphrase
    secret = old_secret = new_secret = None
    try:
        _validate(request)
        params = request['params']
        envelope = json.loads(base64.b64decode(params['envelopeBase64'], validate=True), object_pairs_hook=_object)
        old_record = base64.b64decode(params['oldSaltRecordBase64'], validate=True)
        new_record = base64.b64decode(params['newSaltRecordBase64'], validate=True)
        control.check()
        secret = control.take_secret()
        if not isinstance(secret, bytearray) or not 10 <= len(secret) <= 4096 or secret[:4] != b'MIG1':
            raise migration_v2.MigrationError()
        old_length = int.from_bytes(secret[4:8], 'big')
        if not 1 <= old_length < len(secret) - 8:
            raise migration_v2.MigrationError()
        old_secret, new_secret = secret[8:8+old_length], secret[8+old_length:]
        if params['mode'] == 'reencrypt':
            receipt = migration_v2.reencrypt(params['oldCaseId'], params['newCaseId'], envelope, old_record, new_record, old_secret, new_secret)
        else:
            target = json.loads(base64.b64decode(params['targetEnvelopeBase64'], validate=True), object_pairs_hook=_object)
            receipt = migration_v2.verify_target(params['oldCaseId'], params['newCaseId'], envelope, target, old_record, new_record, old_secret, new_secret)
        control.check()
        return {'engine': 'sensitive', 'state': 'complete', 'productionReady': False, 'receipt': receipt}
    except (migration_v2.MigrationError, vault.VaultError, passphrase.PassphraseError) as error:
        raise EngineError(error.code) from None
    except (ValueError, TypeError, KeyError, binascii.Error, ProtocolError):
        raise EngineError('SENSITIVE_MIGRATION_INVALID') from None
    finally:
        for value in (secret, old_secret, new_secret):
            if isinstance(value, bytearray):
                value[:] = b'\0' * len(value)


def case_signature(request):
    """Pure signature calculation; paths and write authority never enter it."""
    import base64
    import binascii
    from desensitizer_core.sensitive import signature
    params = request['params']
    keys = {'manifestBase64', 'manifestSha256', 'report', 'materialReadings',
            'reviewer', 'signedAt', 'correlationId', 'ledgerBase64'}
    try:
        engine = signature
        extra = []
        if 'publicationBinding' in params:
            from desensitizer_core.publish import signature_v2
            binding = signature_v2._binding(params['publicationBinding'])
            if binding['workspaceId'] != request.get('caseId'):
                raise ValueError('case binding')
            engine = signature_v2
            extra = [binding]
            keys.add('publicationBinding')
        if type(params) is not dict or set(params) != keys:
            raise ValueError('shape')
        manifest = base64.b64decode(params['manifestBase64'], validate=True)
        ledger = None if params['ledgerBase64'] is None else base64.b64decode(
            params['ledgerBase64'], validate=True)
        if hashlib.sha256(manifest).hexdigest() != params['manifestSha256']:
            raise ValueError('binding')
        document, _ = engine.record_from_snapshot(manifest, params['report'],
            params['materialReadings'], params['reviewer'], params['signedAt'],
            params['correlationId'], *extra)
        prepared = engine.prepare_append([document], ledger)
        return {'engine': 'sensitive', 'state': 'complete', 'productionReady': False,
                'receipt': {'record': document, 'line': prepared['line']}}
    except signature.SignatureError as error:
        raise EngineError(error.code) from None
    except (ValueError, TypeError, KeyError, binascii.Error, RecursionError):
        raise EngineError('SENSITIVE_SIGN_INPUT_INVALID') from None


def case_recovery_session(request, cwd, control):
    from desensitizer_core.sensitive import checked_io, recovery
    try:
        with checked_io.pinned_directory(str(Path(cwd) / recovery.RECOVERY_SECTION),
                                         request['params']['recoveryDirectoryIdentity']):
            return _case_recovery_session(request, cwd, control)
    except OSError:
        raise EngineError('SENSITIVE_RECOVERY_WRITE_FAILED') from None


def _case_recovery_session(request, cwd, control):
    """Keep one RecoverySession through warning, confirmation, secret and commit.

    Inputs on JSON are encrypted. Native identities bind both case and recovery
    directory. Destination names are fixed here, never accepted on the wire.
    """
    import base64
    import binascii
    from datetime import datetime, timezone
    from desensitizer_core.sensitive import recovery, passphrase, audit
    params = request['params']
    try:
        _validate(request)
        root = Path(cwd)
        opened = _open_verified(root, params['caseRootIdentity'], True)
        os.close(opened)
        directory = root / recovery.RECOVERY_SECTION
        opened = _open_verified(directory, params['recoveryDirectoryIdentity'], True)
        os.close(opened)
        envelope = json.loads(base64.b64decode(params['envelopeBase64'], validate=True), object_pairs_hook=_object)
        record = passphrase.parse_record(base64.b64decode(params['saltRecordBase64'], validate=True))
        passphrase.assert_domain_separated(record, envelope['salt'])
        session = recovery.open_session(request['caseId'], envelope)
    except (ValueError, TypeError, KeyError, binascii.Error):
        raise EngineError('SENSITIVE_RECOVERY_INPUT_INVALID') from None
    except (recovery.RecoveryError, passphrase.PassphraseError) as error:
        raise EngineError(error.code) from None
    grant = None
    def emit(stage, data):
        control.check()
        control.emit('recovery.state', stage=stage, data=data)
    def record_audit(outcome):
        if grant is None:
            return
        entry, _ = audit.entry(request['caseId'], grant['actor'], 'mapping-recovered', outcome,
                              datetime.now(timezone.utc).isoformat(timespec='microseconds').replace('+00:00', 'Z'),
                              request['requestId'], record_count=session.challenge['recordCount'])
        audit.append([entry], directory / audit.AUDIT_NAME,
                     directory_identity=params['recoveryDirectoryIdentity'])
    try:
        challenge = session.challenge
        warning_text = '\n'.join(challenge['warning']['lines'][fact] for fact in recovery.WARNING_FACTS)
        emit('warning', {'warningSha256': challenge['warningSha256'], 'warningText': warning_text,
                         'facts': challenge['facts'], 'recordCount': challenge['recordCount'],
                         'valueCount': challenge['valueCount']})
        confirmed = control.next_recovery_command('confirm')
        if confirmed['warningText'] != warning_text:
            raise recovery.RecoveryError('SENSITIVE_RECOVERY_WARNING_DRIFT')
        grant = session.confirm({'warningSha256': confirmed['warningSha256'], 'warning': challenge['warning']},
                                confirmed['actor'])
        emit('confirmed', {'grantId': grant['grantId'], 'warningSha256': grant['warningSha256']})
        run = control.next_recovery_command('run')
        if run['grantId'] != grant['grantId']:
            raise recovery.RecoveryError('SENSITIVE_RECOVERY_GRANT_UNKNOWN')
        if run['commitContext']['inputDigest'] != params['inputDigest']:
            raise recovery.RecoveryError('SENSITIVE_RECOVERY_INPUT_INVALID')
        target = directory / recovery.RECOVERED_NAME
        def load_master():
            emit('secret-required', {})
            secret = control.take_secret()
            try:
                control.check()
                return bytearray(passphrase.derive_master(secret, bytes.fromhex(record['saltHex']),
                                                         record['kdf'], record['params']))
            finally:
                for index in range(len(secret)):
                    secret[index] = 0
        def staged(_):
            control.check()
            path = directory / ('.' + recovery.RECOVERED_NAME + recovery.STAGING_SUFFIX)
            raw = path.read_bytes()
            if len(raw) > MAX_FRAME_BYTES:
                raise WorkerError('RESOURCE_LIMIT')
            container = recovery.validate_container(raw)
            result = container['resultPayload']
            emit('staged', {'operationId': container['operationId'], 'containerSha256': container['containerSha256'],
                            'artifactBytes': len(raw), 'artifactSha256': hashlib.sha256(raw).hexdigest(),
                            'recordCount': result['recordCount'], 'valueCount': result['valueCount']})
            commit = control.next_recovery_command('commit')
            if commit['containerSha256'] != container['containerSha256']:
                raise recovery.RecoveryError('SENSITIVE_RECOVERY_INPUT_INVALID')
            control.check()
        receipt = session.recover_with_key_loader(grant, target, load_master, checkpoint=staged,
                                                 commit_context=run['commitContext'])
        record_audit('succeeded')
        return {'engine': 'sensitive', 'state': 'complete', 'productionReady': False,
                'receipt': {'recordCount': receipt['recordCount'], 'valueCount': receipt['valueCount'],
                            'target': recovery.RECOVERY_SECTION + '/' + recovery.RECOVERED_NAME,
                            'operationId': receipt['operationId'], 'containerSha256': receipt['containerSha256']}}
    except (recovery.RecoveryError, passphrase.PassphraseError, audit.AuditError) as error:
        try:
            record_audit('failed')
        except audit.AuditError:
            pass
        raise EngineError(error.code) from None
    finally:
        session.close()


def _dispatch_case(request, cwd, control):
    """Route one case method to its implementation.

    `control` is passed through rather than a pre-taken secret: only the seal
    needs one, and asking for it here keeps "a secret was requested" and "a
    secret was used" on the same code path.
    """
    method = request["method"]
    if method == 'sensitive.migrate-vault':
        return case_migrate_vault(request, control)
    if method == 'sensitive.recovery-session':
        return case_recovery_session(request, cwd, control)
    if method == 'sensitive.audit-read':
        return case_audit_read(request)
    if method == 'sensitive.audit-verify':
        return case_audit_verify(request, control)
    if method == 'sensitive.signature':
        return case_signature(request)
    if method == "sensitive.scan":
        return case_scan(request, cwd)
    if method == "sensitive.resolve":
        return case_resolve(request, cwd)
    if method == "sensitive.manual":
        return case_manual(request, cwd)
    if method == "sensitive.region-plan":
        return case_region_plan(request, cwd)
    if method == "sensitive.region-final-plan":
        return case_region_final_plan(request, cwd)
    if method == "sensitive.region-render":
        return case_region_render(request, cwd, control)
    if method == "sensitive.publish-safe-text":
        return case_publish_safe_text(request, cwd, control)
    secret = control.take_secret()
    try:
        return case_vault_seal(request, cwd, secret)
    finally:
        # The derived key is what this job produced; the passphrase is what it
        # was given, and it is dropped as soon as the key exists.
        for index in range(len(secret)):
            secret[index] = 0


def _bound_agent_material(request):
    """Read exactly one Main-bound safe document; the mutable pointer stays Main-only."""
    from desensitizer_core.publish import agent_access

    params = request["params"]
    relative = params["relativePath"]
    if (type(relative) is not str or not _PUBLISH_FILE.fullmatch(relative)
            or not _uuid(params["releaseId"])):
        raise EngineError(agent_access.CODE_REQUEST_INVALID)
    try:
        path = _path(params["filePath"])
        if (path.name != relative.split('/')[-1] or path.parent.name != "documents"
                or path.parents[1].name != params["releaseId"]
                or path.parents[2].name != "versions"
                or path.parents[3].name != "02_Agent脱敏材料"):
            raise EngineError(agent_access.CODE_REQUEST_INVALID)
    except (WorkerError, IndexError, ValueError, TypeError):
        raise EngineError(agent_access.CODE_REQUEST_INVALID) from None
    try:
        descriptor = _open_verified(path, params["fileIdentity"])
        with os.fdopen(descriptor, 'rb') as stream:
            before = os.fstat(stream.fileno())
            body = stream.read(_PUBLISH_FILE_BUDGET + 1)
            after = os.fstat(stream.fileno())
    except (OSError, WorkerError):
        raise EngineError(agent_access.CODE_READ_UNSTABLE) from None
    if (len(body) != params["sourceBytes"] or len(body) > _PUBLISH_FILE_BUDGET
            or (before.st_dev, before.st_ino, before.st_size, before.st_mtime_ns)
            != (after.st_dev, after.st_ino, after.st_size, after.st_mtime_ns)
            or not hmac.compare_digest(hashlib.sha256(body).hexdigest(), params["sourceSha256"])):
        raise EngineError(agent_access.CODE_INDEX_DRIFT)
    try:
        display = agent_access.material_display_from_bound_bytes(relative, body)
    except agent_access.AgentAccessError as error:
        raise EngineError(error.code) from None
    if len(display["material"]["paragraphs"]) > agent_access.MAX_DOCUMENTS:
        raise WorkerError("RESOURCE_LIMIT")
    result = {"engine": "agent", "state": "complete", "operation": "read-material",
              **display, "productionReady": False}
    if len(json.dumps(result, ensure_ascii=False, separators=(",", ":")).encode('utf-8')) > MAX_FRAME_BYTES - 4096:
        raise WorkerError("RESOURCE_LIMIT")
    return result


def _publish_root(request, cwd):
    """Recheck the exact granted publication root before any engine I/O."""
    from desensitizer_core.publish import atomic_release

    params = request["params"]
    root = _path(params["rootPath"])
    if root.name != "02_Agent脱敏材料" or not _same_path(root, _path(str(cwd))):
        raise EngineError("SENSITIVE_PUBLISH_ROOT_INVALID")
    descriptor = _open_verified(root, params["rootIdentity"], True)
    os.close(descriptor)
    if atomic_release._root_key(str(root)) != params["rootKey"]:
        raise EngineError("SENSITIVE_PUBLISH_STAGING_INVALID")
    return root


def _sealed_package_root(request):
    """Derive exactly the two safe read surfaces; no raw case path is a request field."""
    raw = request["params"]["safeText"]["packagePath"]
    try:
        package = _path(raw)
    except (WorkerError, TypeError, ValueError):
        raise EngineError("SENSITIVE_PUBLISH_CANDIDATE_INVALID") from None
    if (package.name != "publish-safe-text" or not _uuid(package.parent.name)
            or package.parent.parent.name != "02_解析中间产物"
            or package.parents[2].name != request["caseId"]):
        raise EngineError("SENSITIVE_PUBLISH_CANDIDATE_INVALID")
    return package, package.parents[2] / "05_发布暂存" / "regions" / "pages"


def _bound_safe_bytes(path, item, *, limit=_PUBLISH_FILE_BUDGET):
    """Open the granted object by final name and native identity at each read."""
    try:
        descriptor = _open_verified(path, item["identity"])
        with os.fdopen(descriptor, "rb") as source:
            body = source.read(limit + 1)
    except (OSError, WorkerError):
        raise EngineError("SENSITIVE_RELEASE_PLAN_STALE") from None
    if (len(body) != item["bytes"] or len(body) > limit
            or not hmac.compare_digest(hashlib.sha256(body).hexdigest(), item["sha256"])):
        raise EngineError("SENSITIVE_RELEASE_PLAN_STALE")
    return body


def _sealed_publish_plan(request, check=None, *, compare_expected=True):
    """Read every safe source and finish all budget/provenance checks before begin()."""
    from desensitizer_core.publish import agent_index, atomic_release, release_allowlist

    params = request["params"]
    package, page_dir = _sealed_package_root(request)
    files, pages = params["safeText"]["files"], params["safePages"]
    if len(files) + len(pages) + 1 > atomic_release.MAX_ENTRIES:
        raise EngineError(atomic_release.CODE_TOO_MANY_ENTRIES)
    if any(item["bytes"] > atomic_release.MAX_FILE_BYTES for item in files + pages):
        raise EngineError(atomic_release.CODE_ENTRY_TOO_LARGE)
    try:
        directory = _open_verified(package, params["safeText"]["packageIdentity"], True)
        os.close(directory)
    except (OSError, WorkerError):
        raise EngineError("SENSITIVE_RELEASE_PLAN_STALE") from None
    materials = []
    for item in files[:-1]:
        if check is not None:
            check()
        _bound_safe_bytes(package / item["name"], item)
        materials.append({"path": item["name"], "byteSize": item["bytes"],
                          "digest": item["sha256"]})
    for item in pages:
        if check is not None:
            check()
        _bound_safe_bytes(page_dir / (item["sha256"] + ".png"), item)
        materials.append({"path": "assets/" + item["sha256"] + ".png",
                          "byteSize": item["bytes"], "digest": item["sha256"]})
    report_item = files[-1]
    report_body = _bound_safe_bytes(package / "safety-report.json", report_item)
    try:
        report = json.loads(report_body.decode("utf-8"), object_pairs_hook=_object)
        if type(report) is not dict or agent_index._encode_document(report) != report_body:
            raise ValueError()
        source_plan = release_allowlist.plan_entries(materials)
        if source_plan["refused"] or source_plan["counts"]["copyCount"] != len(materials):
            raise ValueError()
        index, instructions = agent_index.plan_index(materials, report)
    except (ValueError, UnicodeError, ProtocolError, TypeError, KeyError):
        raise EngineError("SENSITIVE_PUBLISH_CANDIDATE_INVALID") from None
    if (report.get("releaseId") != params["releaseId"]
            or (compare_expected and (report.get("reportDigest") != params["reportDigest"]
                                      or source_plan["planDigest"] != params["sourcePlanDigest"]
                                      or index["indexDigest"] != params["indexDigest"]))):
        raise EngineError("SENSITIVE_RELEASE_PLAN_STALE")
    if (len(instructions.encode("utf-8")) > atomic_release.MAX_FILE_BYTES
            or len(report_body) > atomic_release.MAX_FILE_BYTES):
        raise EngineError(atomic_release.CODE_ENTRY_TOO_LARGE)
    return package, page_dir, report, index, instructions, source_plan


def _publish_sealed_plan(request, check=None):
    """Derive a plan from pinned safe files without an external publication grant."""
    from desensitizer_core.publish import atomic_release
    params = request["params"]
    _package, _pages, report, index, instructions, source = _sealed_publish_plan(
        request, check, compare_expected=False)
    entries = [{"path": item["name"], "byteSize": item["bytes"],
                "digest": item["sha256"]} for item in params["safeText"]["files"]]
    entries.extend({"path": "assets/" + item["sha256"] + ".png",
                    "byteSize": item["bytes"], "digest": item["sha256"]}
                   for item in params["safePages"])
    index_body = instructions.encode("utf-8")
    entries.append({"path": "案件材料索引.md", "byteSize": len(index_body),
                    "digest": hashlib.sha256(index_body).hexdigest()})
    entries.sort(key=lambda item: item["path"].encode("utf-8"))
    manifest_body = atomic_release.manifest_bytes(params["releaseId"], entries, {
        "sourcePlanDigest": source["planDigest"], "indexDigest": index["indexDigest"],
        "reportDigest": report["reportDigest"]})
    if "publicationBinding" in params:
        from desensitizer_core.publish import publication_v2
        manifest = json.loads(manifest_body)
        manifest.update(schemaVersion=2, releaseVersion=publication_v2.PUBLICATION_VERSION,
                        **params["publicationBinding"])
        manifest_body = publication_v2.canonical_bytes(manifest)
        publication_v2.parse_manifest(manifest_body)
    receipt = {"releaseId": params["releaseId"],
               "manifestDigest": hashlib.sha256(manifest_body).hexdigest(),
               "candidateContentDigest": atomic_release.content_digest(entries),
               "sourcePlanDigest": source["planDigest"],
               "indexDigest": index["indexDigest"],
               "reportDigest": report["reportDigest"],
               "materialByteSizes": [item["bytes"] for item in
                                     params["safeText"]["files"][:-1] + params["safePages"]],
               "reportBytes": params["safeText"]["files"][-1]["bytes"],
               "indexBytes": len(instructions.encode("utf-8"))}
    return _publish_receipt(receipt, "plan")


def _prepare_publication(request, cwd, check=None):
    """Only write the Main-created private job directory; never elect a head."""
    from desensitizer_core.publish import agent_index
    from desensitizer_core.sensitive import checked_io
    params = request["params"]
    target = _path(params["candidate"]["path"])
    expected = _path(str(cwd)) / "05_发布暂存" / "publication-candidates" / request["jobId"]
    if not _same_path(target, expected):
        raise EngineError("SENSITIVE_PUBLISH_CANDIDATE_INVALID")
    package, page_dir, report, expected_index, instructions, _source = _sealed_publish_plan(request, check)
    try:
        with checked_io.pinned_directory(str(target), params["candidate"]["identity"]):
            with ExitStack() as pins:
                directories = ['documents'] + (['assets'] if params['safePages'] else [])
                for directory in directories:
                    pins.enter_context(checked_io.pinned_directory(str(target / directory)))
                expected_names = {item['name'] for item in params['safeText']['files']}
                expected_names |= {'assets/' + item['sha256'] + '.png' for item in params['safePages']}
                expected_names.add('案件材料索引.md')
                files = {item['name']: item['identity'] for item in params['candidate']['files']}
                actual_names = {entry.name for entry in target.iterdir() if entry.name not in directories}
                for directory in directories:
                    actual_names |= {directory + '/' + entry.name for entry in (target / directory).iterdir()}
                if set(files) != expected_names or actual_names != expected_names:
                    raise EngineError('SENSITIVE_PUBLISH_CANDIDATE_INVALID')
                # Validate every Main-created leaf before truncating any leaf.
                for name, identity in files.items():
                    with checked_io.reader(str(target / name), expected_identity=identity) as source:
                        if source.read(1):
                            raise EngineError('SENSITIVE_PUBLISH_CANDIDATE_INVALID')
                receipt = _publish_sealed_plan(request, check)['receipt']
                for item in params['safeText']['files']:
                    if check is not None:
                        check()
                    _write_owned_publish_candidate(target / item['name'], _bound_safe_bytes(package / item['name'], item), files[item['name']])
                for item in params['safePages']:
                    if check is not None:
                        check()
                    name = 'assets/' + item['sha256'] + '.png'
                    _write_owned_publish_candidate(target / name, _bound_safe_bytes(page_dir / (item['sha256'] + '.png'), item), files[name])
                observed, text = agent_index.build_index(str(target), report)
                if observed['indexDigest'] != expected_index['indexDigest'] or text != instructions:
                    raise EngineError('SENSITIVE_PUBLISH_CANDIDATE_DRIFT')
                _write_owned_publish_candidate(target / '案件材料索引.md', text.encode('utf-8'), files['案件材料索引.md'])
                if check is not None:
                    check()
                return _publish_receipt(receipt, 'prepare')
    except OSError:
        raise EngineError("SENSITIVE_PUBLISH_CANDIDATE_INVALID") from None


def _publish_sealed(request, root, *, checkpoint=None, check=None):
    """Use the existing atomic engine; fill reads only sealed text and safe PNG."""
    from desensitizer_core.publish import agent_index, atomic_release, windows_acl

    params = request["params"]
    package, page_dir, report, expected_index, instructions, _source = _sealed_publish_plan(request, check)
    reached = []

    def at_checkpoint(stage):
        if check is not None:
            check()
        reached.append(stage)
        if checkpoint is not None:
            checkpoint(stage)

    def fill(staging):
        stage = Path(staging)
        (stage / "documents").mkdir()
        if params["safePages"]:
            (stage / "assets").mkdir()
        for item in params["safeText"]["files"][:-1]:
            if check is not None:
                check()
            body = _bound_safe_bytes(package / item["name"], item)
            _write_publish_candidate(stage / item["name"], body)
        for item in params["safePages"]:
            if check is not None:
                check()
            body = _bound_safe_bytes(page_dir / (item["sha256"] + ".png"), item)
            _write_publish_candidate(stage / "assets" / (item["sha256"] + ".png"), body)
        report_body = _bound_safe_bytes(package / "safety-report.json",
                                        params["safeText"]["files"][-1])
        _write_publish_candidate(stage / "safety-report.json", report_body)
        try:
            observed, text = agent_index.build_index(str(stage), report)
        except agent_index.AgentIndexError as error:
            raise EngineError(error.code) from None
        if observed["indexDigest"] != expected_index["indexDigest"] or text != instructions:
            raise EngineError("SENSITIVE_PUBLISH_CANDIDATE_DRIFT")
        _write_publish_candidate(stage / "案件材料索引.md", text.encode("utf-8"))

    sid = windows_acl.current_appcontainer_sid()
    result = atomic_release.publish(str(root), params["releaseId"], fill,
        {"sourcePlanDigest": params["sourcePlanDigest"],
         "indexDigest": params["indexDigest"], "reportDigest": params["reportDigest"]},
        checkpoint=at_checkpoint, secure_sid=sid, staging_uuid=request["jobId"],
        expected_root_key=params["rootKey"])
    if (result["current"].get("schemaVersion") != 1
            or result["current"]["releaseId"] != params["releaseId"]
            or result["current"]["manifestSha256"] != result["manifestDigest"]
            or tuple(reached) != atomic_release.CHECKPOINTS):
        raise WorkerError()
    current = {"releaseId": result["current"]["releaseId"],
               "manifestSha256": result["current"]["manifestSha256"]}
    return _publish_receipt({"current": current, "reached": reached}, "publish")


def _write_owned_publish_candidate(path, body, identity):
    from desensitizer_core.sensitive import checked_io
    with checked_io.writer(str(path), expected_identity=identity) as output:
        output.write(body)
        output.flush()
        os.fsync(output.fileno())


def _write_publish_candidate(path, body):
    with path.open("xb") as output:
        output.write(body)
        output.flush()
        os.fsync(output.fileno())


def _publish_status(value, root):
    """Project an engine inspection to the bounded release.status vocabulary.

    The engine's ledger can grow independently of one response frame. Main needs
    only membership, never the history rows or full version metadata on the pipe.
    An unreadable pointer or ledger makes membership unknowable and is refused.
    """
    from desensitizer_core.publish import atomic_release

    issues = value.get("issues")
    if type(issues) is not list:
        raise EngineError("SENSITIVE_PUBLISH_CANDIDATE_INVALID")
    if "ledger:SENSITIVE_PUBLISH_LEDGER_INVALID" in issues:
        raise EngineError("SENSITIVE_PUBLISH_LEDGER_INVALID")
    if "pointer:SENSITIVE_PUBLISH_POINTER_INVALID" in issues:
        raise EngineError("SENSITIVE_PUBLISH_POINTER_INVALID")
    if "pointer:SENSITIVE_PUBLISH_POINTER_DANGLING" in issues:
        raise EngineError("SENSITIVE_PUBLISH_POINTER_DANGLING")
    raw_versions, ledger, staging = (value.get("versions"), value.get("ledger"),
                                     value.get("staging"))
    entries = [] if ledger is None else ledger.get("entries") if type(ledger) is dict else None
    if type(raw_versions) is not list or type(entries) is not list or type(staging) is not list:
        raise EngineError("SENSITIVE_PUBLISH_CANDIDATE_INVALID")
    # MAX_ENTRIES is a single candidate's file budget. The append-only ledger
    # can legitimately outgrow it while the projected status still fits one
    # frame; never silently truncate history when deriving `unclaimed`.
    if any(len(items) > atomic_release.MAX_ENTRIES
           for items in (raw_versions, staging, issues)):
        raise EngineError(atomic_release.CODE_TOO_MANY_ENTRIES)
    if any(type(issue) is not str or not re.fullmatch(
            r"(pointer|journal|ledger|staging|stray):[^\s:]{1,160}", issue)
           for issue in issues):
        raise EngineError("SENSITIVE_PUBLISH_CANDIDATE_INVALID")
    versions = []
    for entry in raw_versions:
        release_id = entry.get("releaseId") if type(entry) is dict else None
        if not _uuid(release_id):
            raise EngineError("SENSITIVE_PUBLISH_CANDIDATE_INVALID")
        # inspect() deliberately lists directory names without re-reading their
        # bytes.  A chooser must not offer a bare or altered directory as an
        # unclaimed version, so use the engine's own switch/recovery verifier.
        verified_digest, reason = atomic_release._verify_version(str(root), release_id)
        if reason is not None or verified_digest != entry.get("manifestDigest"):
            raise EngineError("SENSITIVE_PUBLISH_CANDIDATE_INVALID")
        versions.append(release_id)
    if len(set(versions)) != len(versions):
        raise EngineError("SENSITIVE_PUBLISH_CANDIDATE_INVALID")
    current = value.get("current")
    if current is not None:
        if (type(current) is not dict or not _uuid(current.get("releaseId"))
                or type(current.get("manifestSha256")) is not str
                or not _HASH.fullmatch(current["manifestSha256"])):
            raise EngineError("SENSITIVE_PUBLISH_POINTER_INVALID")
        current = {"releaseId": current["releaseId"],
                   "manifestSha256": current["manifestSha256"]}
        if current["releaseId"] not in versions:
            raise EngineError("SENSITIVE_PUBLISH_POINTER_DANGLING")
    published = set()
    present = set(versions)
    for entry in entries:
        if type(entry) is not dict or not _uuid(entry.get("releaseId")):
            raise EngineError("SENSITIVE_PUBLISH_LEDGER_INVALID")
        if entry.get("kind") == atomic_release.LEDGER_KIND_PUBLISHED:
            # The engine never deletes committed versions. A ledger saying one
            # was published while its directory is absent is a one-sided loss,
            # not evidence that the release simply never existed.
            if entry["releaseId"] not in present:
                raise EngineError("SENSITIVE_PUBLISH_CANDIDATE_INVALID")
            published.add(entry["releaseId"])
    unclaimed = [release_id for release_id in versions
                 if release_id not in published
                 and (current is None or release_id != current["releaseId"])]
    status = {"current": current, "versions": versions,
              "unclaimed": unclaimed, "issues": issues}
    if len(json.dumps(status, ensure_ascii=False, separators=(",", ":")).encode("utf-8")) > MAX_FRAME_BYTES - 4096:
        raise EngineError(atomic_release.CODE_TOO_MANY_ENTRIES)
    return status


def _publish_receipt(value, operation, expected_release_id=None):
    """An engine receipt may name release-relative objects, never local paths."""
    if operation == "recover":
        value = _publish_recover_view(value)
    elif operation == "rollback":
        value = _publish_rollback_view(value, expected_release_id)
    def safe(item, depth=0):
        if depth > 8:
            return False
        if type(item) is str:
            return (len(item) <= 32767 and "\0" not in item
                    and not re.search(r"[A-Za-z]:[\\/]|\\\\", item)
                    and not item.startswith(("/", "\\"))
                    and ".." not in re.split(r"[\\/]", item))
        if type(item) is list:
            return all(safe(child, depth + 1) for child in item)
        if type(item) is dict:
            return all(type(key) is str and safe(key, depth + 1)
                       and safe(child, depth + 1)
                       for key, child in item.items())
        return item is None or type(item) in (int, bool)
    if type(value) is not dict or not safe(value):
        raise WorkerError("INTERNAL_ERROR")
    return {"engine": "publish", "state": "complete", "operation": operation, "receipt": value,
            "productionReady": False}


def _publish_rollback_view(value, expected_release_id):
    """A switched pointer is success only for the exact requested version."""
    if (type(value) is not dict or not _uuid(expected_release_id)
            or not {"releaseId", "previousReleaseId", "current"} <= set(value)):
        raise WorkerError("INTERNAL_ERROR")
    release_id, previous, current = (value.get("releaseId"),
                                     value.get("previousReleaseId"), value.get("current"))
    if (release_id != expected_release_id or (previous is not None and not _uuid(previous))
            or type(current) is not dict or current.get("releaseId") != expected_release_id
            or type(current.get("manifestSha256")) is not str
            or not _HASH.fullmatch(current["manifestSha256"])):
        raise WorkerError("INTERNAL_ERROR")
    return {"releaseId": release_id, "previousReleaseId": previous,
            "current": {"releaseId": expected_release_id,
                        "manifestSha256": current["manifestSha256"]}}


def _publish_recover_view(value):
    """Keep recovery's decision, never its nested post-run ledger or journal."""
    from desensitizer_core.publish import atomic_release

    if type(value) is not dict or type(value.get("pointerRepaired")) is not bool:
        raise WorkerError("INTERNAL_ERROR")
    current = value.get("current")
    if current is not None:
        if (type(current) is not dict or not _uuid(current.get("releaseId"))
                or type(current.get("manifestSha256")) is not str
                or not _HASH.fullmatch(current["manifestSha256"])):
            raise WorkerError("INTERNAL_ERROR")
        current = {"releaseId": current["releaseId"],
                   "manifestSha256": current["manifestSha256"]}
    if value["pointerRepaired"] and current is None:
        raise WorkerError("INTERNAL_ERROR")
    actions, unreferenced = value.get("actions"), value.get("unreferenced")
    if (type(actions) is not list or not actions
            or type(unreferenced) is not list
            or len(actions) > atomic_release.MAX_ENTRIES
            or len(unreferenced) > atomic_release.MAX_ENTRIES):
        raise EngineError(atomic_release.CODE_TOO_MANY_ENTRIES)
    bare = {atomic_release.ACTION_CLEARED_JOURNAL, atomic_release.ACTION_NOTHING_TO_DO}
    named = {atomic_release.ACTION_REMOVED_STAGING, atomic_release.ACTION_REMOVED_STRAY,
             atomic_release.ACTION_REPAIRED_POINTER, atomic_release.ACTION_LEFT_UNRECOGNISED,
             atomic_release.ACTION_KEPT_UNREFERENCED, atomic_release.ACTION_RECORDED_PUBLICATION}
    for action in actions:
        if type(action) is not str:
            raise WorkerError("INTERNAL_ERROR")
        name, sep, obj = action.partition(":")
        if name in bare:
            if sep:
                raise WorkerError("INTERNAL_ERROR")
        elif (name not in named or not sep or not obj or len(obj) > 255
              or re.search(r'[/\\:*?"<>|\x00-\x1f]', obj)):
            raise WorkerError("INTERNAL_ERROR")
        if name == atomic_release.ACTION_RECORDED_PUBLICATION and not _uuid(obj):
            raise WorkerError("INTERNAL_ERROR")
    if atomic_release.ACTION_NOTHING_TO_DO in actions and len(actions) != 1:
        raise WorkerError("INTERNAL_ERROR")
    if any(not _uuid(item) for item in unreferenced):
        raise WorkerError("INTERNAL_ERROR")
    return {"pointerRepaired": value["pointerRepaired"], "current": current,
            "actions": actions, "unreferenced": unreferenced}


def _publish_recover_preflight(root, adopt, published_witness=False):
    """Bound a write's later report before the engine cleans or repairs disk."""
    from desensitizer_core.publish import atomic_release

    snapshot = atomic_release.inspect(str(root))
    _publish_status(snapshot, root)
    parent = os.path.dirname(str(root))
    prefix = atomic_release._staging_prefix(str(root))
    prefixed = [name for name in os.listdir(parent) if name.startswith(prefix)]
    # Each parent entry yields at most one action.  Other actions name a version,
    # a root stray, a .next sibling, a pointer repair or a cleared journal.
    journal = snapshot["journal"]
    upper = (len(prefixed) + len(snapshot["versions"]) + len(snapshot["strays"])
             + int(snapshot["journalStray"]) + int(snapshot["ledgerStray"])
             + int(adopt) + int(published_witness) + int(journal is not None and journal["state"] != "idle"))
    upper = max(1, upper)  # The engine substitutes nothing-to-do for an empty list.
    if upper > atomic_release.MAX_ENTRIES:
        raise EngineError(atomic_release.CODE_TOO_MANY_ENTRIES)
    for name in prefixed:
        if len(name) > 255 or re.search(r'[/\\:*?"<>|\x00-\x1f]', name):
            raise EngineError("SENSITIVE_PUBLISH_CANDIDATE_INVALID")


def _dispatch_publish(request, cwd, *, checkpoint=None, check=None):
    if request['method'] in ('publish.plan', 'publish.prepare'):
        return _dispatch_publish_bound(request, cwd, checkpoint=checkpoint, check=check)
    from desensitizer_core.sensitive import checked_io
    try:
        with checked_io.pinned_directory(str(_path(request['params']['rootPath'])), request['params']['rootIdentity']):
            return _dispatch_publish_bound(request, cwd, checkpoint=checkpoint, check=check)
    except OSError:
        raise EngineError('SENSITIVE_PUBLISH_STAGING_INVALID') from None


def _dispatch_publish_bound(request, cwd, *, checkpoint=None, check=None):
    from desensitizer_core.publish import atomic_release, windows_acl

    method, params = request["method"], request["params"]
    if method in ("publish.plan", "publish.prepare"):
        package, _pages = _sealed_package_root(request)
        if not _same_path(package.parents[2], _path(str(cwd))):
            raise EngineError("SENSITIVE_PUBLISH_CANDIDATE_INVALID")
        return (_prepare_publication(request, cwd, check) if method == "publish.prepare"
                else _publish_sealed_plan(request, check))
    root = _publish_root(request, cwd)
    if method == "publish.inspect":
        return _publish_receipt(_publish_status(atomic_release.inspect(str(root)), root), "inspect")
    if method == "publish.publish":
        return _publish_sealed(request, root, checkpoint=checkpoint, check=check)
    if method == "publish.recover":
        _publish_recover_preflight(root, params["adopt"], "publishedWitness" in params)
    else:
        # The engine accepts older textual version names, but this wire surface
        # promises UUIDs.  Refuse before switch rather than discovering an
        # unreportable previousReleaseId after the pointer has moved.
        current = atomic_release._read_pointer(str(root))
        if current is not None and not _uuid(current["releaseId"]):
            raise EngineError("SENSITIVE_PUBLISH_POINTER_INVALID")
    # The SID is read from this worker's token. A caller-supplied SID would let a
    # request select a different principal and break the narrow parent ACL.
    sid = windows_acl.current_appcontainer_sid()
    if method == "publish.recover":
        value = atomic_release.recover(str(root), adopt=params["adopt"],
                                       to=params.get("releaseId"),
                                       **({"expected_pointer_sha256": params["expectedPointerSha256"],
                                           "expected_manifest_sha256": params["expectedManifestSha256"]}
                                          if params["adopt"] else {}),
                                       secure_sid=sid, expected_root_key=params["rootKey"],
                                       published_witness=params.get("publishedWitness"))
    else:
        value = atomic_release.rollback(str(root), to=params["releaseId"],
                                        secure_sid=sid, expected_root_key=params["rootKey"])
    return _publish_receipt(value, "recover" if method == "publish.recover" else "rollback",
                            params["releaseId"] if method == "publish.rollback" else None)


class _Control:
    """The job's stdin, read by exactly one thread and routed by frame shape.

    Two kinds of frame arrive on this stream while a job runs: cancels, and - for
    `vault.seal` only - the passphrase.  They cannot be read by two threads,
    because whichever thread wins the race takes the other's frame, and the one
    that loses reports it as a protocol error.  So there is one reader, and it
    puts each frame where it belongs.

    A secret is handed over through `take_secret`, which blocks until one has
    arrived.  That ordering is the point: `vault.seal` must not begin deriving a
    key from a secret it has not been given yet, and it must not proceed with an
    empty one either - it waits, and the job's own deadline ends the wait.
    """

    def __init__(self, request, early=None):
        self.request = request
        self.deadline = time.monotonic() + request["timeoutMs"] / 1000
        self.lock = threading.Lock()
        self.cancel_event = threading.Event()
        self.reason = None
        self.terminal = False
        self.secret = None
        self.secret_event = threading.Event()
        self.recovery_commands = queue.Queue(maxsize=3)
        # A passphrase that arrived before the request did, staged by
        # `run_worker`.  It is adopted rather than re-read, because it has
        # already been taken off the stream and there is no second copy of it.
        self.early = early
        # Set when the control stream has ended.  It separates "no passphrase
        # has arrived yet" from "no passphrase is coming", which are two
        # different refusals: one ends in `TIMEOUT`, the other in
        # `SENSITIVE_VAULT_KEY_UNAVAILABLE`.
        self.closed = threading.Event()
        # Set only when the stream ended cleanly between frames.  `closed` also
        # fires when the reader dies mid-frame, and the two are not the same
        # answer to a seal: one is "no passphrase was supplied", the other is
        # "the sender was cut off".
        self.ended = threading.Event()

    def _adopt_early(self):
        """Put a pre-request passphrase where the reader thread would have put it.

        Called once, under the lock, from the reader thread before it blocks -
        so the frame is still owned by exactly one thread and `take_secret`
        cannot miss a secret that the sender had already delivered.
        """
        value = self.early
        self.early = None
        if value is None:
            return
        self.secret = value
        self.secret_event.set()

    def check(self):
        if self.reason:
            raise WorkerError(self.reason)
        # A stream that ended between frames is a control channel that went away
        # without the closing frame a job is supposed to end with.  It is a
        # protocol failure, and it is raised from here rather than recorded by
        # the reader because the reader must not decide it: for a seal the same
        # event is not an error at all, it is the answer to "is a passphrase
        # coming" (`take_secret` checks `ended` first), and a reader that set
        # `reason` would race that answer and win.
        if self.ended.is_set():
            raise WorkerError("PROTOCOL_ERROR")
        if time.monotonic() >= self.deadline:
            raise WorkerError("TIMEOUT")

    def check_running(self):
        """`check` without the end-of-stream verdict.

        The case methods spawn a worker thread that is the only thing entitled
        to say what the job's outcome is - a seal that finds no passphrase
        answers `SENSITIVE_VAULT_KEY_UNAVAILABLE`, and a selector loop that
        reported `PROTOCOL_ERROR` for the same stream would be answering a
        question it was not asked.  Cancels and the deadline still apply here;
        only the stream's ending is left to the thread that knows what it means.
        """
        if self.reason:
            raise WorkerError(self.reason)
        if time.monotonic() >= self.deadline:
            raise WorkerError("TIMEOUT")

    def take_secret(self):
        """Block until the passphrase has arrived, or the job has run out of time.

        Returning `None` would be indistinguishable from "a secret of nothing
        was sent", and a vault opened on an empty secret is a vault that seals
        under a key anyone can derive - so a missing secret is a named refusal,
        never a default.

        The stream ending is not the same event as the deadline expiring.  A
        closed stdin that never carried a secret means the passphrase is not
        coming at all, so the refusal is immediate and named; waiting for the
        deadline would report `TIMEOUT` for a job that failed instantly, and the
        lawyer would read "it hung" instead of "no passphrase was supplied".

        That is why the stream check comes *before* `check()` and not after it.
        A stream that ends without the passphrase sets two things at once - the
        control reader records it as the protocol failure it is for a document
        method, and this event fires - and for a seal the second one is the
        truthful answer.  Letting `check()` run first would report
        `PROTOCOL_ERROR` for a job that was refused, correctly and entirely, for
        want of a passphrase.
        """
        while not self.secret_event.is_set():
            if self.ended.is_set() and not self.secret_event.is_set():
                raise EngineError("SENSITIVE_VAULT_KEY_UNAVAILABLE")
            self.check()
            if self.secret_event.wait(0.01):
                break
        with self.lock:
            secret = self.secret
            self.secret = None
        if secret is None:
            raise EngineError("SENSITIVE_VAULT_KEY_UNAVAILABLE")
        # A `bytearray`, not `bytes`: bytes are immutable, so a copy of the
        # passphrase could be left behind by any caller that touched it and no
        # later step could clear it.
        return bytearray(secret.take())

    def drop_secret(self):
        with self.lock:
            if isinstance(self.secret, SecretFrame):
                self.secret.wipe()
            self.secret = None

    def next_recovery_command(self, expected):
        while True:
            self.check()
            try:
                value = self.recovery_commands.get(timeout=0.01)
            except queue.Empty:
                continue
            if value['stage'] != expected:
                raise WorkerError('PROTOCOL_ERROR')
            return value['data']

    def read_controls(self, stream):
        cancelled = False
        try:
            with self.lock:
                self._adopt_early()
            while True:
                frame = read_frame(stream)
                if frame is None:
                    # The stream ended between frames.  What that means is not
                    # decided here: `check()` reports it as the protocol failure
                    # it is for a job that was still running, and `take_secret`
                    # reads the same event as "no passphrase is coming".  A
                    # reader that set `reason` would answer both questions with
                    # one word and race the seal's answer to lose.
                    #
                    # `ended` also separates this from a stream that died
                    # mid-frame: both are protocol failures for the frames
                    # already read, but only the first one means "no passphrase
                    # was supplied" - the second means the sender was cut off,
                    # and calling that a missing passphrase names the wrong
                    # remedy.
                    self.ended.set()
                    return
                kind, value = frame
                with self.lock:
                    if self.terminal:
                        if kind == "secret":
                            value.wipe()
                        return
                    if kind == "secret":
                        # Exactly one, and only before the job has one: a second
                        # secret frame means two passphrases are in flight for one
                        # vault, and choosing between them would be a guess.
                        if cancelled or self.secret_event.is_set():
                            value.wipe()
                            self.reason = "PROTOCOL_ERROR"
                            self.cancel_event.set()
                            return
                        self.secret = value
                        self.secret_event.set()
                        continue
                    if value['type'] == 'recovery.command':
                        if (cancelled or self.request['method'] != 'sensitive.recovery-session'
                                or any(value[key] != self.request[key] for key in _IDENTITY)):
                            raise ProtocolError()
                        self.recovery_commands.put_nowait(value)
                        continue
                    if (value["type"] != "cancel" or cancelled
                            or any(value[key] != self.request[key] for key in _IDENTITY)):
                        self.reason = "PROTOCOL_ERROR"
                        self.cancel_event.set()
                        return
                    cancelled = True
                    self.reason = value["reason"]
                    self.cancel_event.set()
        except BaseException:
            with self.lock:
                if not self.terminal and self.reason is None:
                    self.reason = "PROTOCOL_ERROR"
                    self.cancel_event.set()
        finally:
            # Announced on every exit path, including the protocol-error ones:
            # once this thread is gone nothing else can arrive on the stream, so
            # a waiter that has not been served should stop waiting.
            self.closed.set()


def _commit(data, cwd, control, filename='document.md'):
    if filename not in ('document.md', 'mineru-request.json', 'pdf-sample.json'):
        raise WorkerError()
    directory = _open_verified(cwd, control.request["params"]["outputDirectoryIdentity"], True)
    temporary = cwd / ("." + control.request["requestId"] + ".tmp")
    created = False
    try:
        with temporary.open("xb") as stream:
            created = True
            for offset in range(0, len(data), 65536):
                control.check()
                stream.write(data[offset:offset + 65536])
            stream.flush()
            os.fsync(stream.fileno())
        with control.lock:
            control.check()
            output = cwd / filename
            if os.name == "nt":
                os.rename(temporary, output)  # Windows rename fails if destination exists.
            else:
                os.link(temporary, output)  # Atomic no-replace publication on POSIX.
                temporary.unlink()
            control.terminal = True
    finally:
        if created:
            try:
                temporary.unlink(missing_ok=True)
            except OSError:
                pass
        os.close(directory)


def run_worker(input_stream, output_stream, cwd):
    # The request opens the job, but it is not guaranteed to be the first frame
    # on the wire.  The passphrase travels on this same stream and its sender is
    # told only what it cannot do - it must not go by argument list, environment
    # or a temporary file - never that it has to wait for the request to be
    # written first.  So a `secret` frame that arrives ahead of the request is a
    # legal frame in a legal order, and treating it as a protocol error would
    # refuse exactly the delivery the design asks for.
    #
    # Nothing is decided here beyond the label: the early secret is held until
    # the reader thread exists and then handed to it, so that "the stream is
    # read by exactly one thread" still holds - it is that thread that owns the
    # frame, this is only staging.
    early = None
    try:
        while True:
            frame = read_frame(input_stream)
            if frame is None:
                raise ProtocolError()
            kind, value = frame
            if kind == "secret":
                # Exactly one early secret: a second one means two passphrases
                # are in flight for one vault, which is the same guess the
                # reader thread refuses.
                if early is not None:
                    value.wipe()
                    raise ProtocolError()
                early = value
                continue
            if value["type"] != "request":
                raise ProtocolError()
            request = value
            break
    except BaseException:
        if early is not None:
            early.wipe()
        return 2
    sequence = 0
    def emit(kind, **payload):
        nonlocal sequence
        sequence += 1
        body = json.dumps({**{key: request[key] for key in _IDENTITY}, "type": kind,
                           "sequence": sequence, **payload}, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
        output_stream.write(struct.pack(">I", len(body)) + body)
        output_stream.flush()
    control = _Control(request, early)
    control.emit = emit
    # `_Control` owns `early` from here on: the reader thread adopts it, and the
    # worker no longer holds a second reference to a live passphrase.
    early = None
    threading.Thread(target=control.read_controls, args=(input_stream,), daemon=True).start()
    try:
        emit("progress", stage="starting", percent=0)
        # `check_running`, not `check`: at this point the method is known but its
        # branch has not been entered, and end-of-stream does not mean the same
        # thing in every branch.  For a document method a stream that ends
        # between frames is a protocol failure; for a seal it is the answer to
        # "is a passphrase coming" and must be reported as a missing key.  The
        # stream can already have ended by the time the interpreter finishes
        # importing - the sender writes its frame and closes - so deciding the
        # verdict here would let a seal report `PROTOCOL_ERROR` for a refusal
        # that is entirely about the passphrase.  `run_case` checks `ended`
        # itself, and the non-case branches below still use `check()`.
        control.check_running()
        emit("progress", stage="checking", percent=10)
        if request["method"] in _CASE_METHODS:
            return run_case(request, cwd, control, emit)
        if request["method"] in _PUBLISH_METHODS:
            return run_publish(request, cwd, control, emit)
        if request["method"] == _AGENT_METHOD:
            return run_agent(request, control, emit)
        if request["method"] == "core.status":
            with control.lock:
                control.check()
                control.terminal = True
            emit("result", result={"core": "ready"})
            return 0
        completed = queue.Queue(maxsize=1)
        def convert():
            try:
                data = prepare_conversion(request, cwd)
                control.check()
                completed.put(("prepared", None))
                if request['method'] == 'document.pdf-sample':
                    filename = 'pdf-sample.json'
                    sampled = sample_pdf_document(data)
                    markdown = (json.dumps(sampled, ensure_ascii=True, separators=(',', ':')) + '\n').encode('utf-8')
                else:
                    result = convert_document(data, request["params"]["format"])
                    handoff = getattr(result, 'mineru_request', None)
                    filename = 'mineru-request.json' if handoff else 'document.md'
                    if handoff:
                        if request['params']['format'] != 'pdf':
                            raise WorkerError()
                        handoff = {**handoff, 'workspaceId': request['caseId'], 'jobId': request['jobId'],
                                   'materialId': Path(request['params']['inputPath']).stem}
                        markdown = (json.dumps(handoff, ensure_ascii=True, separators=(',', ':')) + '\n').encode('utf-8')
                    else:
                        markdown = result.markdown.encode("utf-8")
                if len(markdown) > MAX_OUTPUT_BYTES:
                    raise WorkerError()
                completed.put(("result", (filename, markdown)))
            except BaseException as error:
                try:
                    candidate = getattr(error, "code", None)
                    allowed = type(candidate) is str and candidate in _SAMPLE_ERRORS
                except BaseException:
                    candidate, allowed = None, False
                code = candidate if request['method'] == 'document.pdf-sample' and allowed else "INTERNAL_ERROR"
                completed.put(("error", code))
        threading.Thread(target=convert, daemon=True).start()
        while True:
            control.check()
            try:
                kind, value = completed.get(timeout=0.01)
            except queue.Empty:
                continue
            control.check()
            if kind == "prepared":
                emit("progress", stage="sampling" if request['method'] == 'document.pdf-sample' else "converting", percent=20)
            elif kind == "error":
                raise WorkerError(value)
            else:
                filename, content = value
                if request['method'] == 'document.pdf-sample':
                    emit("progress", stage="writing", percent=90)
                _commit(content, Path(cwd), control, filename)
                emit("result", result={"output": filename, "sha256": hashlib.sha256(content).hexdigest(),
                                       "bytes": len(content), "sourceSha256": request["params"]["sourceSha256"]})
                return 0
    except BaseException as error:
        with control.lock:
            control.terminal = True
            if isinstance(error, WorkerError) or isinstance(error, EngineError):
                code = error.code
            else:
                code = "INTERNAL_ERROR"
        try:
            emit("error", error={"code": code, "message": _ERRORS.get(code, _ENGINE_MESSAGE)})
            # The refusal has to reach the host's stdout, not just this pipe.
            # `emit` returns as soon as the bytes are written, and `os._exit`
            # discards whatever the OS has not delivered yet - so a process that
            # returned here would occasionally die with its own refusal still in
            # the pipe buffer, and the host would report a bare exit code where a
            # named error was sent.  That is the one reading this file cannot
            # tolerate: "no passphrase was supplied" and "the worker vanished"
            # would be the same measurement.  Flushing does not make delivery
            # certain - nothing above a blocking read can - which is why the host
            # also still reports the exit code.
            output_stream.flush()
        except BaseException:
            pass
        return 2
    finally:
        # On every exit path, including the ones that never took a secret (where
        # it is a no-op).  A wipe that only ran on the success path would leave
        # the passphrase alive in exactly the run where something went wrong -
        # which is the run most likely to carry a stray copy into a report.
        control.drop_secret()


def run_case(request, cwd, control, emit):
    """The case branch of `run_worker`.

    A `vault.seal` needs the passphrase before it can do anything, and the
    passphrase arrives as a second frame shape on the same stream the cancels
    use.  The reader thread owns that stream and routes the frame; the seal asks
    for the secret when it needs it, and that request blocks until the frame
    arrives or the job's deadline passes.
    """
    completed = queue.Queue(maxsize=1)

    def work():
        try:
            result = _dispatch_case(request, cwd, control)
            completed.put(("result", result))
        except EngineError as error:
            # An engine code crosses the boundary as itself (§4.3.1).  It is not
            # offered to `WorkerError`, whose job is to keep this worker's own
            # vocabulary closed - asking it to carry an engine code is what
            # turned a named refusal into `INTERNAL_ERROR` before.
            completed.put(("error", error.code))
        except BaseException as error:
            try:
                candidate = getattr(error, "code", None)
            except BaseException:
                candidate = None
            completed.put(("error", candidate if type(candidate) is str else "INTERNAL_ERROR"))

    threading.Thread(target=work, daemon=True).start()
    while True:
        control.check_running()
        try:
            kind, value = completed.get(timeout=0.01)
        except queue.Empty:
            continue
        control.check_running()
        if kind == "error":
            # The queue carries a bare code, so which class it belonged to has
            # to be decided here.  `WorkerError` first: it is the narrower set,
            # and a name in it means this worker spoke; anything else that
            # matches the code shape is the engine speaking.
            if value in _ERRORS:
                raise WorkerError(value)
            raise EngineError(value)
        control.terminal = True
        # The worker decides the answer's *contents*; Main decides where the
        # answer goes.  `_container` is the product body, not part of the answer,
        # so it is lifted out here: what goes over the wire is the engine's own
        # shape, and the body is left on the job's own write surface for Main to
        # pick up and wrap.
        result = dict(value)
        container = result.pop("_container", None)
        if container is not None:
            _commit_case(container, Path(cwd), request, control)
        emit("result", result=result)
        return 0


def run_agent(request, control, emit):
    """One bounded read with no write surface and no pointer access."""
    completed = queue.Queue(maxsize=1)
    def work():
        try:
            completed.put(("result", _bound_agent_material(request)))
        except BaseException as error:
            candidate = getattr(error, "code", None)
            completed.put(("error", candidate if type(candidate) is str else "INTERNAL_ERROR"))
    threading.Thread(target=work, daemon=True).start()
    while True:
        control.check_running()
        try:
            kind, value = completed.get(timeout=0.01)
        except queue.Empty:
            continue
        if kind == "error":
            if value in _ERRORS:
                raise WorkerError(value)
            raise EngineError(value)
        control.terminal = True
        emit("progress", stage="complete", percent=100)
        emit("result", result=value)
        return 0


def run_publish(request, cwd, control, emit):
    """One bounded publish primitive; Main owns readiness and H1-H6 gates."""
    completed = queue.Queue(maxsize=1)

    def work():
        try:
            def checkpoint(stage):
                from desensitizer_core.publish import atomic_release
                emit("progress", stage=stage,
                     percent=10 + 80 * (atomic_release.CHECKPOINTS.index(stage) + 1)
                     // len(atomic_release.CHECKPOINTS))
            completed.put(("result", _dispatch_publish(request, cwd,
                checkpoint=checkpoint if request["method"] == "publish.publish" else None,
                check=control.check_running)))
        except BaseException as error:
            candidate = getattr(error, "code", None)
            completed.put(("error", candidate if type(candidate) is str else "INTERNAL_ERROR"))

    threading.Thread(target=work, daemon=True).start()
    while True:
        control.check_running()
        try:
            kind, value = completed.get(timeout=0.01)
        except queue.Empty:
            continue
        if kind == "error":
            if value in _ERRORS:
                raise WorkerError(value)
            raise EngineError(value)
        control.terminal = True
        emit("progress", stage="complete", percent=100)
        emit("result", result=value)
        return 0


# The name the seal's envelope travels under, inside the job's own output
# directory.  Main reads it from there and wraps it in the commit container that
# becomes `03_实体与映射/mapping.json`; the envelope itself never lands on the
# case's mapping path, because that path holds the container and nothing else
# (§4.7.4.4 的 (i)：`mapping.json`「要么不写，要么就是容器」).
#
# The name is deliberately not `mapping.json`: this file is a transport body, not
# the case's mapping, and the two must not be mistakable for one another at a
# glance - conflating them is the shape of the defect this arrangement fixes.
ENVELOPE_PRODUCT_NAME = "mapping.envelope.json"


def _commit_case(product, cwd, request, control):
    """Write the action's product onto the job's own write surface, once.

    The destination is not a parameter, and that is the point.  It is `cwd` - the
    directory the host started this worker in, which the grant issued as
    `02_解析中间产物/<jobId>` - so the only thing this function can reach is the
    one place the job was granted.  An earlier revision took a target and, for the
    seal, aimed it at the case root: reaching there needed a second grant (the
    root itself), and the write it performed put the *bare* envelope on
    `03_实体与映射/mapping.json`, the path the design reserves for the container.
    Removing the parameter removes the reachable surface rather than merely
    correcting the path used on it.

    What is written is the envelope verbatim, not a container: the container is
    Main's, assembled around this body with the operation identity and the
    ledger's predecessor digest that only Main holds.

    The bytes are `canonical(envelope)` - no trailing newline, because that is the
    exact byte string `envelope_receipt` hashed into `envelopeSha256`, so Main can
    check the body it read against the reading it was told, without either side
    having to canonicalise again.
    """
    directory = _open_verified(cwd, request["params"]["outputDirectoryIdentity"], True)
    os.close(directory)
    destination = _path(str(cwd))
    published = destination / ENVELOPE_PRODUCT_NAME
    body = json.dumps(product, ensure_ascii=False, sort_keys=True,
                      separators=(",", ":")).encode("utf-8")
    temporary = destination / ("." + request["requestId"] + ".tmp")
    created = False
    try:
        with temporary.open("xb") as stream:
            created = True
            stream.write(body)
            stream.flush()
            os.fsync(stream.fileno())
        with control.lock:
            control.check()
            if os.name == "nt":
                os.rename(temporary, published)
            else:
                os.link(temporary, published)
                temporary.unlink()
    finally:
        if created:
            try:
                temporary.unlink(missing_ok=True)
            except OSError:
                pass


def main():
    # Protect the real wire before a converter can write to Python streams, CRT
    # descriptors or Win32 standard handles. Reader is unbuffered: a blocked daemon
    # never holds sys.stdin's buffered lock during interpreter finalization.
    protocol = redirect_standard_output()
    with os.fdopen(protocol, "wb", buffering=0) as output:
        if len(sys.argv) != 1:
            return 2
        # Keep this object alive in the reader thread. Closing a CRT pipe while
        # another thread blocks in read can itself block on Windows. Process exit
        # owns descriptor cleanup, including when stdin deliberately remains open.
        source = os.fdopen(os.dup(0), "rb", buffering=0)
        return run_worker(source, output, Path.cwd())


if __name__ == "__main__":
    try:
        code = main()
    except BaseException:
        code = 2
    os._exit(code)
