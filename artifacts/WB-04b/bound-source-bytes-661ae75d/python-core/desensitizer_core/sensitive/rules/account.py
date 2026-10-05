"""Bank and payment account numbers.

This category exists because `bank_card` cannot cover everything that is called
an account, and the gap it leaves is exactly the interesting part:

* `bank_card` keeps a run of 15-19 digits only when Luhn holds, because for a
  bare digit run Luhn is the *entire* evidence (T05.2).  A corporate account
  number has no Luhn check and is usually longer, so it fails that rule - and
  T05.2's own corpus registers the result: `12345678901234567` was dropped, and
  being dropped in a desensitization tool means staying in the clear.
* `account` therefore recognises the run by the only evidence available: the
  text *calls* it an account (`账号`, `银行账户`, `收款账号`, ...).  As with
  names, the label is a **definitional condition** rather than weak evidence, so
  the module drops the candidate before the scanner sees it and there is no
  candidate to veto.  A bare run of digits that nothing introduces is not
  reported here - it is either a card number, an identity number or nothing.

The two rules are complementary rather than competing, and the catalogue's
priority order decides the one overlap: when a documented account label sits in
front of a Luhn-valid grouped card number, both rules claim the same span and
`bank_card` wins because its evidence is stronger.  The account is then counted
as superseded rather than dropped silently.

Known limitation: "account" is not a closed form, so a number that is not an
account but is introduced by an account label is reported.  The label is the
only thing that could distinguish it, and the rule records in the evidence that
the label is what it relied on.
"""
import sys
sys.dont_write_bytecode = True

import re

from .. import context
from ._claim import claim
from ._evidence import evidence

CATEGORY = 'account'
VARIANTS = (('account-number', 700),)
_CONFIDENCE = dict(VARIANTS)

MIN_DIGITS, MAX_DIGITS = 8, 32
LABEL_SKIP_MAX = 3
# Digits with single separators, which is how long account numbers are printed.
# The separator must sit between digits, so `1234- 5678` is rejected in Python
# rather than by an unreadable nested pattern.
_RUN = re.compile(r'[0-9]+(?:[ -][0-9]+)*')
PATTERNS = ()


def _grouped_ok(raw):
    """True when every separator sits between two digit groups."""
    parts = raw.replace('-', ' ').split(' ')
    return all(part.isdigit() for part in parts)


def _span(text, start):
    """``(start, end)`` of the account number after a label, or None."""
    index = start
    skipped = 0
    while index < len(text) and text[index] in context.SEPARATORS:
        index += 1
        skipped += 1
        if skipped > LABEL_SKIP_MAX:
            return None
    match = _RUN.match(text, index)
    if match is None:
        return None
    raw = match.group(0)
    digits = ''.join(char for char in raw if char.isdigit())
    if not MIN_DIGITS <= len(digits) <= MAX_DIGITS or not _grouped_ok(raw):
        return None
    return match.start(), match.end()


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
                hits.append((span[0], span[1], 'account-number',
                             evidence(structure='valid')))
    return claim(hits)
