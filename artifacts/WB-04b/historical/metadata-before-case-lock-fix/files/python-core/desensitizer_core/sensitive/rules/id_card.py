"""Resident identity card numbers.

Definitional fields and integrity field are treated differently, and the
difference is the point of T05.2:

* the administrative division code (positions 1-2) and the birth date
  (positions 7-14) are part of what the number *is*.  A run whose positions
  7-14 are `78901234` is not a resident ID whatever else it looks like, so the
  candidate is dropped.  This is what removes T05.1's 18-digit internal-number
  false positive.
* the ISO 7064 MOD 11-2 check character is an integrity field: it detects a
  mistyped digit but is not identity.  A candidate that passes the first two
  fields and fails only the check character is reported as `id18-unverified`
  at a low confidence instead of being deleted, because in a desensitization
  tool "one digit was mistyped" must not become "not reported".

The retired 15-character form has no check character and no century, so its
date is read as 19YY; it is reported at a middling confidence because the date
is real evidence but the form is rare enough that a match is worth confirming.
"""
import sys
sys.dont_write_bytecode = True

import re

from ._checks import birth_date_ok, id_card_birth_date, id_card_checksum_ok, id_card_province, province_ok
from ._claim import claim
from ._evidence import evidence

CATEGORY = 'id_card'
VARIANTS = (('id18', 970), ('id18-unverified', 380), ('id15', 700))
_CONFIDENCE = dict(VARIANTS)

# A boundary guard on both sides keeps an 18-digit ID inside a longer digit run
# (a 19-digit account number, for example) from being reported as a valid ID.
_18 = re.compile(r'(?<![0-9A-Za-z])[0-9]{17}[0-9Xx](?![0-9A-Za-z])')
_15 = re.compile(r'(?<![0-9A-Za-z])[0-9]{15}(?![0-9A-Za-z])')
PATTERNS = (('id18', _CONFIDENCE['id18'], _18), ('id18-unverified', _CONFIDENCE['id18-unverified'], _18),
            ('id15', _CONFIDENCE['id15'], _15))


def _classified(value):
    """(variant, evidence) for a boundary-checked candidate, or None to drop it."""
    province, date = id_card_province(value), id_card_birth_date(value)
    if not province_ok(province) or not birth_date_ok(date):
        return None
    if len(value) == 18:
        if id_card_checksum_ok(value):
            return 'id18', evidence(checksum='valid', date='valid')
        return 'id18-unverified', evidence(checksum='failed', date='valid')
    return 'id15', evidence(date='valid')


def find(text):
    hits = []
    for pattern in (_18, _15):
        for match in pattern.finditer(text):
            classified = _classified(match.group(0))
            if classified is not None:
                hits.append((match.start(), match.end(), classified[0], classified[1]))
    return claim(hits)
