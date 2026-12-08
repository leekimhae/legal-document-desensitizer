import io
import unittest
import zipfile
from xml.etree import ElementTree as E
from desensitizer_core.artifact_word import LIMIT, prepare, render, safe_body, W, visible
import base64


class ArtifactWordTests(unittest.TestCase):
    def package(self, body, extra=None):
        result = io.BytesIO()
        with zipfile.ZipFile(result, 'w') as z:
            z.writestr('[Content_Types].xml', '<Types/>')
            z.writestr('_rels/.rels', '<Relationships/>')
            z.writestr('word/document.xml', '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' + body + '</w:body></w:document>')
            for name, content in (extra or {}).items():
                z.writestr(name, content)
        return result.getvalue()

    def test_docx_safety_rebuild_excludes_foreign_objects_hidden_deleted_and_field_instructions(self):
        data = self.package('<w:p><w:r><w:t>保留【人</w:t></w:r><w:r><w:rPr><w:b/></w:rPr><w:t>名1】</w:t></w:r>'
                            '<w:hyperlink><w:r><w:t>链接正文</w:t></w:r></w:hyperlink>'
                            '<w:r><w:rPr><w:vanish/></w:rPr><w:t>隐藏代称【人名88】</w:t></w:r>'
                            '<w:del><w:r><w:t>已删除</w:t></w:r></w:del>'
                            '<w:r><w:instrText>INCLUDETEXT evil</w:instrText><w:object>恶意嵌入</w:object><w:drawing>外图</w:drawing></w:r></w:p>',
                            {'word/_rels/document.xml.rels': '<Relationships><Relationship Target="https://example.invalid"/></Relationships>',
                             'word/embeddings/object.bin': 'foreign bytes'})
        model = prepare('docx', base64.b64encode(data).decode())
        self.assertEqual(model['text'], '保留【人名1】链接正文')
        result = render(model, {'【人名1】': '合成甲'}, '保留合成甲链接正文')
        with zipfile.ZipFile(io.BytesIO(result)) as z:
            self.assertNotIn('word/embeddings/object.bin', z.namelist())
            for name in z.namelist():
                self.assertNotIn(b'example.invalid', z.read(name))
            doc = E.fromstring(z.read('word/document.xml'))
            self.assertEqual(len(doc.findall('.//' + W + 'b')), 1)
            self.assertNotIn('INCLUDETEXT', z.read('word/document.xml').decode())

    def test_controlled_parser_rejects_dtd_traversal_and_oversize_archive(self):
        for data in [self.package('<!DOCTYPE evil><w:p/>'), self.package('<w:p/>', {'../escape.xml': 'x'})]:
            with self.assertRaises(Exception):
                prepare('docx', base64.b64encode(data).decode())
        with self.assertRaises(OverflowError):
            prepare('txt', '字' * (LIMIT // 3 + 1))

    def test_txt_is_not_markdown_and_numbers_use_real_numbering(self):
        model = prepare('txt', '# 普通正文\n\n* 非列表\n**原样**')
        body = E.fromstring(model['xml'])
        self.assertEqual(len(body.findall('.//' + W + 'p')), 4)
        self.assertEqual(len(body.findall('.//' + W + 'numPr')), 0)
        self.assertEqual(visible(body), '# 普通正文\n\n* 非列表\n**原样**')
        model = prepare('md', '1. 一\n2. 二\n- 三')
        with zipfile.ZipFile(io.BytesIO(render(model, {}, model['text']))) as z:
            n = E.fromstring(z.read('word/numbering.xml'))
            self.assertEqual([child.tag for child in n], [W+'abstractNum', W+'abstractNum', W+'num', W+'num'])

    def test_invalid_xml_controls_cannot_create_a_broken_word_file(self):
        model = prepare('txt', '含非法控制符\x01的正文')
        with self.assertRaises(E.ParseError):
            render(model, {}, model['text'])

    def test_replacement_is_single_pass_and_preserves_unknown_and_ambiguous(self):
        model = prepare('md', '**【人名1】**【企业1】【客户1】【人名99】')
        expected = '【企业1】合成企业【客户1】【人名99】'
        data = render(model, {'【人名1】': '【企业1】', '【企业1】': '合成企业'}, expected)
        body, _, _ = safe_body(data)
        self.assertEqual(visible(body), expected)


if __name__ == '__main__':
    unittest.main()
