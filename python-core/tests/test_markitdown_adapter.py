"""Real conversion fixtures and forbidden capability probes in the embedded Python."""
from contextlib import ExitStack, redirect_stderr, redirect_stdout
import hashlib
import importlib.metadata
import io
import os
from pathlib import Path
import socket
import subprocess
import sys
import unittest
import warnings
from unittest.mock import patch
import zipfile

sys.dont_write_bytecode = True
REPO = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(REPO / "python-core"))
from desensitizer_core.markitdown_adapter import AdapterError, convert_document


def docx(extra=()):
    output = io.BytesIO()
    with zipfile.ZipFile(output, "w", zipfile.ZIP_DEFLATED) as archive:
        archive.writestr("[Content_Types].xml", '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>')
        archive.writestr("_rels/.rels", '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>')
        archive.writestr("word/document.xml", '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>Local document evidence</w:t></w:r></w:p></w:body></w:document>')
        for name, data in extra:
            with warnings.catch_warnings():
                warnings.simplefilter("ignore", UserWarning)
                archive.writestr(name, data)
    return output.getvalue()


def pdf():
    text = b"BT /F1 12 Tf 72 720 Td (Local PDF evidence) Tj ET"
    objects = [b"<< /Type /Catalog /Pages 2 0 R >>", b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
               b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
               b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
               b"<< /Length " + str(len(text)).encode() + b" >>\nstream\n" + text + b"\nendstream"]
    output = b"%PDF-1.4\n"
    offsets = [0]
    for index, obj in enumerate(objects, 1):
        offsets.append(len(output))
        output += f"{index} 0 obj\n".encode() + obj + b"\nendobj\n"
    start = len(output)
    output += b"xref\n0 6\n0000000000 65535 f \n"
    output += b"".join(f"{offset:010d} 00000 n \n".encode() for offset in offsets[1:])
    return output + f"trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n{start}\n%%EOF\n".encode()


class AdapterTests(unittest.TestCase):
    def test_01_offline_import_and_four_real_converters(self):
        # A network/process attempt must fail the test even if upstream catches its exception.
        attempts = []

        def forbidden(*args, **kwargs):
            attempts.append("forbidden capability")
            raise AssertionError("forbidden capability")

        stdout, stderr = io.StringIO(), io.StringIO()
        with ExitStack() as stack:
            for target in ["socket.socket.connect", "socket.socket.connect_ex", "socket.getaddrinfo",
                           "subprocess.Popen", "os.system", "importlib.metadata.entry_points"]:
                stack.enter_context(patch(target, side_effect=forbidden))
            stack.enter_context(patch.dict(os.environ, {"OPENAI_API_KEY": "synthetic-probe",
                "AZURE_OPENAI_API_KEY": "synthetic-probe", "AZURE_DOCUMENT_INTELLIGENCE_ENDPOINT": "https://invalid.example",
                "EXIFTOOL_PATH": "forbidden.exe", "HTTP_PROXY": "http://invalid.example:9"}))
            stack.enter_context(redirect_stdout(stdout))
            stack.enter_context(redirect_stderr(stderr))
            # First conversion includes integrity verification and all import-time behavior.
            result = convert_document("本地文本证据".encode(), "txt")
            self.assertIn("本地文本证据", result.markdown)
            for kind, data, text in [
                ("txt", b"Local text evidence", "Local text evidence"),
                ("html", b'<h1>Local HTML evidence</h1><img src="https://invalid.example/tracker"><script>secret()</script>', "Local HTML evidence"),
                ("docx", docx(), "Local document evidence"),
                ("pdf", pdf(), "Local PDF evidence"),
            ]:
                with self.subTest(format=kind):
                    result = convert_document(data, kind)
                    self.assertIn(text, result.markdown)
                    self.assertEqual(result.source_sha256, hashlib.sha256(data).hexdigest())
                    self.assertEqual(result.format, kind)
                    self.assertEqual(result.adapter_version, "markitdown-0.1.7/t03.4-v1")
            self.assertEqual(attempts, [])
            self.assertEqual(stdout.getvalue(), "")
            self.assertEqual(stderr.getvalue(), "")
        for name in ["openai", "azure", "youtube_transcript_api", "speech_recognition",
                     "markitdown", "magika", "onnxruntime", "requests"]:
            self.assertNotIn(name, sys.modules)

    def test_unsupported_formats_and_uri_inputs(self):
        for kind in ["zip", "epub", "xlsx", "pptx", "url", "youtube", "png", "DOCX", "../pdf", None, []]:
            with self.subTest(format=kind), self.assertRaises(AdapterError):
                convert_document(b"source", kind)
        for data in ["https://invalid.example/doc.pdf", Path("source.pdf"), io.BytesIO(b"test"), bytearray(b"test")]:
            with self.subTest(type=type(data)), self.assertRaises(AdapterError):
                convert_document(data, "pdf")

    def test_clients_and_generic_options_cannot_be_supplied(self):
        for key in ["llm_client", "requests_session", "enable_plugins", "exiftool_path", "url", "docintel_endpoint"]:
            with self.subTest(key=key), self.assertRaises(TypeError):
                convert_document(b"source", "txt", **{key: object()})

    def test_exact_import_limit_passes_the_real_text_converter(self):
        data = b"x" * (32 * 1024 * 1024)
        result = convert_document(data, "txt")
        self.assertEqual(result.markdown.encode("utf-8"), data)
        self.assertEqual(result.source_sha256, hashlib.sha256(data).hexdigest())

    def test_bounds_signatures_and_safe_errors(self):
        for data, kind in [(b"", "txt"), (b"x" * (32 * 1024 * 1024 + 1), "txt"),
                           (b"private-value", "pdf"), (b"PK\x03\x04private-value", "docx"),
                           (b"\x00\x01binary", "txt"), (b"%PDF-private-value", "pdf")]:
            with self.subTest(format=kind), self.assertRaises(AdapterError) as context:
                convert_document(data, kind)
            self.assertNotIn("private-value", str(context.exception))

    def test_hostile_docx_containers(self):
        for entries in [[("../escape", b"x")], [("word/document.xml", b"duplicate")],
                        [("a", b"x"), ("a/b", b"x")], [("Case", b"x"), ("case", b"x")],
                        [("word/payload", b"x" * 1_000_000)],
                        [("word/vbaProject.bin", b"macro")]]:
            with self.subTest(entries=[str(x[0]) for x in entries]):
                with self.assertRaises(AdapterError):
                    convert_document(docx(entries), "docx")
        link = zipfile.ZipInfo("word/link")
        link.create_system = 3
        link.external_attr = 0o120777 << 16
        with self.assertRaises(AdapterError):
            convert_document(docx([(link, b"target")]), "docx")

    def test_docx_external_resources_and_xml_entities_are_rejected(self):
        for xml in [b'<Relationships><Relationship TargetMode="External" Type="image" Target="file:///private.png"/></Relationships>',
                    b'<!DOCTYPE root [<!ENTITY e SYSTEM "file:///private.txt">]><root>&e;</root>']:
            with self.subTest(xml=xml), self.assertRaises(AdapterError):
                convert_document(docx([("word/_rels/document.xml.rels", xml)]), "docx")

    def test_only_selected_upstream_converters_are_loaded(self):
        convert_document(b"hello", "txt")
        loaded = {name.rsplit(".", 1)[-1] for name in sys.modules
                  if name.startswith("_case_markitdown_017.converters.")}
        self.assertEqual(loaded, {"_docx_converter", "_html_converter", "_plain_text_converter", "_pdf_converter", "_markdownify"})


if __name__ == "__main__":
    unittest.main()
