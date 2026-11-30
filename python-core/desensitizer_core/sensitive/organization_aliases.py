"""Case-local *suggestions* from explicit full-name/abbreviation declarations.

No cache, global lexicon or lawyer-confirmation state. The existing review trail
remains the sole authority for confirm/keep/edit/revoke and publication readiness.
A declaration never creates an effective review decision.
"""
import re
from .rules import organization

_DECLARATION = re.compile(r'[（(][ \t]*(?:以下简称|简称)[为:： \t]*[“\"「]?'
                          r'(?P<alias>[\u3400-\u9fffA-Za-z0-9]{2,16})[”\"」]?[ \t]*[）)]')
_GENERIC = frozenset(('公司', '本公司', '企业', '本企业', '单位', '本单位', '甲方', '乙方',
                      '丙方', '原告', '被告', '集团', '本集团', '双方', '下称'))
_PREFIXES = ('由', '与', '向', '及', '对', '为', '联系', '通知', '起诉', '委托')
_PREDICATES = ('向', '与', '在', '于', '已', '应', '未', '是', '的', '将', '被', '称',
               '表示', '认为', '主张', '签署', '支付', '提交', '采购', '供货', '履行')


def declared_aliases(texts):
    """Unique declarations in this input case; contradictory declarations abstain."""
    targets, full_names = {}, set()
    for text in texts:
        for start, end, _variant, _evidence in organization.find(text):
            full = text[start:end]
            full_names.add(full)
            declaration = _DECLARATION.match(text, end)
            if declaration:
                alias = declaration.group('alias')
                if alias not in _GENERIC and alias != full:
                    targets.setdefault(alias, set()).add(full)
    return {alias: next(iter(names)) for alias, names in targets.items()
            if len(names) == 1 and alias not in full_names}


def _word(char):
    return char.isalnum() or char == '_'


def find_aliases(text, aliases):
    if not aliases:
        return
    pattern = re.compile('|'.join(re.escape(alias) for alias in sorted(aliases, key=lambda a: (-len(a), a))))
    for match in pattern.finditer(text):
        start, end = match.span()
        # Don't mine a short trade name out of a different/longer organisation.
        if start and _word(text[start - 1]) and not text.endswith(_PREFIXES, 0, start):
            continue
        if end < len(text) and _word(text[end]) and not text.startswith(_PREDICATES, end):
            continue
        yield start, end
