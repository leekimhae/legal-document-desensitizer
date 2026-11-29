import io
from pathlib import Path
import stat
import subprocess
import sys
import unittest
import zipfile

from desensitizer_core import artifact_document
from desensitizer_core.artifact_document import artifact_markdown


class ArtifactDocumentTests(unittest.TestCase):
    def word_with_members(self, members):
        buffer = io.BytesIO()
        with zipfile.ZipFile(buffer, 'w') as archive:
            archive.writestr('[Content_Types].xml', '<Types/>')
            archive.writestr('_rels/.rels', '<Relationships/>')
            archive.writestr('word/document.xml',
                             '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
                             '<w:body><w:p><w:r><w:t>签字：【人名1】</w:t></w:r></w:p></w:body></w:document>')
            for path, mode, content in members:
                info = zipfile.ZipInfo()
                # Write the literal on-disk spelling, including on Windows.
                info.filename = path
                info.external_attr = mode << 16
                archive.writestr(info, content)
        return buffer.getvalue()

    def test_workbuddy_empty_word_directory_markers(self):
        data = self.word_with_members([(r'word\theme/', stat.S_IFDIR, b''),
                                       (r'word\_rels/', stat.S_IFDIR, b'')])
        self.assertEqual(artifact_markdown(data), '签字：【人名1】')

    def test_mixed_separator_exception_requires_a_safe_unique_empty_directory(self):
        invalid_members = [
            [(r'word\theme.xml', stat.S_IFREG, b'<part/>')],
            [(r'word\theme/', stat.S_IFDIR, b'x')],
            [(r'word\theme/', stat.S_IFREG, b'')],
            [(r'word\theme/', stat.S_IFLNK, b'')],
            [(r'word\..\theme/', stat.S_IFDIR, b'')],
            [(r'word\theme/', stat.S_IFDIR, b''), ('Word/theme/', stat.S_IFDIR, b'')],
        ]
        for members in invalid_members:
            with self.subTest(members=members), self.assertRaisesRegex(ValueError, 'FILE_ERROR'):
                artifact_markdown(self.word_with_members(members))

    def test_word_runs_paragraphs_and_table_cells(self):
        document = ('<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>'
                    '<w:p><w:r><w:t>代理【人</w:t></w:r><w:r><w:t>名1】。</w:t></w:r></w:p>'
                    '<w:tbl><w:tr><w:tc><w:p><w:r><w:t>单位</w:t></w:r></w:p></w:tc></w:tr>'
                    '<w:tr><w:tc><w:p><w:r><w:t>【企业1】</w:t></w:r></w:p></w:tc></w:tr></w:tbl>'
                    '</w:body></w:document>')
        buffer = io.BytesIO()
        with zipfile.ZipFile(buffer, 'w') as archive:
            archive.writestr('[Content_Types].xml', '<Types/>')
            archive.writestr('_rels/.rels', '<Relationships/>')
            archive.writestr('word/document.xml', document)
        self.assertEqual(artifact_markdown(buffer.getvalue()), '代理【人名1】。\n\n| 单位 |\n| --- |\n| 【企业1】 |')

    def test_invalid_package_refused(self):
        with self.assertRaises(ValueError):
            artifact_markdown(b'not a document')

    def run_reader(self, source):
        return subprocess.run([sys.executable, '-I', '-B', str(Path(artifact_document.__file__).resolve())],
                              input=source, capture_output=True, timeout=30, check=False)

    def test_isolated_reader_keeps_metadata_out_of_preflight_text(self):
        source = self.word_with_members([
            ('docProps/core.xml', stat.S_IFREG, '<metadata>【其他案99】</metadata>'.encode('utf-8')),
            ('word/comments.xml', stat.S_IFREG, '<comments>【批注77】</comments>'.encode('utf-8')),
        ])
        result = self.run_reader(source)
        self.assertEqual((result.returncode, result.stdout.decode('utf-8'), result.stderr),
                         (0, '签字：【人名1】', b''))

    def test_bounded_reader_reports_a_file_limit_without_partial_text(self):
        # This document fits the input byte limit but exceeds the XML parser's depth limit.
        buffer = io.BytesIO()
        with zipfile.ZipFile(buffer, 'w') as archive:
            archive.writestr('[Content_Types].xml', '<Types/>')
            archive.writestr('_rels/.rels', '<Relationships/>')
            archive.writestr('word/document.xml',
                             '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
                             '<w:body><w:p><w:r><w:t>【人名1】</w:t></w:r></w:p>'
                             + '<w:sdt>' * 128 + '</w:sdt>' * 128 + '</w:body></w:document>')
        result = self.run_reader(buffer.getvalue())
        self.assertEqual((result.returncode, result.stdout, result.stderr), (2, b'', b''))

    def test_bad_input_reports_only_a_format_error(self):
        result = self.run_reader(b'private sample from an invalid document')
        self.assertEqual((result.returncode, result.stdout, result.stderr), (1, b'', b''))
