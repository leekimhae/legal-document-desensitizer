"""Bank card numbers.

15 to 19 digits, optionally written in groups of four separated by a single
space or hyphen, and Luhn (ISO/IEC 7812-1).

The two variants are treated differently on purpose, because their evidence is
not comparable:

* `grouped` is a deliberate four-digit layout, which is independent evidence
  that the run is a card number.  It still needs Luhn to be *verified*, but a
  grouped run that fails Luhn is reported as `grouped-unverified` rather than
  deleted: banks print card numbers in groups, so an OCR-corrupted card number
  usually survives as a grouped run and dropping it would be a disclosure.
* `plain` is nothing but a digit run: it survives shape only because it is not
  long enough to be an ID number and not short enough to be a telephone
  number.  Luhn is its *entire* evidence, so a plain run that fails Luhn is
  dropped.  This is what removes T05.1's 17-digit false positive, which was an
  account number - a real thing, but not a bank card, and accounts are a
  declared category of their own.

T05.1 gave `plain` a low fixed confidence because it was the largest known
false-positive source.  Now that Luhn is the gate, the remaining plain matches
are genuinely Luhn-valid, so it carries a normal confidence.
"""
import sys
sys.dont_write_bytecode = True

import re

from ._checks import luhn_ok
from ._claim import claim
from ._evidence import evidence

CATEGORY = 'bank_card'
VARIANTS = (('grouped', 900), ('grouped-unverified', 500), ('plain', 760))
_CONFIDENCE = dict(VARIANTS)

MIN_DIGITS, MAX_DIGITS = 15, 19
# Candidate runs first, structure second: deciding "is this one card number" in
# Python is clearer than an unreadable nested regex, and it is directly testable.
_CANDIDATE = re.compile(r'(?<![0-9])(?:[0-9]{4}[ -]?){2,5}[0-9]{0,4}(?![0-9])')
PATTERNS = (('grouped', _CONFIDENCE['grouped'], _CANDIDATE),
            ('grouped-unverified', _CONFIDENCE['grouped-unverified'], _CANDIDATE),
            ('plain', _CONFIDENCE['plain'], _CANDIDATE))


def _structure(raw):
    """Return (digits, grouped) for a candidate run, or None if the layout is not a card."""
    digits, separated, position = [], False, 0
    for char in raw:
        if '0' <= char <= '9':
            digits.append(char)
            position += 1
            continue
        separated = True
        # A separator is only a four-digit group boundary, never a stray dash
        # inside something else such as a case number's page range.
        if position == 0 or position % 4 or len(digits) > MAX_DIGITS:
            return None
    count = len(digits)
    if not MIN_DIGITS <= count <= MAX_DIGITS:
        return None
    # Guards against separators the layout check above cannot see: a repeated
    # separator leaves `position` unchanged and would otherwise pass twice.
    if separated and len(raw) != count + (count - 1) // 4:
        return None
    return ''.join(digits), separated


def find(text):
    hits = []
    for match in _CANDIDATE.finditer(text):
        structure = _structure(match.group(0))
        if structure is None:
            continue
        digits, grouped = structure
        if luhn_ok(digits):
            variant, checksum = ('grouped' if grouped else 'plain'), 'valid'
        elif grouped:
            variant, checksum = 'grouped-unverified', 'failed'
        else:
            continue
        hits.append((match.start(), match.end(), variant, evidence(checksum=checksum)))
    return claim(hits)
