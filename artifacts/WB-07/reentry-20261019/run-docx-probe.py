"""Run existing synthetic DOCX oracles with a disposable cobble-free conversion path."""
import hashlib
import importlib
import importlib.machinery
import io
import json
from pathlib import Path
import subprocess
import sys
import types
import zipfile

ROOT = Path(__file__).resolve().parents[3]
HERE = Path(__file__).resolve().parent
WORK = ROOT / '.task-work/wb07-reentry-20261019'
assert (ROOT / 'package.json').is_file()
sys.dont_write_bytecode = True
sys.path[:0] = [str(WORK / 'python'), str(ROOT / 'python-core')]
from desensitizer_core.markitdown_adapter import AdapterError, _preflight_docx


def load_html_converter():
    # Reuse the exact pinned source without importing any Python DOCX converter.
    for suffix, directory in [('', 'markitdown'), ('.converters', 'markitdown/converters')]:
        name = '_wb07_probe_markitdown' + suffix
        package = types.ModuleType(name)
        package.__path__ = [str(WORK / 'python' / directory)]
        package.__package__ = name
        package.__spec__ = importlib.machinery.ModuleSpec(name, loader=None, is_package=True)
        sys.modules[name] = package
    return importlib.import_module('_wb07_probe_markitdown.converters._html_converter').HtmlConverter()


def conversion(data, converter):
    try:
        _preflight_docx(data)
    except AdapterError:
        raise
    except Exception:
        # Mirror convert_document's existing public mapping for malformed containers/XML.
        raise AdapterError() from None
    run = subprocess.run(['node', str(HERE / 'docx-worker.cjs')], input=data,
                         stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                         cwd=ROOT, timeout=20, check=False,
                         creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0))
    if run.returncode != 0 or run.stderr:
        raise RuntimeError('PROBE_WORKER_FAILED')
    result = json.loads(run.stdout)
    html = result['html']
    markdown = converter.convert_string(html, strict=True).markdown
    if not markdown.strip():
        raise AdapterError('EMPTY_DOCUMENT')
    return markdown, result['warningCount']


def variant(base, kind):
    # All content is original synthetic text. Never open an actual user document.
    with zipfile.ZipFile(io.BytesIO(base)) as archive:
        members = {name: archive.read(name) for name in archive.namelist()}
    document = members['word/document.xml'].decode('utf-8')
    relations = members['word/_rels/document.xml.rels'].decode('utf-8')
    if kind == 'footnote':
        marker, part, relation = 'WB07FootnoteSynthetic', 'footnotes', 'footnotes'
        insertion = '<w:r><w:footnoteReference w:id="2"/></w:r>'
        payload = '<w:footnotes xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:footnote w:id="2"><w:p><w:r><w:t>' + marker + '</w:t></w:r></w:p></w:footnote></w:footnotes>'
        document = document.replace('</w:p>', insertion + '</w:p>', 1)
    elif kind == 'comment':
        marker, part, relation = 'WB07CommentSynthetic', 'comments', 'comments'
        document = document.replace('</w:p>', '<w:r><w:commentReference w:id="2"/></w:r></w:p>', 1)
        payload = '<w:comments xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:comment w:id="2" w:author="synthetic"><w:p><w:r><w:t>' + marker + '</w:t></w:r></w:p></w:comment></w:comments>'
    else:
        marker, part, relation = 'WB07HeaderSynthetic', 'header1', 'header'
        payload = '<w:hdr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:p><w:r><w:t>' + marker + '</w:t></w:r></w:p></w:hdr>'
        reference = '<w:headerReference w:type="default" r:id="rIdWB07"/>'
        document = document.replace('<w:sectPr>', '<w:sectPr>' + reference)
        if reference not in document:
            document = document.replace('</w:body>', '<w:sectPr>' + reference + '</w:sectPr></w:body>')
    relations = relations.replace('</Relationships>', '<Relationship Id="rIdWB07" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/' + relation + '" Target="' + part + '.xml"/></Relationships>')
    members['word/document.xml'] = document.encode()
    members['word/_rels/document.xml.rels'] = relations.encode()
    members['word/' + part + '.xml'] = payload.encode()
    content_type = 'application/vnd.openxmlformats-officedocument.wordprocessingml.' + relation + '+xml'
    members['[Content_Types].xml'] = members['[Content_Types].xml'].replace(b'</Types>', ('<Override PartName="/word/' + part + '.xml" ContentType="' + content_type + '"/></Types>').encode())
    output = io.BytesIO()
    with zipfile.ZipFile(output, 'w', zipfile.ZIP_DEFLATED) as archive:
        for name, body in members.items():
            info = zipfile.ZipInfo(name, (2000, 1, 1, 0, 0, 0))
            info.compress_type = zipfile.ZIP_DEFLATED
            archive.writestr(info, body)
    return output.getvalue(), marker


def main():
    converter = load_html_converter()
    corpus = ROOT / 'tests/fixtures/T03.3'
    cases = [case for case in json.loads((corpus / 'cases.json').read_text('utf-8'))['cases'] if case['format'] == 'docx']
    results = []
    for case in cases:
        data = (corpus / case['file']).read_bytes()
        assert hashlib.sha256(data).hexdigest() == case['sha256']
        try:
            markdown, warnings = conversion(data, converter)
            assert 'error' not in case
            if 'expected' in case:
                assert markdown == (corpus / case['expected']).read_text('utf-8'), 'EXACT_MARKDOWN_MISMATCH'
            assert all(text in markdown for text in case.get('contains', [])), 'MISSING_REQUIRED_TEXT'
            assert all(text not in markdown for text in case.get('absent', [])), 'FORBIDDEN_TEXT_PRESENT'
            results.append({'id': case['id'], 'status': 'pass', 'kind': 'conversion-oracle', 'warningCount': warnings})
        except AdapterError as error:
            assert error.code == case.get('error'), (case['id'], error.code)
            results.append({'id': case['id'], 'status': 'pass', 'kind': 'existing-preflight-rejection', 'error': error.code})
    observations = []
    base = (corpus / 'docx-structure.docx').read_bytes()
    for kind in ['footnote', 'comment', 'header']:
        data, marker = variant(base, kind)
        fixture = WORK / 'synthetic-fixtures' / (kind + '.docx')
        fixture.parent.mkdir(parents=True, exist_ok=True)
        fixture.write_bytes(data)
        markdown, warnings = conversion(data, converter)
        observations.append({'kind': kind, 'scope': 'observational-only-no-existing-product-oracle',
                             'markerRetained': marker in markdown, 'warningCount': warnings,
                             'inputSha256': hashlib.sha256(data).hexdigest(),
                             'markdownSha256': hashlib.sha256(markdown.encode()).hexdigest()})
    forbidden = sorted(name for name in sys.modules if name == 'mammoth' or name.startswith('mammoth.') or name == 'cobble' or name.startswith('cobble.'))
    assert not forbidden
    receipt = {'schemaVersion': 1, 'status': 'SYNTHETIC_CONVERSION_FEASIBILITY_ONLY',
               'mammothJsVersion': '1.13.0', 'nodeVersion': subprocess.check_output(['node', '--version'], text=True).strip(),
               'existingDocxCases': len(cases), 'existingOracleResults': results,
               'additionalObservations': observations, 'pythonMammothOrCobbleModulesLoaded': forbidden,
               'productRuntimeModified': False, 'appContainerTested': False,
               'mineruDependencyRemovalProven': False, 'transitiveLicensesApproved': False,
               'functionalAcceptance': False, 'formalAcceptance': False,
               'distributionAllowed': False, 'productionReady': False}
    binding_paths = [HERE / 'run-docx-probe.py', HERE / 'docx-worker.cjs',
                     HERE / 'docx-probe-sources.json', corpus / 'cases.json',
                     ROOT / 'references/markitdown/runtime-lock.json',
                     ROOT / 'python-core/desensitizer_core/markitdown_adapter.py']
    receipt['sourceBindings'] = [{'path': path.relative_to(ROOT).as_posix(),
                                  'bytes': len(path.read_bytes()),
                                  'sha256': hashlib.sha256(path.read_bytes()).hexdigest()}
                                 for path in binding_paths]
    (HERE / 'docx-probe-results.json').write_text(json.dumps(receipt, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print(json.dumps({'existingDocxCasesPassed': len(results), 'additionalObservations': observations, 'pythonMammothOrCobbleModulesLoaded': forbidden}))


if __name__ == '__main__':
    main()
