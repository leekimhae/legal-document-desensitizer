import io
import unittest
import zipfile

from desensitizer_core.artifact_document import artifact_markdown


class ArtifactDocumentTests(unittest.TestCase):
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
