"""Markdown an Agent may be pointed at, with nothing pointing back out
(`safe-markdown-v1`).

T07.1.  The reviewed text of a case already has the parties' names replaced by
tokens.  That is a statement about *words*, and this layer is about **where the
text sends its reader**: a link whose destination is somebody else's server, an
image that fetches a resource the lawyer never approved, a destination written
as `javascript:` or `data:`, or a relative path that walks up out of the release
folder.  The mandate is the four families in `FAMILIES`, and each of them is a
different mistake:

* **egress** - the text still points at a network.  An Agent reading a release
  is meant to be able to answer "what does this document reference", and a
  reference that leaves the case folder is exactly what the publish boundary
  exists to stop.
* **hidden** - content a reader of the rendered page never sees as text: an HTML
  comment, a character that renders as nothing, an element whose body is styled
  away or run instead of shown.  Redaction that a reviewer cannot see is not
  redaction, so this family is removed wherever it occurs.
* **uri** - a destination whose scheme is dangerous, unknown to this layer, or
  written so that a reader and a parser would disagree about it.  An
  unrecognised scheme is refused rather than allowed, because "we did not
  recognise it" is not "it is a file next door".
* **resource** - a reference that *is* local but does not resolve inside the
  release: an absolute path, a DOS drive, a UNC share, a path that walks above
  the release root, or a path whose extension the publisher will not rebuild.

Three decisions shape the implementation, and all three are stated as properties
of the output rather than as intentions:

**The output is the source minus a set of spans.**  Every finding records the
exact spans it deletes (`removals`), not a replacement string, so the safe text
is derivable from the report alone - and this module derives it twice, once
while copying the kept text forward and once by deleting the reported spans, and
refuses to return unless the two agree.  A link is not deleted whole: its
*destination* goes and its label stays, because the label is the case's own
reviewed words and a sanitizer that silently ate them would be a redaction
nobody asked for.  An image, by contrast, has no words worth keeping, so a
refused image goes entire.  One consequence is worth naming: a label that itself
contains a URL keeps that URL into the next round, which is why the pass runs to
a fixed point instead of once - the safe text is what survives repeated reading,
not what one pass left behind.

**A construct that never closes is not guessed at.**  An unterminated comment,
or a hidden element with no closing tag, is removed to the end of the document,
because that is what a browser would hide.  Ending it at the next line break
would be a guess about where the author meant to stop, and a guess that leaks is
worse than a removal that is too large.

**Nothing here carries the removed text.**  A finding has no field that could
hold it: coordinates, counts, a codepoint, a bounded scheme token, a bounded
element name, and four enums.  The report is meant to be readable by anyone who
is allowed to see counts, and the removed text is by construction the text that
someone decided not to publish.
"""
import sys
sys.dont_write_bytecode = True

import hashlib
import html
import json
import re

PUBLISH_VERSION = 'safe-markdown-v1'

# The four things this layer removes, and the label each carries on screen.  A
# family is not a severity: it says which mistake was made, since the repairs
# differ - an egress link keeps its label, a hidden element takes its body.
FAMILY_EGRESS = 'egress'
FAMILY_HIDDEN = 'hidden'
FAMILY_URI = 'uri'
FAMILY_RESOURCE = 'resource'
FAMILIES = (FAMILY_EGRESS, FAMILY_HIDDEN, FAMILY_URI, FAMILY_RESOURCE)
FAMILY_LABELS = {
    FAMILY_EGRESS: '外链',
    FAMILY_HIDDEN: '隐藏数据',
    FAMILY_URI: '危险 URI',
    FAMILY_RESOURCE: '目录外资源引用',
}

# Eight kinds, and every one of them is a different repair.  `external-link`
# keeps the label; `external-image` goes whole; `bare-url` is a URL with no label
# to keep at all.
KIND_EXTERNAL_LINK = 'external-link'
KIND_EXTERNAL_IMAGE = 'external-image'
KIND_BARE_URL = 'bare-url'
KIND_HTML_COMMENT = 'html-comment'
KIND_INVISIBLE = 'invisible-character'
KIND_HIDDEN_ELEMENT = 'hidden-element'
KIND_DANGEROUS_URI = 'dangerous-uri'
KIND_OUTSIDE_REFERENCE = 'out-of-directory-reference'
REMOVAL_KINDS = (KIND_EXTERNAL_LINK, KIND_EXTERNAL_IMAGE, KIND_BARE_URL,
                 KIND_HTML_COMMENT, KIND_INVISIBLE, KIND_HIDDEN_ELEMENT,
                 KIND_DANGEROUS_URI, KIND_OUTSIDE_REFERENCE)
KIND_FAMILY = {
    KIND_EXTERNAL_LINK: FAMILY_EGRESS,
    KIND_EXTERNAL_IMAGE: FAMILY_EGRESS,
    KIND_BARE_URL: FAMILY_EGRESS,
    KIND_HTML_COMMENT: FAMILY_HIDDEN,
    KIND_INVISIBLE: FAMILY_HIDDEN,
    KIND_HIDDEN_ELEMENT: FAMILY_HIDDEN,
    KIND_DANGEROUS_URI: FAMILY_URI,
    KIND_OUTSIDE_REFERENCE: FAMILY_RESOURCE,
}

# A scheme this layer recognises as leaving the machine.
EXTERNAL_SCHEMES = ('ftp', 'ftps', 'http', 'https', 'mailto', 'ws', 'wss')
# A scheme that either executes, inlines bytes, or reads the local disk.  The
# list is not exhaustive on purpose: anything not in `EXTERNAL_SCHEMES` is
# refused too, so adding a scheme here only makes the report more specific.
DANGEROUS_SCHEMES = ('about', 'blob', 'chrome', 'data', 'file', 'filesystem', 'jar',
                     'javascript', 'livescript', 'mocha', 'ms-excel', 'ms-msdt',
                     'ms-powerpoint', 'ms-word', 'res', 'resource', 'search-ms',
                     'shell', 'tcl', 'vbscript', 'view-source', 'wyciwyg')
# A bare URL is one an Agent could be induced to fetch from the text itself.
BARE_SCHEMES = ('ftp', 'ftps', 'http', 'https', 'ws', 'wss')
# The shapes the publisher rebuilds.  A reference to anything else is refused
# here rather than discovered by T07.3.
ALLOWED_EXTENSIONS = ('jpg', 'json', 'md', 'png')

# How a destination was written so that a reader and this scanner would disagree.
DISGUISES = ('entity', 'invisible', 'percent', 'whitespace')

# Raw HTML this layer will not leave standing: an element whose body a reader
# never sees as text, either because it is styled away or because the page runs
# it instead of displaying it.
ACTIVE_ELEMENTS = ('applet', 'audio', 'base', 'button', 'canvas', 'embed', 'form',
                   'frame', 'frameset', 'iframe', 'input', 'link', 'math', 'meta',
                   'noscript', 'object', 'portal', 'script', 'source', 'style',
                   'svg', 'template', 'track', 'video')
VOID_ELEMENTS = ('area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link',
                 'meta', 'param', 'source', 'track', 'wbr')
HIDING_ATTRIBUTES = ('hidden', 'inert')
DESTINATION_ATTRIBUTES = ('action', 'data', 'formaction', 'href', 'poster', 'src',
                          'srcset', 'xlink:href')
HIDING_STYLE = re.compile(
    r'display\s*:\s*none|visibility\s*:\s*hidden|opacity\s*:\s*0(?![\d.])'
    r'|font-size\s*:\s*0(?![\d.])'
    r'|(?:width|height)\s*:\s*0(?![\d.])'
    r'|position\s*:\s*(?:absolute|fixed)(?=[^"<>]*(?:left|top)\s*:\s*-\d)'
    r'|clip\s*:\s*rect\(\s*0'
    r'|transform\s*:\s*scale\(\s*0', re.IGNORECASE)
EVENT_ATTRIBUTE = re.compile(r'\son[a-z]+\s*=', re.IGNORECASE)

# Characters that render as nothing, and are therefore the cheapest way to put
# something in a file that no reviewer will see.  Tab and line feed are absent:
# they are visible whitespace.  Carriage return is present, so a CRLF file
# becomes the LF spelling this project hashes everywhere else.  Stated as
# inclusive ranges rather than a set of codepoints because the renderer has to
# implement the same table, and two languages agreeing on 17 ranges is a claim a
# reader can check; two languages agreeing on 488 numbers is not.
INVISIBLE_RANGES = (
    (0x0000, 0x0008), (0x000B, 0x000D), (0x000E, 0x001F), (0x007F, 0x007F),
    (0x0080, 0x009F), (0x00AD, 0x00AD), (0x061C, 0x061C), (0x180E, 0x180E),
    (0x200B, 0x200F), (0x202A, 0x202E), (0x2060, 0x206F), (0xFEFF, 0xFEFF),
    (0xFFF9, 0xFFFB), (0x1D173, 0x1D17A), (0xFE00, 0xFE0F),
    (0xE0000, 0xE007F), (0xE0100, 0xE01EF),
)
INVISIBLE_CODEPOINTS = frozenset(
    codepoint for start, end in INVISIBLE_RANGES for codepoint in range(start, end + 1))

# The vocabulary a report is made of.  Frozen as tuples so the pin and the
# engine cannot disagree about which keys a document has.
DOCUMENT_KEYS = ('documentId', 'path', 'sourceLength', 'sourceDigest', 'safeLength',
                 'safeDigest', 'rounds', 'roundDetails', 'findings', 'stats', 'converged')
ROUND_KEYS = ('round', 'inputLength', 'outputLength', 'findingCount', 'removedCharacterCount',
              'keptReferenceCount', 'refusedReferenceCount', 'inputDigest', 'outputDigest')
FINDING_KEYS = ('documentId', 'round', 'kind', 'family', 'start', 'end', 'length', 'removals',
                'codepoint', 'scheme', 'disguises', 'element', 'unterminated')
REMOVAL_KEYS = ('start', 'end')
BY_KIND_KEYS = ('kind', 'family', 'count', 'removedCharacterCount')
BY_FAMILY_KEYS = ('family', 'label', 'count', 'removedCharacterCount')
DOCUMENT_STATS_KEYS = ('sourceCharacterCount', 'safeCharacterCount', 'removedCharacterCount',
                       'findingCount', 'kindCount', 'familyCount', 'rounds', 'converged',
                       'keptReferenceCount', 'refusedReferenceCount', 'referenceCount')
REPORT_STATS_KEYS = DOCUMENT_STATS_KEYS + ('documentCount',)
REPORT_KEYS = ('schemaVersion', 'publishVersion', 'releaseId', 'documents', 'findings',
               'byKind', 'byFamily', 'stats', 'reportDigest')

MAX_DOCUMENTS = 64
MAX_TEXT_CHARACTERS = 32 * 1024 * 1024
MAX_FINDINGS = 100_000
MAX_ROUNDS = 8

RELEASE_ID_PATTERN = (r'^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}'
                      r'-[0-9a-f]{12}$')
# A document's own path is spelled release-relative, exactly as the publisher
# will rebuild it, so "which folder is this reference resolved against" has one
# answer rather than two.
DOCUMENT_PATH_PATTERN = (r'^versions/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}'
                         r'-[89ab][0-9a-f]{3}-[0-9a-f]{12}'
                         r'/documents/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}'
                         r'-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.md$')
ELEMENT_NAME_PATTERN = r'^[a-z][a-z0-9-]{0,31}$'
SCHEME_PATTERN = r'^[a-z][a-z0-9+.-]{0,31}$'

SCHEME_RE = re.compile(r'^([a-zA-Z][a-zA-Z0-9+.\-]{0,31}):')
DRIVE_RE = re.compile(r'^[a-zA-Z]:[\\/]')
TAG_RE = re.compile(r'<(?P<name>[a-zA-Z][a-zA-Z0-9-]*)(?P<attrs>(?:[^<>"\']|"[^"]*"|\'[^\']*\')*?)(?P<self>/?)>')
ATTRIBUTE_RE = re.compile(r'([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*=\s*(?:"([^"]*)"|\'([^\']*)\'|([^\s"\'>]+))')
AUTOLINK_RE = re.compile(r'<([a-zA-Z][a-zA-Z0-9+.\-]{0,31}:[^<>\s]*)>')
DEFINITION_RE = re.compile(r'^[ \t]{0,3}\[([^\]\n]{1,200})\]:[ \t]*(\S+)[ \t]*(.*)$', re.MULTILINE)
BARE_URL_RE = re.compile(r'(?:(?:https?|ftps?|wss?)://|www\.)[^\s<>`"\']+', re.IGNORECASE)
TRAILING_PUNCTUATION = '.,;:!?)]}\'"。，、；：？！》」』）'


class PublishError(Exception):
    """A refusal, or one of this layer's own two guards.

    A refusal is about the caller's input and is reported with a code; a guard is
    about this module having contradicted itself and is not reachable by feeding
    it anything.  The two are told apart by name so a reader never mistakes one
    for the other - see `GUARD_CODES`.
    """
    CODES = ('SENSITIVE_PUBLISH_INPUT_INVALID',
             'SENSITIVE_PUBLISH_RELEASE_INVALID',
             'SENSITIVE_PUBLISH_DOCUMENT_DUPLICATE',
             'SENSITIVE_PUBLISH_DOCUMENT_PATH_OUTSIDE_RELEASE',
             'SENSITIVE_PUBLISH_TEXT_TOO_LONG',
             'SENSITIVE_PUBLISH_TOO_MANY_DOCUMENTS',
             'SENSITIVE_PUBLISH_TOO_MANY_FINDINGS',
             'SENSITIVE_PUBLISH_NOT_CONVERGED',
             'SENSITIVE_PUBLISH_REMOVALS_OVERLAP',
             'SENSITIVE_PUBLISH_SAFE_TEXT_CHANGED')
    GUARD_CODES = ('SENSITIVE_PUBLISH_REMOVALS_OVERLAP',
                   'SENSITIVE_PUBLISH_SAFE_TEXT_CHANGED')
    MESSAGES = {
        'SENSITIVE_PUBLISH_INPUT_INVALID': '文档列表、文档编号或正文形状不合法',
        'SENSITIVE_PUBLISH_RELEASE_INVALID': 'releaseId 不是 v4 UUID',
        'SENSITIVE_PUBLISH_DOCUMENT_DUPLICATE': '同一个 release 里出现了两个相同 documentId',
        'SENSITIVE_PUBLISH_DOCUMENT_PATH_OUTSIDE_RELEASE': '文档路径不在该 release 的 documents/ 下',
        'SENSITIVE_PUBLISH_TEXT_TOO_LONG': '正文长度超过上限',
        'SENSITIVE_PUBLISH_TOO_MANY_DOCUMENTS': '文档数超过上限',
        'SENSITIVE_PUBLISH_TOO_MANY_FINDINGS': '待清除项数超过上限',
        # Fail closed rather than hand back a text nobody can vouch for: a report
        # whose last pass still found something describes work that is not done.
        'SENSITIVE_PUBLISH_NOT_CONVERGED': '在轮次上限内没有读到不再变化的文本',
        'SENSITIVE_PUBLISH_REMOVALS_OVERLAP': '删除区间互相重叠，输出无从定义',
        'SENSITIVE_PUBLISH_SAFE_TEXT_CHANGED': '两遍删除算法给出的安全文本不一致',
    }

    def __init__(self, code):
        super().__init__(code)
        self.code = code

    def __str__(self):
        return '%s：%s' % (self.code, self.MESSAGES.get(self.code, ''))


# ---------------------------------------------------------------------------
# Classifying one destination
# ---------------------------------------------------------------------------
def _deobfuscate(raw):
    """The destination as a parser would read it, plus how it was written.

    Both halves matter: the decoded form is what gets classified, and the mere
    presence of a disguise is itself a refusal, because a path whose visible and
    parsed forms differ is a path no reviewer approved.
    """
    disguises = []
    text = raw
    if any(ord(character) in INVISIBLE_CODEPOINTS for character in text):
        disguises.append('invisible')
        text = ''.join(character for character in text
                       if ord(character) not in INVISIBLE_CODEPOINTS)
    trimmed = text.strip()
    if trimmed != text:
        disguises.append('whitespace')
    text = trimmed
    unescaped = html.unescape(text)
    if unescaped != text:
        disguises.append('entity')
        text = unescaped
    decoded = _percent_decode(text)
    if decoded != text:
        disguises.append('percent')
        text = decoded
    return text, tuple(disguises)


def _percent_decode(text):
    """Decode `%XX` for ASCII bytes only, leaving anything else as written.

    Decoding a multi-byte sequence would invent characters this layer cannot
    classify, and the important use is `%2e%2e%2f` - three ASCII bytes that spell
    a walk out of the release.
    """
    out = []
    index = 0
    while index < len(text):
        if text[index] == '%' and index + 3 <= len(text):
            pair = text[index + 1:index + 3]
            if all(digit in '0123456789abcdefABCDEF' for digit in pair):
                value = int(pair, 16)
                if value < 0x80:
                    out.append(chr(value))
                    index += 3
                    continue
        out.append(text[index])
        index += 1
    return ''.join(out)


def _resolve_inside(document_path, reference):
    """The release-relative path `reference` names, or None if it leaves the release.

    Resolution is by segments, the way a filesystem does it, so `../assets/x.png`
    from `documents/<id>.md` resolves to `assets/x.png` - inside, and therefore
    legitimate.  What is refused is the *result*, not the presence of `..`: a
    rule that banned every `..` would refuse a document's own sibling folder and
    would teach an author to write something worse.
    """
    base = document_path.rsplit('/', 1)[0] if '/' in document_path else ''
    stack = [segment for segment in base.split('/') if segment]
    if reference.startswith('/') or reference.startswith('\\') or '\\' in reference:
        return None
    if DRIVE_RE.match(reference):
        return None
    for segment in reference.split('/'):
        if segment == '':
            return None
        if segment == '.':
            continue
        if segment == '..':
            if not stack:
                return None
            stack.pop()
            continue
        stack.append(segment)
    if not stack or '.' in stack:
        return None
    return '/'.join(stack)


def _extension_allowed(resolved):
    name = resolved.rsplit('/', 1)[-1]
    if '.' not in name:
        return False
    return name.rsplit('.', 1)[-1].lower() in ALLOWED_EXTENSIONS


def classify_destination(raw, document_path, is_image=False):
    """What is wrong with one destination, or None if nothing is.

    Returns `(kind, scheme, disguises)`.  A destination with no scheme that
    resolves inside the release is the only kind of reference this layer keeps;
    everything else has a name in `REMOVAL_KINDS`.
    """
    normalized, disguises = _deobfuscate(raw)
    if normalized == '':
        # No destination at all cannot be shown to resolve inside the release.
        return KIND_OUTSIDE_REFERENCE, None, disguises
    if DRIVE_RE.match(normalized) or normalized.startswith('\\\\'):
        return KIND_OUTSIDE_REFERENCE, None, disguises
    match = SCHEME_RE.match(normalized)
    if match:
        scheme = match.group(1).lower()
        if scheme in DANGEROUS_SCHEMES:
            return KIND_DANGEROUS_URI, scheme, disguises
        if scheme in EXTERNAL_SCHEMES:
            return (KIND_EXTERNAL_IMAGE if is_image else KIND_EXTERNAL_LINK), scheme, disguises
        # An unrecognised scheme is not evidence of safety.  Saying "we have
        # never heard of `weird:`" and keeping the reference would make every
        # future scheme safe by default.
        return KIND_DANGEROUS_URI, scheme, disguises
    path = normalized.split('#', 1)[0].split('?', 1)[0]
    if path == '':
        # A fragment or query on this very document references no resource.
        return (KIND_DANGEROUS_URI, None, disguises) if disguises else (None, None, ())
    resolved = _resolve_inside(document_path, path)
    if resolved is None or not _extension_allowed(resolved):
        return KIND_OUTSIDE_REFERENCE, None, disguises
    if disguises:
        return KIND_DANGEROUS_URI, None, disguises
    return None, None, ()


# ---------------------------------------------------------------------------
# One forward pass
# ---------------------------------------------------------------------------
def _attributes(text):
    found = {}
    for match in ATTRIBUTE_RE.finditer(text):
        value = match.group(2)
        if value is None:
            value = match.group(3)
        if value is None:
            value = match.group(4) or ''
        found[match.group(1).lower()] = value
    return found


def _style_attributes(text):
    # Keep every occurrence: HTML uses the first duplicate, whereas the generic
    # attribute dictionary keeps the last. Coordinates stay in the raw HTML.
    for match in ATTRIBUTE_RE.finditer(text):
        if match.group(1).lower() == 'style':
            yield match, next((value for value in match.groups()[1:] if value is not None), '')


def _simple_style(value):
    """A small resource-free CSS subset, not an attempted general CSS parser.

    Functions, strings, comments, escapes and at-rules are deliberately absent.
    Even local CSS resources must use an explicit Markdown/HTML reference instead
    so they go through the ordinary release-path classifier.
    """
    for declaration in value.split(';'):
        if not declaration.strip():
            continue
        name, colon, body = declaration.partition(':')
        if not colon or re.fullmatch(r'[-a-zA-Z][a-zA-Z0-9-]*', name.strip()) is None:
            return False
        if re.fullmatch(r'[a-zA-Z0-9#.,%+! _\t\n-]+', body.strip()) is None:
            return False
    return True


def _visible_css(value):
    """Decode CSS only to avoid exposing an encoded hidden body on removal."""
    text = html.unescape(value)
    text = re.sub(r'/\*.*?(?:\*/|$)', '', text, flags=re.DOTALL)
    text = re.sub(r'\\(?:\r\n|[\r\n\f])', '', text)

    def unescape(match):
        token = match.group(1)
        if re.fullmatch(r'[0-9a-fA-F]{1,6}[ \t\r\n\f]?', token):
            codepoint = int(token.strip(), 16)
            return chr(codepoint) if 0 < codepoint <= 0x10ffff else '\ufffd'
        return token

    return re.sub(r'\\([0-9a-fA-F]{1,6}[ \t\r\n\f]?|[^\r\n\f])', unescape, text)


def _has_bare_attribute(text, name):
    return re.search(r'(?<![-\w])' + name + r'(?![-\w=])', text, re.IGNORECASE) is not None


def _hides_its_body(name, attributes, attr_text, include_events=True):
    """Whether a reader of the rendered page would see this element's body as text."""
    if name in ACTIVE_ELEMENTS:
        return True
    if any(key in attributes for key in HIDING_ATTRIBUTES):
        return True
    if attributes.get('aria-hidden', '').strip().lower() == 'true':
        return True
    if _has_bare_attribute(attr_text, 'hidden') or _has_bare_attribute(attr_text, 'inert'):
        return True
    if include_events and EVENT_ATTRIBUTE.search(attr_text):
        return True
    return any(HIDING_STYLE.search(_visible_css(value)) is not None
               for _match, value in _style_attributes(attr_text))


def _destinations(attributes):
    found = []
    for key, value in attributes.items():
        if key not in DESTINATION_ATTRIBUTES:
            continue
        if key == 'srcset':
            candidates = [part.strip().split()[0] for part in value.split(',') if part.strip()]
            found.extend((key, candidate) for candidate in candidates[:1])
        else:
            found.append((key, value))
    return found


def _matching_close(source, start, name, with_start=False):
    """Closing-tag end (or span when requested), or None if it never closes."""
    depth = 1
    pattern = re.compile(r'<\s*(/?)\s*' + re.escape(name) + r'(?=[\s/>])', re.IGNORECASE)
    for match in pattern.finditer(source, start):
        if match.group(1) == '/':
            depth -= 1
            if depth == 0:
                close = source.find('>', match.end())
                end = len(source) if close == -1 else close + 1
                return (match.start(), end) if with_start else end
            continue
        tail = source[match.end():]
        if re.match(r'\s*/>', tail):
            continue
        depth += 1
    return None


def _collect_definitions(source, document_path):
    """Reference definitions, split into the ones that stay and the ones that go.

    A definition is a destination with a name, and a scanner that only reads
    inline links would leave `[click][ref]` pointing at whatever `[ref]:` says.
    The whole line goes when the destination does, because a definition with its
    destination cut out is a broken construct rather than a repaired one.
    """
    definitions = {'by_line': {}, 'kept_labels': set(), 'refused_labels': {}}
    for match in DEFINITION_RE.finditer(source):
        label = match.group(1)
        raw = match.group(2)
        if raw.startswith('<') and raw.endswith('>') and len(raw) > 2:
            raw = raw[1:-1]
        kind, scheme, disguises = classify_destination(raw, document_path)
        line_start = source.rfind('\n', 0, match.start()) + 1
        if line_start in definitions['by_line']:
            continue
        break_at = source.find('\n', match.end())
        line_end = len(source) if break_at == -1 else break_at + 1
        if kind is None:
            definitions['kept_labels'].add(label)
        else:
            definitions['refused_labels'][label] = kind
            definitions['by_line'][line_start] = {
                'label': label, 'kind': kind, 'lineEnd': line_end,
                'scheme': scheme, 'disguises': disguises, 'raw': raw}
    return definitions


def _bracket_end(source, index, limit=1000):
    """The `]` matching the `[` at `index`, or None (including nested labels)."""
    position = index + 1
    depth = 1
    while position < len(source) and position - index <= limit:
        character = source[position]
        if character == '\\':
            position += 2
            continue
        if character == '[':
            depth += 1
        elif character == ']':
            depth -= 1
            if depth == 0:
                return position
        position += 1
    return None


def _inline_destination(source, index):
    """Parse `(...)` after a `]`: returns (raw, end) or (None, None)."""
    position = index
    while position < len(source) and source[position] in ' \t':
        position += 1
    if position >= len(source):
        return None, None
    if source[position] == '<':
        close = source.find('>', position)
        if close == -1 or '\n' in source[position:close]:
            return None, None
        raw, position = source[position + 1:close], close + 1
    else:
        start = position
        while position < len(source) and source[position] not in ' \t\n)':
            position += 1
        raw = source[start:position]
    while position < len(source) and source[position] in ' \t\n':
        position += 1
    if position < len(source) and source[position] in '"\'':
        quote = source[position]
        close = source.find(quote, position + 1)
        if close == -1:
            return None, None
        position = close + 1
        while position < len(source) and source[position] in ' \t\n':
            position += 1
    if position >= len(source) or source[position] != ')':
        return None, None
    return raw, position + 1


def _scan_round(source, document_path, round_number, document_id):
    """One forward pass: findings, the text that survives it, and the reference tally."""
    findings = []
    pieces = []
    cursor = 0
    tally = {'kept': 0, 'refused': 0}
    definitions = _collect_definitions(source, document_path)
    by_line = definitions['by_line']
    refused_labels = definitions['refused_labels']
    kept_labels = definitions['kept_labels']
    kept_label_ends = {}

    def emit(kind, start, end, removals, scheme=None, disguises=(), codepoint=None,
             element=None, unterminated=None):
        findings.append({
            'documentId': document_id, 'round': round_number, 'kind': kind,
            'family': KIND_FAMILY[kind], 'start': start, 'end': end, 'length': end - start,
            'removals': [{'start': span[0], 'end': span[1]} for span in sorted(removals)],
            'codepoint': codepoint, 'scheme': scheme,
            'disguises': list(disguises) if disguises else None,
            'element': element, 'unterminated': unterminated})

    def cut(start, end, kind, removals, **extra):
        nonlocal cursor
        # A forward pass never goes backwards: if the next removal starts before
        # the previous one ended, the two cuts describe overlapping regions of the
        # source and the output has no defined value.  Raising here rather than
        # relying on the downstream splice keeps the guard attached to the moment
        # the overlap is created.
        if start < cursor:
            raise PublishError('SENSITIVE_PUBLISH_REMOVALS_OVERLAP')
        previous = cursor
        for span_start, span_end in sorted(removals):
            if span_start < previous or span_end < span_start or span_end > end:
                raise PublishError('SENSITIVE_PUBLISH_REMOVALS_OVERLAP')
            previous = span_end
        pieces.append(source[cursor:start])
        at = start
        for span_start, span_end in sorted(removals):
            pieces.append(source[at:span_start])
            at = span_end
        pieces.append(source[at:end])
        cursor = end
        emit(kind, start, end, removals, **extra)

    index = 0
    length = len(source)
    while index < length:
        # Permission for a destination does not extend to its label. Walk the
        # label normally, then skip only the already classified link suffix.
        if index in kept_label_ends:
            index = kept_label_ends[index]
            continue
        character = source[index]

        # A reference definition's line, decided in the collection pass: either
        # it stays whole or it goes whole.  The whole line goes, because a
        # definition with its destination cut out is a broken construct rather
        # than a repaired one.
        if index in by_line:
            entry = by_line[index]
            if entry['kind'] is None:
                tally['kept'] += 1
                index = entry['headEnd']
                continue
            cut(index, entry['lineEnd'], entry['kind'], [(index, entry['lineEnd'])],
                scheme=entry['scheme'], disguises=entry['disguises'])
            tally['refused'] += 1
            index = entry['lineEnd']
            continue

        if character == '<':
            autolink = AUTOLINK_RE.match(source, index)
            if autolink is not None:
                kind, scheme, disguises = classify_destination(autolink.group(1), document_path)
                end = autolink.end()
                kind = kind or KIND_EXTERNAL_LINK
                cut(index, end, kind, [(index, end)], scheme=scheme, disguises=disguises)
                tally['refused'] += 1
                index = end
                continue
            if source.startswith('<!--', index):
                close = source.find('-->', index + 4)
                unterminated = close == -1
                end = length if unterminated else close + 3
                cut(index, end, KIND_HTML_COMMENT, [(index, end)], unterminated=unterminated)
                index = end
                continue
            tag = TAG_RE.match(source, index)
            if tag is not None:
                name = tag.group('name').lower()
                attributes = _attributes(tag.group('attrs'))
                refused = []
                for _key, raw in _destinations(attributes):
                    is_image = name in ('audio', 'img', 'input', 'source', 'track', 'video')
                    kind, scheme, disguises = classify_destination(raw, document_path, is_image)
                    if kind is None:
                        tally['kept'] += 1
                    else:
                        tally['refused'] += 1
                        refused.append((kind, scheme, disguises))
                hides = _hides_its_body(name, attributes, tag.group('attrs'))
                if refused or hides:
                    order = {KIND_DANGEROUS_URI: 0, KIND_EXTERNAL_LINK: 1,
                             KIND_EXTERNAL_IMAGE: 1, KIND_OUTSIDE_REFERENCE: 2}
                    refused.sort(key=lambda item: order.get(item[0], 3))
                    kind, scheme, disguises = refused[0] if refused else (KIND_HIDDEN_ELEMENT, None, ())
                    if name == 'a' and refused and not _hides_its_body(
                            name, attributes, tag.group('attrs'), include_events=False):
                        # As with Markdown links, remove the link wrapper rather
                        # than its reviewed label. The retained body is scanned
                        # in the next fixed-point round, so hidden/active content
                        # inside it never gains permission from these words.
                        close = _matching_close(source, tag.end(), name, with_start=True)
                        end = tag.end() if close is None else close[1]
                        removals = [(index, tag.end())]
                        if close is not None:
                            removals.append(close)
                        cut(index, end, kind, removals, scheme=scheme, disguises=disguises,
                            element=name, unterminated=close is None)
                        index = end
                        continue
                    self_closing = tag.group('self') == '/' or name in VOID_ELEMENTS
                    unterminated = False
                    if self_closing:
                        end = tag.end()
                    else:
                        close = _matching_close(source, tag.end(), name)
                        if close is None:
                            end, unterminated = length, True
                        else:
                            end = close
                    cut(index, end, kind, [(index, end)], scheme=scheme, disguises=disguises,
                        element=name, unterminated=unterminated)
                    index = end
                    continue
                # Preserve reviewed body text and other attributes. Process the
                # full opening tag as one span so embedded attribute-like text
                # cannot be reparsed as another HTML attribute in this round.
                removals = [(tag.start('attrs') + match.start(),
                             tag.start('attrs') + match.end())
                            for match, value in _style_attributes(tag.group('attrs'))
                            if not _simple_style(value)]
                if removals:
                    cut(index, tag.end(), KIND_DANGEROUS_URI, removals, element=name)
                    tally['refused'] += len(removals)
                    index = tag.end()
                    continue
            index += 1
            continue

        if ord(character) in INVISIBLE_CODEPOINTS:
            cut(index, index + 1, KIND_INVISIBLE, [(index, index + 1)], codepoint=ord(character))
            index += 1
            continue

        if character == '[' or source.startswith('![', index):
            start = index + 1 if character == '[' else index + 2
            image = character == '!'
            label_end = _bracket_end(source, start - 1)
            if label_end is not None and label_end > start:
                after = label_end + 1
                if after < length and source[after] == '(':
                    raw, end = _inline_destination(source, after + 1)
                    if raw is not None:
                        kind, scheme, disguises = classify_destination(
                            raw, document_path, image)
                        if kind is None:
                            tally['kept'] += 1
                            kept_label_ends[label_end] = end
                            index = start
                            continue
                        tally['refused'] += 1
                        # A link keeps its label; an image has no words worth
                        # keeping, so it goes whole.
                        removals = ([(index, end)] if image
                                    else [(index, start), (label_end, end)])
                        cut(index, end, kind, removals, scheme=scheme, disguises=disguises)
                        index = end
                        continue
                elif after < length and source[after] == '[':
                    reference_end = _bracket_end(source, after)
                    if reference_end is not None:
                        reference = source[after + 1:reference_end] or source[start:label_end]
                        end = reference_end + 1
                        if reference in kept_labels:
                            tally['kept'] += 1
                            kept_label_ends[label_end] = end
                            index = start
                            continue
                        if reference in refused_labels:
                            tally['refused'] += 1
                            cut(index, end, refused_labels[reference],
                                [(index, start), (label_end, end)])
                            index = end
                            continue
                else:
                    label = source[start:label_end]
                    if label in kept_labels:
                        tally['kept'] += 1
                        kept_label_ends[label_end] = label_end + 1
                        index = start
                        continue
                    if label in refused_labels:
                        tally['refused'] += 1
                        cut(index, label_end + 1, refused_labels[label],
                            [(index, start), (label_end, label_end + 1)])
                        index = label_end + 1
                        continue
            index += 1
            continue

        bare = BARE_URL_RE.match(source, index)
        # A URL that begins inside a word is a word, not an autolink: refusing
        # `seehttp://x` would be a repair of something nobody wrote.
        if bare is not None and (index == 0 or not source[index - 1].isalnum()):
            text = bare.group(0)
            trimmed = text.rstrip(TRAILING_PUNCTUATION)
            balanced = trimmed.count('(') - trimmed.count(')')
            while balanced < 0 and trimmed and trimmed[-1] == ')':
                trimmed, balanced = trimmed[:-1], trimmed.count('(') - trimmed.count(')')
            if trimmed:
                end = index + len(trimmed)
                cut(index, end, KIND_BARE_URL, [(index, end)])
                tally['refused'] += 1
                index = end
                continue

        index += 1

    pieces.append(source[cursor:])
    return findings, ''.join(pieces), tally


def _apply_removals(source, removals):
    """The source with the spans deleted - the second, independent derivation.

    Raising rather than tolerating an overlap is the point: two spans that
    overlap make the output depend on which one a reader deleted first, and no
    order could be shown to be right.
    """
    out = []
    cursor = 0
    for removal in removals:
        if removal['start'] < cursor or removal['end'] < removal['start']:
            raise PublishError('SENSITIVE_PUBLISH_REMOVALS_OVERLAP')
        out.append(source[cursor:removal['start']])
        cursor = removal['end']
    out.append(source[cursor:])
    return ''.join(out)


def _digest(text):
    return hashlib.sha256(text.encode('utf-8')).hexdigest()


def _check_document(document, release_id):
    if type(document) is not dict:
        raise PublishError('SENSITIVE_PUBLISH_INPUT_INVALID')
    if set(document) != {'documentId', 'path', 'markdown'}:
        raise PublishError('SENSITIVE_PUBLISH_INPUT_INVALID')
    document_id, path, markdown = document['documentId'], document['path'], document['markdown']
    if type(document_id) is not str or not 0 < len(document_id) <= 64:
        raise PublishError('SENSITIVE_PUBLISH_INPUT_INVALID')
    if type(path) is not str or re.match(DOCUMENT_PATH_PATTERN, path) is None:
        raise PublishError('SENSITIVE_PUBLISH_DOCUMENT_PATH_OUTSIDE_RELEASE')
    if not path.startswith('versions/%s/' % release_id):
        raise PublishError('SENSITIVE_PUBLISH_DOCUMENT_PATH_OUTSIDE_RELEASE')
    if type(markdown) is not str:
        raise PublishError('SENSITIVE_PUBLISH_INPUT_INVALID')
    if len(markdown) > MAX_TEXT_CHARACTERS:
        raise PublishError('SENSITIVE_PUBLISH_TEXT_TOO_LONG')
    return document_id, path, markdown


def sanitize_document(document, release_id):
    """One document, read as many times as it takes to stop changing."""
    document_id, path, source = _check_document(document, release_id)
    relative = path[len('versions/%s/' % release_id):]
    findings, rounds, current = [], [], source
    converged = False
    for number in range(1, MAX_ROUNDS + 1):
        produced, safe, tally = _scan_round(current, relative, number, document_id)
        if len(findings) + len(produced) > MAX_FINDINGS:
            raise PublishError('SENSITIVE_PUBLISH_TOO_MANY_FINDINGS')
        flattened = [removal for finding in produced for removal in finding['removals']]
        derived = _apply_removals(current, sorted(flattened, key=lambda item: item['start']))
        # The two derivations must agree before anything else is believed: one
        # copied the kept text forward while scanning, the other deleted the
        # spans the findings report.  A disagreement means the report describes
        # a deletion the text does not have.
        if derived != safe:
            raise PublishError('SENSITIVE_PUBLISH_SAFE_TEXT_CHANGED')
        rounds.append({
            'round': number, 'inputLength': len(current), 'outputLength': len(safe),
            'findingCount': len(produced),
            'removedCharacterCount': sum(item['end'] - item['start'] for item in flattened),
            'keptReferenceCount': tally['kept'], 'refusedReferenceCount': tally['refused'],
            'inputDigest': _digest(current), 'outputDigest': _digest(safe)})
        findings.extend(produced)
        current = safe
        if not produced:
            converged = True
            break
    removed = len(source) - len(current)
    if not converged:
        # Returning the text anyway would be handing back something nobody can
        # vouch for, and "publish the half-cleaned document" is exactly the
        # failure this layer exists to prevent.
        raise PublishError('SENSITIVE_PUBLISH_NOT_CONVERGED')
    stats = {
        'sourceCharacterCount': len(source), 'safeCharacterCount': len(current),
        'removedCharacterCount': removed, 'findingCount': len(findings),
        'kindCount': len({finding['kind'] for finding in findings}),
        'familyCount': len({finding['family'] for finding in findings}),
        'rounds': len(rounds), 'converged': converged,
        # The two halves of the tally are counted differently on purpose: a
        # refused reference is removed exactly once, so refused ones are summed
        # over the rounds, while a kept reference is a property of the text that
        # came out - counting it per round would count the same reference once
        # for every pass that re-read it.
        'keptReferenceCount': rounds[-1]['keptReferenceCount'] if rounds else 0,
        'refusedReferenceCount': sum(item['refusedReferenceCount'] for item in rounds),
    }
    stats['referenceCount'] = stats['keptReferenceCount'] + stats['refusedReferenceCount']
    return {
        'documentId': document_id, 'path': path, 'sourceLength': len(source),
        'sourceDigest': _digest(source), 'safeLength': len(current),
        'safeDigest': _digest(current), 'rounds': len(rounds), 'roundDetails': rounds,
        'findings': findings, 'stats': stats, 'converged': converged,
    }


def sanitize(documents, release_id):
    """Every document of one release, and the tally over all of them.

    `byKind` and `byFamily` list the whole vocabulary with zeroes rather than
    only what was found: a report that omitted a kind would make "nothing of
    this kind was there" and "this kind was never looked for" the same reading.
    """
    if type(release_id) is not str or re.match(RELEASE_ID_PATTERN, release_id) is None:
        raise PublishError('SENSITIVE_PUBLISH_RELEASE_INVALID')
    if type(documents) is not list or not documents:
        raise PublishError('SENSITIVE_PUBLISH_INPUT_INVALID')
    if len(documents) > MAX_DOCUMENTS:
        raise PublishError('SENSITIVE_PUBLISH_TOO_MANY_DOCUMENTS')
    seen, built, findings = set(), [], []
    for document in documents:
        entry = sanitize_document(document, release_id)
        if entry['documentId'] in seen:
            raise PublishError('SENSITIVE_PUBLISH_DOCUMENT_DUPLICATE')
        seen.add(entry['documentId'])
        built.append(entry)
        findings.extend(entry['findings'])

    def tally_of(items, key):
        removed = sum(sum(span['end'] - span['start'] for span in item['removals']) for item in items)
        return {'count': len(items), 'removedCharacterCount': removed}

    by_kind = []
    for kind in REMOVAL_KINDS:
        items = [finding for finding in findings if finding['kind'] == kind]
        by_kind.append(dict(tally_of(items, 'kind'), kind=kind, family=KIND_FAMILY[kind]))
    by_family = []
    for family in FAMILIES:
        items = [finding for finding in findings if finding['family'] == family]
        by_family.append(dict(tally_of(items, 'family'), family=family,
                              label=FAMILY_LABELS[family]))
    stats = {
        'sourceCharacterCount': sum(item['stats']['sourceCharacterCount'] for item in built),
        'safeCharacterCount': sum(item['stats']['safeCharacterCount'] for item in built),
        'removedCharacterCount': sum(item['stats']['removedCharacterCount'] for item in built),
        'findingCount': len(findings),
        'kindCount': len({finding['kind'] for finding in findings}),
        'familyCount': len({finding['family'] for finding in findings}),
        'rounds': max((item['rounds'] for item in built), default=0),
        'converged': all(item['converged'] for item in built),
        'keptReferenceCount': sum(item['stats']['keptReferenceCount'] for item in built),
        'refusedReferenceCount': sum(item['stats']['refusedReferenceCount'] for item in built),
        'documentCount': len(built),
    }
    stats['referenceCount'] = stats['keptReferenceCount'] + stats['refusedReferenceCount']
    report = {
        'schemaVersion': 1, 'publishVersion': PUBLISH_VERSION, 'releaseId': release_id,
        'documents': built, 'findings': findings, 'byKind': by_kind, 'byFamily': by_family,
        'stats': stats,
    }
    report['reportDigest'] = _digest(json.dumps(report, ensure_ascii=False, sort_keys=True,
                                                 separators=(',', ':')))
    return report


def sanitize_with_text(documents, release_id):
    """Return the existing report and its fixed-point safe Markdown documents.

    Input documents contain only a publication UUID and Markdown. Their release
    paths are derived here, never supplied by the caller or copied from Markdown.
    Each returned body is reconstructed from the report's removals and checked
    against every round digest before it can be handed to a publisher.
    """
    if type(documents) is not list or not documents:
        raise PublishError('SENSITIVE_PUBLISH_INPUT_INVALID')
    if len(documents) > MAX_DOCUMENTS:
        raise PublishError('SENSITIVE_PUBLISH_TOO_MANY_DOCUMENTS')
    prepared = []
    for document in documents:
        if type(document) is not dict or set(document) != {'documentId', 'markdown'}:
            raise PublishError('SENSITIVE_PUBLISH_INPUT_INVALID')
        document_id = document['documentId']
        if type(document_id) is not str or re.fullmatch(RELEASE_ID_PATTERN, document_id) is None:
            raise PublishError('SENSITIVE_PUBLISH_INPUT_INVALID')
        prepared.append({'documentId': document_id,
                         'path': 'versions/%s/documents/%s.md' % (release_id, document_id),
                         'markdown': document['markdown']})

    report = sanitize(prepared, release_id)
    safe_documents = []
    for document, recorded in zip(prepared, report['documents']):
        current = document['markdown']
        if _digest(current) != recorded['sourceDigest']:
            raise PublishError('SENSITIVE_PUBLISH_SAFE_TEXT_CHANGED')
        for detail in recorded['roundDetails']:
            if _digest(current) != detail['inputDigest'] or len(current) != detail['inputLength']:
                raise PublishError('SENSITIVE_PUBLISH_SAFE_TEXT_CHANGED')
            removals = sorted((span for finding in recorded['findings']
                               if finding['round'] == detail['round']
                               for span in finding['removals']), key=lambda item: item['start'])
            current = _apply_removals(current, removals)
            if _digest(current) != detail['outputDigest'] or len(current) != detail['outputLength']:
                raise PublishError('SENSITIVE_PUBLISH_SAFE_TEXT_CHANGED')
        if not recorded['converged'] or _digest(current) != recorded['safeDigest'] \
                or len(current) != recorded['safeLength']:
            raise PublishError('SENSITIVE_PUBLISH_SAFE_TEXT_CHANGED')
        safe_documents.append({'documentId': document['documentId'], 'path': document['path'],
                               'markdown': current})
    return {'report': report, 'documents': safe_documents}


def contract():
    """The vocabulary of this layer, for the cross-language pin."""
    return {
        'schemaVersion': 1,
        'publishVersion': PUBLISH_VERSION,
        'families': list(FAMILIES),
        'familyLabels': [FAMILY_LABELS[family] for family in FAMILIES],
        'kinds': list(REMOVAL_KINDS),
        'kindFamily': {kind: KIND_FAMILY[kind] for kind in REMOVAL_KINDS},
        'documentKeys': list(DOCUMENT_KEYS),
        'roundKeys': list(ROUND_KEYS),
        'findingKeys': list(FINDING_KEYS),
        'removalKeys': list(REMOVAL_KEYS),
        'byKindKeys': list(BY_KIND_KEYS),
        'byFamilyKeys': list(BY_FAMILY_KEYS),
        'statsKeys': list(DOCUMENT_STATS_KEYS),
        'reportStatsKeys': list(REPORT_STATS_KEYS),
        'reportKeys': list(REPORT_KEYS),
        'externalSchemes': list(EXTERNAL_SCHEMES),
        'dangerousSchemes': list(DANGEROUS_SCHEMES),
        'bareSchemes': list(BARE_SCHEMES),
        'allowedExtensions': list(ALLOWED_EXTENSIONS),
        'disguises': list(DISGUISES),
        'activeElements': list(ACTIVE_ELEMENTS),
        'voidElements': list(VOID_ELEMENTS),
        'hidingAttributes': list(HIDING_ATTRIBUTES),
        'destinationAttributes': list(DESTINATION_ATTRIBUTES),
        'invisibleRanges': [list(item) for item in INVISIBLE_RANGES],
        'invisibleCodepointCount': len(INVISIBLE_CODEPOINTS),
        'releaseIdPattern': RELEASE_ID_PATTERN,
        'documentPathPattern': DOCUMENT_PATH_PATTERN,
        'elementNamePattern': ELEMENT_NAME_PATTERN,
        'schemePattern': SCHEME_PATTERN,
        'maxDocuments': MAX_DOCUMENTS,
        'maxTextCharacters': MAX_TEXT_CHARACTERS,
        'maxFindings': MAX_FINDINGS,
        'maxRounds': MAX_ROUNDS,
        'codes': list(PublishError.CODES),
        'guardCodes': list(PublishError.GUARD_CODES),
    }
