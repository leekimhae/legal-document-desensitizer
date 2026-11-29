import io
import stat
import unittest
import zipfile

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
