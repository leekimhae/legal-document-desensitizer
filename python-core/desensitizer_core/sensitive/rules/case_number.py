"""Court case numbers (案号).

The form is fixed by the Supreme People's Court: a bracketed filing year, the
court code, the case-type code, the serial number and a trailing `号` -

    （2023）粤0305民初12345号      (2019)京01民终1234号
    （2020）最高法民申123号        （2021）粤0305执异12号

Structure and the case-type code list are the definitional fields, and both are
checked rather than assumed:

* the year must be four digits inside a fixed window, so the rule stays
  clock-free and its evidence stays reproducible;
* the **case-type code** must be in the table taken from the Supreme Court's
  numbering rules.  The table is closed, so an unknown code means the run is not
  a case number and the candidate is dropped.  A local code the table does not
  carry is therefore a miss, not a doubtful find, and that is written into the
  acceptance notes instead of being smoothed over.

Two things are deliberately *not* checked, and both are known limitations rather
than oversights:

* the **court code** is only shape-checked (one to four ideographs plus up to
  four digits).  The nationwide table of court codes is not part of this task,
  so a case number with a valid-looking but wrong court code is reported.  That
  is an honesty requirement: claiming to have verified it would be a false
  assertion in the evidence record.
* the serial number is only length-bounded, because it carries no check digit.

Both are recorded as `structure: valid` for what was checked and left
`not-applicable` for what was not; the evidence record never claims more than
the rule did.
"""
import sys
sys.dont_write_bytecode = True

import re

from ._claim import claim
from ._evidence import evidence
from ._lexicon import (CASE_COURT_CODE_CHARS, CASE_NUMBER_MAX_DIGITS, CASE_TYPE_CODES,
                       CASE_YEAR_RANGE)

CATEGORY = 'case_number'
VARIANTS = (('case-number', 900),)
_CONFIDENCE = dict(VARIANTS)

_TYPE = '|'.join(sorted(CASE_TYPE_CODES, key=len, reverse=True))
# Longest-first type codes keep `民辖终` from being read as `民` plus a stray
# `辖终`.  The court code is bounded so it cannot swallow the type code, and the
# boundaries keep the run from being carved out of a longer identifier.
_PATTERN = re.compile(
    r'(?<![0-9A-Za-z])[（(]\s*(?P<year>[0-9]{4})\s*[）)]\s*'
    r'(?P<court>[\u4e00-\u9fa5]{1,%d}[0-9]{0,%d})'
    r'(?P<kind>%s)(?P<serial>[0-9]{1,%d})号(?![0-9A-Za-z])'
    % (CASE_COURT_CODE_CHARS, CASE_COURT_CODE_CHARS, _TYPE, CASE_NUMBER_MAX_DIGITS))
PATTERNS = (('case-number', _CONFIDENCE['case-number'], _PATTERN),)


def _plausible_year(value):
    return CASE_YEAR_RANGE[0] <= int(value) <= CASE_YEAR_RANGE[1]


def find(text):
    hits = []
    for match in _PATTERN.finditer(text):
        if not _plausible_year(match.group('year')):
            continue
        hits.append((match.start(), match.end(), 'case-number',
                     evidence(lexicon='valid', structure='valid')))
    return claim(hits)
