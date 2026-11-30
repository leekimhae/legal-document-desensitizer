"""Organisation names: companies, firms, partnerships, social organisations.

The definitional field is the **legal-form suffix**.  A run of characters that
does not end in one is not an organisation name: `深圳市人民政府` has no trade
name and no legal form, it is a state organ described by its administrative
division plus a common noun, and `最高人民法院` is a court rather than an
organisation.  Both are deliberately outside this category, and the corpus keeps
them as decoys so the boundary is asserted rather than assumed.

Everything else follows from that:

* the trade name to the left of the suffix must be at least two characters, or
  `XX厂` would match on a two-character word;
* the trade name may not be made of `某`: `某某科技有限公司` is an organisation
  whose name the writer has *already* masked, so redacting it again protects
  nothing and edits the text;
* the left walk stops at `CLAUSE_BOUNDARY_CHARS`, so a name embedded in a
  sentence is taken at its own length instead of swallowing the clause.  A
  marker that merely *begins* a word is excepted (`BOUNDARY_WORD_EXCEPTIONS`),
  which is what keeps `计算机系统有限公司` from being cut to a one-character
  trade name and then dropped: `系` ends `王五系`, but it opens `系统`.

Suffixes are tried longest-first and the longest name wins.  `中国工商银行深圳分行`
must be one finding, not `中国工商银行` plus a leftover, which is why the span is
chosen by the longest legal-form ending rather than by the leftmost one.
"""
import sys
sys.dont_write_bytecode = True

import re

from ._claim import claim
from ._entity import walk_left, is_word_char
from ._evidence import evidence
from ._lexicon import (BOUNDARY_WORD_EXCEPTIONS, CLAUSE_BOUNDARY_CHARS, ORG_NAME_MAX,
                       ORG_SUFFIXES, ORG_TRADE_NAME_MIN)

CATEGORY = 'organization'
VARIANTS = (('org-legal-form', 820), ('org-declared-alias', 700))
_CONFIDENCE = dict(VARIANTS)

# Longest-first: `有限公司` must win over the `公司` inside it, otherwise the
# span would stop one character short and leave `有限` in the clear.
_SUFFIX = re.compile('|'.join(sorted(ORG_SUFFIXES, key=len, reverse=True)))
PATTERNS = (('org-legal-form', _CONFIDENCE['org-legal-form'], _SUFFIX))

# A clause can introduce a real institution ("帮助成立星河公司") or just
# mention its legal form ("帮助成立公司"). In either case the wording through
# the last verb is outside the name. Prefer whole words: 为 occurs in 华为,
# and 经营 is a legitimate part of an industry description.
_CLAUSE_END = re.compile(
    '帮助|成立|设立|新设|创办|开办|创立|要求|强化|加强|保护|支持|属于|通过|期间|出差|'
    '涉及|委托|任职|就职|受聘|入职|加入|离开|担任|代表了|转让给?|受让自|授意|指示|结合|'
    '(?:合作|发展|管理|经营|交流)(?:和|或)|'
    '联系|通知|起诉|指控|针对|依托|协助|来自|隶属|名为|作为|遭|赴')
_GENERIC_TRADE = re.compile(
    '(?:全国|当地|本地|境内|境外|跨境|跨国|旗下|下属|所属|关联|相关|'
    '其他|其它|一家|多家|部分|各类|民营|国有|外资|中外|控股|独资|上市|'
    '大型|中型|小型|中小微|中小|小微|科技|高新技术|生产|制造|经营|'
    '项目|建筑|工程|施工|劳务|咨询|物流|贸易|投资|管理|业务|刑事|服务)+')
_GENERIC_FORMS = {'企业', '公司', '集团', '中心', '律所', '事务所', '银行'}
_FOCUS_PHRASE = re.compile(r'以[\u4e00-\u9fa5]+为$')


def _span(text, suffix_start, suffix_end):
    """Left edge of the name ending at `suffix_end`, or None if there is none."""
    form = text[suffix_start:suffix_end]
    window = max(0, suffix_start - ORG_NAME_MAX)
    if form == '中心' and _FOCUS_PHRASE.search(text, window, suffix_start):
        return None
    index, balanced = walk_left(text, suffix_start, CLAUSE_BOUNDARY_CHARS, ORG_NAME_MAX,
                                BOUNDARY_WORD_EXCEPTIONS)
    if not balanced:
        return None
    # Check one character before the walk as well: a pre-existing single-char
    # boundary can be the first character of a two-character verb.
    for marker in _CLAUSE_END.finditer(text, max(0, index - 1), suffix_start):
        index = max(index, marker.end())
    if index < suffix_start and text[index] in '为对在从':
        index += 1
    if text.startswith(('一家', '这家', '那家'), index):
        index += 2
    if suffix_start - index == ORG_NAME_MAX and index > 0 and is_word_char(text[index - 1]):
        return None  # a length limit alone is not a name boundary
    # `某某科技有限公司` is an organisation whose name the writer has *already*
    # masked.  Requiring the trade name not to consist of `某` is not enough on
    # its own: the walk may stop inside the masked part, and the fragment that
    # remains (`科技有限公司`) is a piece of an anonymised name, not a name.
    # So a candidate that continues into a `某` is refused as well.
    if index > 0 and text[index - 1] == '某':
        return None
    trade = ''.join(char for char in text[index:suffix_start] if is_word_char(char))
    # `某` anywhere in a trade name is a mask, never a character of a real name,
    # so a trade name that contains one has already been anonymised.
    if len(trade) < ORG_TRADE_NAME_MIN or '某' in trade:
        return None
    if form in _GENERIC_FORMS and _GENERIC_TRADE.fullmatch(trade):
        return None
    return index, suffix_end


def find(text):
    hits = []
    for match in _SUFFIX.finditer(text):
        span = _span(text, match.start(), match.end())
        if span is not None:
            hits.append((span[0], span[1], 'org-legal-form',
                         evidence(lexicon='valid', structure='valid')))
    return claim(hits)
