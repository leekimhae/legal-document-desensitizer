"""Natural-person names.

The hardest of the twelve categories, and the one where the T05.2 asymmetry had
to be extended rather than reused.

A name has no check character and no closed form: nothing in the string `张三`
says it is a person, and the set of Chinese names is not enumerable.  Two things
are therefore substituted for the shape evidence the other categories have:

* **the label is definitional, not weak evidence.**  A run of two to four
  characters beginning with a surname is only a name when the text introduces it
  as one (`被告人张三`, `原告：李四`, `采购方王同名`), or immediately
  follows it with an exact bracketed `采购方代表` / `供货方代表` role. Without a label a
  surname-initial run is prose - `行为`, `单位`, `南方`, `千万` all begin with a
  surname character - and reporting those would bury the real findings.  So the
  module consults the label itself and drops the candidate before the scanner
  ever sees it.  This inverts the scanner's rule on purpose, and the consequence
  is recorded in the acceptance notes: for the two label-gated categories
  (`name`, `account`) there is no such thing as a *vetoed* candidate, because
  there is no candidate to veto.  The scanner's `vetoed` counter therefore never
  moves for them, which is the honest reading rather than a gap.
* **the surname list is a definitional field.**  Being outside it means "this
  run is not a name as far as this rule is concerned" - the same standing an
  impossible administrative division code has for a resident ID - so the
  candidate is dropped instead of being reported at a low confidence.  The list
  is broad (百家姓 plus common modern and minority surnames) and its
  incompleteness is a known miss, not a silent one: it is written into the
  acceptance notes for T05.6 to attack with red-team text.

The candidate's right-hand end is decided by `NAME_NON_NAME_CHARS`, which is
also where the second trade-off lives.  Characters that are both common function
words and plausible name characters are deliberately absent from that set, so a
name is never cut short in the middle - the failure direction is one extra
redacted character, which a lawyer can undo, never a character left in the
clear.
"""
import sys
sys.dont_write_bytecode = True

from .. import context
from ._claim import claim
from ._evidence import evidence
from ._lexicon import COMPOUND_SURNAMES, NAME_GIVEN_MAX, NAME_MIN_CHARS, NAME_NON_NAME_CHARS, SURNAMES

CATEGORY = 'name'
VARIANTS = (('name-role', 880),)
_CONFIDENCE = dict(VARIANTS)
# Declared for the scanner's uniform contract; the candidate search is driven by
# the labels instead, because a pattern alone cannot find a name.
PATTERNS = ()
LABEL_SKIP_MAX = 3


def _is_name_char(char):
    return '\u4e00' <= char <= '\u9fa5'


def _span(text, start):
    """``(start, end)`` of the name following a label, or None if there is none."""
    index = start
    skipped = 0
    while index < len(text) and text[index] in context.SEPARATORS:
        index += 1
        skipped += 1
        if skipped > LABEL_SKIP_MAX:
            return None
    surname = 0
    for length in (2, 1):
        table = COMPOUND_SURNAMES if length == 2 else SURNAMES
        if text[index:index + length] in table:
            surname = length
            break
    if not surname:
        return None
    cursor = index + surname
    if cursor >= len(text) or not _is_name_char(text[cursor]):
        return None
    # A character that cannot carry a name directly after the surname means the
    # run is not a name at all.  `某` lands here, so an already-anonymised
    # `张某某` is left alone instead of being redacted a second time.
    if text[cursor] in NAME_NON_NAME_CHARS:
        return None
    taken = 0
    while taken < NAME_GIVEN_MAX and cursor + taken < len(text):
        # The comparison phrase follows the name. Do not consume its first
        # character as a third name character; names such as 任不群 stay valid.
        if text.startswith(('不是同一人', '不是同一个人'), cursor + taken):
            break
        char = text[cursor + taken]
        if not _is_name_char(char) or char in NAME_NON_NAME_CHARS:
            break
        taken += 1
    end = cursor + taken
    return (index, end) if end - index >= NAME_MIN_CHARS else None


def _postfix_spans(text):
    """Keep the deployed exact role suffix without mining partial Han runs."""
    for opening, closing in (('（', '）'), ('(', ')')):
        for role in ('采购方代表', '供货方代表'):
            label = opening + role + closing
            cursor = 0
            while True:
                end = text.find(label, cursor)
                if end < 0:
                    break
                cursor = end + len(label)
                start = end
                while start > 0 and _is_name_char(text[start - 1]):
                    start -= 1
                if start > 0 and text[start - 1] not in context.SEPARATORS:
                    continue
                if start < end and _span(text, start) == (start, end):
                    yield start, end


def find(text):
    hits = []
    for label in context.PII_LABELS[CATEGORY]:
        index = 0
        while True:
            found = text.find(label, index)
            if found < 0:
                break
            index = found + len(label)
            span = _span(text, index)
            if span is not None:
                hits.append((span[0], span[1], 'name-role',
                             evidence(lexicon='valid', structure='valid')))
    for start, end in _postfix_spans(text):
        hits.append((start, end, 'name-role',
                     evidence(lexicon='valid', structure='valid')))
    return claim(hits)
