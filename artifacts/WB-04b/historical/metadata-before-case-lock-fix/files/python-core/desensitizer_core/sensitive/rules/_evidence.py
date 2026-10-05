"""The evidence record every candidate carries, and what `verified` means.

A finding is not just "the shape matched".  Each candidate records what the
rule actually checked, so the lawyer can see *why* a number is on the list and
the offline contract can assert the relationship between the two.

Three checked properties were enough for closed-form numbers, each tri-state:

``checksum``
    the integrity character (ISO 7064 MOD 11-2, Luhn, GB 32100 MOD 31-2), or
    `not-applicable` for categories that carry none.
``date``
    the birth date embedded in a resident ID, or `not-applicable`.
``plan``
    the telephone numbering plan (area-code structure and local-part length),
    or `not-applicable`.

T05.3 adds two more, for the open-set legal entities, where the shape alone
decides nothing and the evidence *is* the word list plus the layering:

``lexicon``
    the run matches a listed form - a surname, an organisation's legal-form
    suffix, a court's level word, an official case-type code, an address unit
    word.  `failed` here means "the list was consulted and the run is not in it",
    which is conclusive only for a closed list; the categories whose list is
    open (`name`, `account`) are gated by their label instead, so they never
    report `failed` and never appear at a doubtful confidence.
``structure``
    the run has the layers the category requires.  A run that lacks them is not
    an entity of that kind at all, so the module drops it rather than reporting
    it - the same asymmetry a failed administrative division code has.

`failed` therefore still means "this rule looked and the candidate did not
satisfy it", and today it is only ever emitted for an *integrity* property (a
check character).  A failed **definitional** property (an administrative
division code that is not one, a surname outside the list, an organisation
without a legal-form suffix) makes the candidate not an entity of this kind, so
the module drops it rather than reporting it.  That asymmetry is argued in
`_checks.py` and `_lexicon.py`.

`verified` is therefore exactly "no checked property failed", and it is derived
rather than stored: a variant name ending in `-unverified` must have
`verified` false and a name without it must have `verified` true, which the
offline contract enforces in both directions.

`context` is appended by the scanner, not by a rule module: the verdict needs
the document text and the candidate's position, and both belong to the scanner.

T05.6 adds `fold`, also scanner-side: it records which shape fold the match
*depended on* (`none` when the raw text matched).  It is deliberately not a
checked property - a fold is not something the candidate passed or failed, it is
how the document was written - so `verified` ignores it exactly as it ignores
`context`.  Without it a finding on `138 0013 8000` would look identical to one
on `13800138000`, and the lawyer would have no way to see that the engine read
the number through a fold rather than off the page.
"""
import sys
sys.dont_write_bytecode = True

EVIDENCE_KEYS = ('checksum', 'date', 'plan', 'lexicon', 'structure', 'context', 'fold')
STATES = ('valid', 'failed', 'not-applicable')
CONTEXT_STATES = ('confirmed', 'none', 'vetoed')
NOT_APPLICABLE = 'not-applicable'
UNVERIFIED_SUFFIX = '-unverified'
# `context` and `fold` are appended by the scanner; the rest are the rule's own
# record, and `verified` is derived from those.  Named once so the receipt, the
# variant table and the scanner cannot disagree about the set.
CHECKED_KEYS = tuple(key for key in EVIDENCE_KEYS if key not in ('context', 'fold'))


def evidence(checksum=NOT_APPLICABLE, date=NOT_APPLICABLE, plan=NOT_APPLICABLE,
             lexicon=NOT_APPLICABLE, structure=NOT_APPLICABLE):
    """A rule-side evidence record.  `context` is added by the scanner."""
    return {'checksum': checksum, 'date': date, 'plan': plan,
            'lexicon': lexicon, 'structure': structure}


def verified(record):
    """True when no checked property failed.  Unchecked ones do not count."""
    return all(record.get(key) != 'failed' for key in CHECKED_KEYS)
