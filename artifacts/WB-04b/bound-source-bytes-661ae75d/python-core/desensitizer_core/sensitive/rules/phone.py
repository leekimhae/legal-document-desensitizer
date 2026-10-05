"""Telephone numbers: mainland mobile, landline with area code, and extensions.

The country code is part of the span when it is written, because a redaction
that leaves `+86` behind still discloses the region.

The landline form is anchored on `0` plus a two- or three-digit area code, and
T05.2 adds the number-plan rule T05.1 left open:

* the area code must have the structure the plan gives it - `010`, `02x`, or
  `0` plus a second digit in 3-9 followed by two more digits - so `0188-...`
  and `0001-...` are not area codes;
* the `010`/`02x` cities use eight-digit local numbers, so a seven-digit
  `010-1234567` is not a Beijing number.

A candidate that fails the plan is dropped: unlike a check character, an
impossible area code is not a damaged real number, it is not a number of this
kind at all.  A positive context label does not rescue it either, which is
asserted rather than assumed.

The area code is matched non-greedily on purpose.  A greedy `0[0-9]{2,3}`
reads the unseparated `01012345678` as area `0101` and then fails the plan
check, which would drop a real number written without separators; letting the
regex try the shorter area code first, with the trailing `(?![0-9])` guard to
force back-tracking, finds the correct split.
"""
import sys
sys.dont_write_bytecode = True

import re

from ._checks import area_code_ok, local_number_ok
from ._claim import claim
from ._evidence import evidence

CATEGORY = 'phone'
VARIANTS = (('mobile-cn', 660), ('mobile', 620), ('landline-extension', 620), ('landline', 560))
_CONFIDENCE = dict(VARIANTS)

_MOBILE_CN = re.compile(r'(?<![0-9])\+?86[-\s]?1[3-9][0-9]{9}(?![0-9])')
_MOBILE = re.compile(r'(?<![0-9])1[3-9][0-9]{9}(?![0-9])')
# Chinese legal documents introduce an extension with `转`, so that form belongs
# to the span too: leaving it behind would still disclose the extension.
_EXTENSION = r'(?:[-\s]*转[-\s]*|[-\s])[0-9]{1,6}'
_AREA_LOCAL = r'(0[0-9]{2,3}?)[-\s]?([0-9]{7,8})'
_LANDLINE_EXTENSION = re.compile(r'(?<![0-9])' + _AREA_LOCAL + _EXTENSION + r'(?![0-9])')
_LANDLINE = re.compile(r'(?<![0-9])' + _AREA_LOCAL + r'(?![0-9])')
PATTERNS = (('mobile-cn', _CONFIDENCE['mobile-cn'], _MOBILE_CN),
            ('mobile', _CONFIDENCE['mobile'], _MOBILE),
            ('landline-extension', _CONFIDENCE['landline-extension'], _LANDLINE_EXTENSION),
            ('landline', _CONFIDENCE['landline'], _LANDLINE))
LANDLINE_PATTERNS = (('landline-extension', _LANDLINE_EXTENSION), ('landline', _LANDLINE))


def find(text):
    hits = []
    for variant, pattern in (('mobile-cn', _MOBILE_CN), ('mobile', _MOBILE)):
        hits.extend((match.start(), match.end(), variant, evidence(plan='valid'))
                    for match in pattern.finditer(text))
    for variant, pattern in LANDLINE_PATTERNS:
        for match in pattern.finditer(text):
            area, local = match.group(1), match.group(2)
            if not area_code_ok(area) or not local_number_ok(area, local):
                continue
            hits.append((match.start(), match.end(), variant, evidence(plan='valid')))
    return claim(hits)
