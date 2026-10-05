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
VARIANTS = (('org-legal-form', 820),)
_CONFIDENCE = dict(VARIANTS)

# Longest-first: `有限公司` must win over the `公司` inside it, otherwise the
# span would stop one character short and leave `有限` in the clear.
_SUFFIX = re.compile('|'.join(sorted(ORG_SUFFIXES, key=len, reverse=True)))
PATTERNS = (('org-legal-form', _CONFIDENCE['org-legal-form'], _SUFFIX))


def _span(text, suffix_start, suffix_end):
    """Left edge of the name ending at `suffix_end`, or None if there is none."""
    index, balanced = walk_left(text, suffix_start, CLAUSE_BOUNDARY_CHARS, ORG_NAME_MAX,
                                BOUNDARY_WORD_EXCEPTIONS)
    if not balanced:
        return None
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
    return index, suffix_end


def find(text):
    hits = []
    for match in _SUFFIX.finditer(text):
        span = _span(text, match.start(), match.end())
        if span is not None:
            hits.append((span[0], span[1], 'org-legal-form',
                         evidence(lexicon='valid', structure='valid')))
    return claim(hits)
