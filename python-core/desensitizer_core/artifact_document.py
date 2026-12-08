"""Read only DOCX bytes on stdin and return visible paragraphs and tables as UTF-8."""
from pathlib import Path
import sys

if __name__ == '__main__':
    # The bundled interpreter runs in isolated mode, without the caller's cwd.
    sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from desensitizer_core.mineru_ocr import OcrError
from desensitizer_core.paddle_documents import structured_text


class ArtifactDocumentLimit(ValueError):
    """The source or its extracted contents exceed the file reader's budget."""


def artifact_markdown(data):
    try:
        markdown, _, _ = structured_text(data, 'docx', main_xml_limit=128 * 1024**2)
    except OcrError as error:
        if error.code == 'DOCUMENT_LIMIT_EXCEEDED':
            raise ArtifactDocumentLimit('FILE_LIMIT') from None
        raise ValueError('FILE_ERROR') from None
    except Exception:
        raise ValueError('FILE_ERROR') from None
    return markdown


if __name__ == '__main__':
    try:
        source = sys.stdin.buffer.read(32 * 1024**2 + 1)
        if len(source) > 32 * 1024**2:
            sys.exit(2)
        result = artifact_markdown(source).encode('utf-8')
        if len(result) > 32 * 1024**2:
            sys.exit(2)
        sys.stdout.buffer.write(result)
    except ArtifactDocumentLimit:
        sys.exit(2)
    except Exception:
        sys.exit(1)
