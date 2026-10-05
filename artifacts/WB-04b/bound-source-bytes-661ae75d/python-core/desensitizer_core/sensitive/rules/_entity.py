"""The left walk shared by the name-shaped entity rules (organisations, courts).

An entity name is recognised from its *suffix* - a legal form, a court suffix -
and then extended to the left until something says the name has ended.  That
"something" is one set of characters, and getting it right is most of the
precision of the two rules:

* prose markers (`系`, `的`, `由`, `与`, `向`, ...) end the name, so a name
  embedded in a sentence is taken at its own length instead of swallowing the
  clause.  This is the defect that T05.3's acceptance found in its own first cut,
  where `由广东省深圳市南山区人民法院审理` was reported whole;
* **a prose marker that is also the first character of a word is not a marker.**
  `系` ends a clause, but it also begins `系统`, so a character-set boundary
  alone cut `计算机系统有限公司` down to a one-character trade name, which the
  rule then rejects - the name was *lost*, not shortened.  The walk therefore
  consults `_lexicon.BOUNDARY_WORD_EXCEPTIONS`: when the marker plus the
  following character spell a listed word, the marker is word-interior and the
  walk continues.  A lexeme list is used rather than a "skip fragments that are
  too short" heuristic because the heuristic cannot tell `系统` from a genuinely
  clausal `系`, and buys the first at the price of inventing names such as
  `张三系公司`;
* non-ideographs end it too - with one exception, **balanced brackets**.
  `广东金桥百信（长沙）律师事务所` is one name, and a walk that stopped at `）`
  would report a fragment (`律师事务所`) with an empty trade name, which the rule
  then rejects - a miss, not a trim.  The walk therefore counts brackets instead
  of stopping at them, and refuses a name whose brackets do not balance: an
  unbalanced walk means the context is not a name but a parenthetical remark.

The walk is bounded, because an unbounded one turns any long run of ideographs
into a name.
"""
import sys
sys.dont_write_bytecode = True

OPEN_BRACKETS = '（('
CLOSE_BRACKETS = '）)'


def is_word_char(char):
    """An ideograph, which is what a Chinese name is made of."""
    return '\u4e00' <= char <= '\u9fa5'


def walk_left(text, end, boundary_chars, limit, boundary_words=frozenset()):
    """``(start, ok)`` for a name ending at `end`.

    ``ok`` is false when the walk gave up on an unbalanced bracket, which means
    the run is not a name and the caller must drop the candidate rather than
    report the fragment.

    A character in `boundary_chars` ends the name, unless that character plus
    the following one appear in `boundary_words` - in which case the character
    is part of a word that merely begins with a prose marker.
    """
    index, depth = end, 0
    while index > 0 and end - index < limit:
        char = text[index - 1]
        if char in CLOSE_BRACKETS:
            depth += 1
            index -= 1
            continue
        if char in OPEN_BRACKETS:
            if depth == 0:
                break
            depth -= 1
            index -= 1
            continue
        if not is_word_char(char):
            break
        if char in boundary_chars and text[index - 1:index + 1] not in boundary_words:
            break
        index -= 1
    return index, depth == 0
