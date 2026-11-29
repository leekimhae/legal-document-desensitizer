"""Structured text extraction through the offline Paddle job and artifact boundary."""
import hashlib
import io
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch
import uuid
import zipfile

REPO = Path(__file__).absolute().parents[2]
sys.path.insert(0, str(REPO / 'python-core'))
from desensitizer_core import paddle_ocr
from desensitizer_core import sidecar_worker
from desensitizer_core.document_sources import requires_image_review
from test_mineru_ocr import native_identity
from test_mineru_worker import frame, messages


def docx(overrides=None):
    word = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
    rels = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
    def p(text):
        return '<w:p><w:r><w:t>' + text + '</w:t></w:r></w:p>'
    parts = {
        '[Content_Types].xml': '<Types/>', '_rels/.rels': '<Relationships/>',
        'word/document.xml': f'<w:document xmlns:w="{word}" xmlns:r="{rels}"><w:body>'
            '<w:p><w:pPr><w:pStyle w:val="Heading2"/></w:pPr><w:r><w:t>例会</w:t></w:r></w:p>'
            + p('正文') + '<w:tbl><w:tr><w:tc><w:tcPr><w:gridSpan w:val="2"/><w:vMerge w:val="restart"/></w:tcPr>'
            + p('金额') + '</w:tc><w:tc>' + p('十元') + '</w:tc></w:tr>'
            '<w:tr><w:tc><w:tcPr><w:vMerge/></w:tcPr><w:p/></w:tc><w:tc>'
            '<w:p><w:r><w:rPr><w:b/></w:rPr><w:t>王</w:t></w:r><w:r><w:t>小明</w:t></w:r></w:p>'
            '</w:tc></w:tr></w:tbl>'
            '<w:sectPr><w:headerReference r:id="rH"/><w:footerReference r:id="rF"/></w:sectPr>'
            '</w:body></w:document>',
        'word/_rels/document.xml.rels': f'<Relationships><Relationship Id="rH" Type="{rels}/header" Target="header2.xml"/>'
            f'<Relationship Id="rF" Type="{rels}/footer" Target="footer3.xml"/></Relationships>',
        'word/header2.xml': f'<w:hdr xmlns:w="{word}">{p("页眉")}</w:hdr>',
        'word/footer3.xml': f'<w:ftr xmlns:w="{word}">{p("页脚")}</w:ftr>',
        'word/header1.xml': f'<w:hdr xmlns:w="{word}">{p("已删除的页眉")}</w:hdr>'
    }
    stream = io.BytesIO()
    with zipfile.ZipFile(stream, 'w', zipfile.ZIP_DEFLATED) as archive:
        for name, value in (parts | (overrides or {})).items():
            archive.writestr(name, value)
    return stream.getvalue()


class PaddleDocumentsTests(unittest.TestCase):
    def test_text_pages_exclude_actual_word_images_but_allow_an_empty_textbox_fallback(self):
        empty_shape = '<ftr><drawing><txbxContent>页码</txbxContent></drawing><imagedata title=""/></ftr>'
        self.assertFalse(requires_image_review(docx({'word/footer3.xml': empty_shape}), 'docx'))
        for parts in (
            {'word/media/scan.png': b'pixels'},
            {'word/footer3.xml': '<ftr><imagedata src="external-scan"/></ftr>'},
            {'word/_rels/header2.xml.rels': '<Relationships><Relationship Type="a/image" TargetMode="External" Target="scan"/></Relationships>'},
        ):
            self.assertTrue(requires_image_review(docx(parts), 'docx'))

    def test_html_image_and_background_require_pixels_across_supported_encodings(self):
        for encoding in ('utf-8', 'gb18030', 'utf-16'):
            self.assertFalse(requires_image_review('<p style="color:red">正文</p>'.encode(encoding), 'html'))
            for visual in ('<IMG src="scan">', '<svg><image href="scan"/></svg>', '<object data="page.pdf"></object>',
                           '<style>.p {background:url(scan)}</style>', '<div background="scan"></div>'):
                self.assertTrue(requires_image_review(('<p>正文</p>' + visual).encode(encoding), 'html'))

    def test_region_worker_verifies_original_handle_digest_and_image_requirement(self):
        digest = lambda data: hashlib.sha256(data).hexdigest()
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            batch, material = str(uuid.uuid4()), str(uuid.uuid4())
            path = root / '01_原始材料' / batch / (material + '.html')
            path.parent.mkdir(parents=True)
            for body, blocked in ((b'<p>text</p>', False), (b'<p>text</p><img src="scan.png">', True)):
                path.write_bytes(body)
                inspection = dict(documentId=material, batchId=batch, extension='.html', bytes=len(body),
                                  identity=native_identity(path), sha256=digest(body))
                index = dict(textInspections=[inspection], caseDocuments=[
                    dict(documentId=material, sourceKind='verified-text', sourceSha256=digest(body))])
                if blocked:
                    with self.assertRaisesRegex(sidecar_worker.EngineError, 'SENSITIVE_REGION_SOURCE_UNAVAILABLE'):
                        sidecar_worker._verify_text_originals(root, index)
                else:
                    sidecar_worker._verify_text_originals(root, index)
                path.write_bytes(body + b'x')
                with self.assertRaisesRegex(sidecar_worker.EngineError, 'SENSITIVE_REGION_REGION_STALE'):
                    sidecar_worker._verify_text_originals(root, index)

    def convert(self, data, suffix, *, digest=None):
        with tempfile.TemporaryDirectory(prefix='中文例会-') as directory:
            root = Path(directory)
            source = root / '01_原始材料' / str(uuid.uuid4()) / (str(uuid.uuid4()) + '.' + suffix)
            source.parent.mkdir(parents=True)
            source.write_bytes(data)
            output = root / '02_解析中间产物' / str(uuid.uuid4()) / 'ocr.json'
            output.parent.mkdir(parents=True)
            digest = digest or hashlib.sha256(data).hexdigest()
            params = dict(inputPath=str(source), outputPath=str(output), sourceSha256=digest,
                inputIdentity=native_identity(source), outputDirectoryIdentity=native_identity(output.parent),
                format='html' if suffix == 'htm' else suffix)
            with patch.object(paddle_ocr, 'recognize_page', side_effect=AssertionError('image model used')):
                result = paddle_ocr.ocr(params, lambda *_: None)
            self.assertEqual(sorted(p.name for p in output.parent.iterdir()), ['document.md', 'ocr.json'])
            self.assertEqual(result['sha256'], hashlib.sha256(output.read_bytes()).hexdigest())
            manifest = json.loads(output.read_bytes())
            body = (output.parent / 'document.md').read_bytes()
            self.assertEqual(manifest['markdown'], dict(path='document.md', bytes=len(body),
                sha256=hashlib.sha256(body).hexdigest()))
            self.assertEqual(manifest['sourceSha256'], digest)
            self.assertEqual(result['quality']['pageCount'], len(manifest['pages']))
            self.assertFalse(result['quality']['confidence']['available'])
            return body.decode('utf-8'), manifest, result

    def test_docx_headings_paragraphs_merged_table_and_used_header_footer_in_reading_order(self):
        text, manifest, result = self.convert(docx(), 'docx')
        self.assertEqual(manifest['format'], 'docx')
        self.assertEqual(manifest['pages'], [{'page': 1}])
        self.assertEqual([b['kind'] for b in manifest['blocks']],
                         ['paragraph', 'heading', 'paragraph', 'table', 'paragraph'])
        values = ['页眉', '## 例会', '正文', '金额', '十元', '页脚']
        self.assertEqual(sorted(values, key=text.index), values)
        self.assertNotIn('已删除', text)
        self.assertEqual(text.count('金额'), 1)
        self.assertEqual(text.count('王小明'), 1)
        self.assertGreater(result['quality']['totalChars'], 0)

    def test_txt_decodes_utf8_gbk_gb18030_and_preserves_layout(self):
        for encoding, body in [('utf-8-sig', '名字'), ('gbk', '中文'), ('gb18030', '𠀀字段')]:
            source = '  第一行\r\n\r\n' + body + '\n'
            with self.subTest(encoding=encoding):
                text, manifest, _ = self.convert(source.encode(encoding), 'txt')
                self.assertEqual(text, source.replace('\r\n','\n'))
                self.assertEqual(manifest['format'], 'txt')

    def test_html_and_htm_drop_hidden_content_and_keep_structure_entities_inline_spacing(self):
        source = '<html><head><title>秘密</title></head><body><h1>清单</h1><p>A <b>&amp;</b> B</p><ol><li>条目</li></ol>' \
            '<table><tr><td>甲</td><td>乙</td></tr></table><script>泄漏</script></body></html>'
        for suffix in ['html', 'htm']:
            text, manifest, _ = self.convert(source.encode('gb18030'), suffix)
            self.assertEqual([b['kind'] for b in manifest['blocks']], ['heading','paragraph','list-item','table'])
            for expected in ['# 清单','A ','&',' B','1. 条目','甲','乙']:
                self.assertIn(expected, text)
            self.assertNotIn('泄漏', text)
            self.assertNotIn('秘密', text)

    def test_nested_html_tables_and_merged_cells_preserve_order(self):
        html = '<table><tr><td colspan="2">汇总</td><td>金额</td></tr><tr><td>甲<table><tr><td>乙</td></tr></table>丙</td><td>丁</td><td>戊</td></tr></table>'
        text, manifest, _ = self.convert(html.encode(), 'html')
        self.assertEqual([b['kind'] for b in manifest['blocks']], ['table'])
        self.assertIn('| 汇总 |  | 金额 |', text)
        self.assertEqual([text.count(v) for v in '甲乙丙丁戊'], [1]*5)
        self.assertEqual(sorted('甲乙丙丁戊', key=text.index), list('甲乙丙丁戊'))

    def test_inline_style_and_link_boundaries_preserve_sensitive_spans_and_breaks(self):
        source = '<p>王<strong>小</strong>明 138<a href="https://example.invalid/">0013</a>8000<br>地址</p>'
        text, _, _ = self.convert(source.encode(), 'html')
        self.assertEqual(text, '王小明 13800138000  \n地址')

    def test_framed_text_job_uses_bundled_stdlib_and_never_loads_image_models(self):
        with tempfile.TemporaryDirectory(prefix='中文例会-') as directory:
            root = Path(directory)
            case, material, job = str(uuid.uuid4()), str(uuid.uuid4()), str(uuid.uuid4())
            source = root / case / '01_原始材料' / str(uuid.uuid4()) / (material + '.docx')
            source.parent.mkdir(parents=True)
            source.write_bytes(docx())
            output = root / case / '02_解析中间产物' / job / 'ocr.json'
            output.parent.mkdir(parents=True)
            params = dict(inputPath=str(source), outputPath=str(output), format='docx',
                sourceSha256=hashlib.sha256(source.read_bytes()).hexdigest(), inputIdentity=native_identity(source),
                outputDirectoryIdentity=native_identity(output.parent))
            script = ("import os,sys;sys.path.insert(0," + repr(str(REPO / 'python-core')) + ")\n"
                      "from desensitizer_core import mineru_worker,paddle_adapter\n"
                      "paddle_adapter.is_confined_job=lambda:True\n"
                      "code=mineru_worker.main()\n"
                      "assert not {'paddleocr','paddle','numpy','PIL'} & sys.modules.keys()\n"
                      "os._exit(code)")
            executable = REPO / '.runtime/python/python.exe' if os.name == 'nt' else sys.executable
            with subprocess.Popen([str(executable), '-I', '-B', '-c', script], stdin=subprocess.PIPE,
                                  stdout=subprocess.PIPE, stderr=subprocess.PIPE) as process:
                process.stdin.write(frame(dict(protocolVersion=1, requestId=str(uuid.uuid4()), caseId=case,
                    jobId=job, type='request', method='mineru.ocr', timeoutMs=30000, params=params)))
                process.stdin.flush()
                process.wait(timeout=30)
                self.assertEqual(process.stderr.read(), b'')
                wire = process.stdout.read()
                self.assertNotIn('王小明'.encode(), wire)
                response = messages(wire)
                self.assertEqual(process.returncode, 0)
                self.assertEqual([m.get('stage') for m in response[:-1]], ['starting','checking','converting','writing','complete'])
                self.assertEqual(response[-1]['result']['sha256'], hashlib.sha256(output.read_bytes()).hexdigest())

    def test_large_text_uses_multiple_logical_pages_and_preserves_exact_bytes(self):
        data = ('第一行\n' * 220000).encode()
        text, manifest, result = self.convert(data, 'txt')
        self.assertEqual(text.encode(), data)
        self.assertGreater(result['bytes'], 1048576)
        self.assertEqual(result['quality']['totalChars'], 660000)

    def test_rejects_unsafe_xml_bad_zip_invalid_text_and_digest_mismatch(self):
        for data, suffix, digest in [(docx({'word/header2.xml':'<!DOCTYPE a [<!ENTITY e "unsafe">]><a>&e;</a>'}), 'docx', None),
                (b'PK-broken', 'docx', None), (b'abc\x00def', 'txt', None), (b'abc', 'txt','0'*64)]:
            with self.subTest(suffix=suffix), self.assertRaises(paddle_ocr.OcrError):
                self.convert(data, suffix, digest=digest)


if __name__ == '__main__':
    unittest.main()
