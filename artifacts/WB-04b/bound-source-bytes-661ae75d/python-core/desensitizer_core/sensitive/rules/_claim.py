"""Single-claim helper shared by every rule module.

One code point belongs to at most one hit inside a module.  Without this, a
switchboard number with an extension is reported twice by the telephone rule
(the extension form and the bare landline form), and a caller that trusts the
list would substitute the same digits twice.

Precedence inside a module is the same rule the scanner uses across modules:
earlier start first, then the longer match, then the earlier variant in the
module's declared order.  Cross-category precedence is *not* decided here - it
belongs to `scan`, which owns the catalogue priority.

Only the first two elements of a hit are read, so a hit may carry whatever else
its module needs; since T05.2 that is an evidence record as a fourth element.
"""
import sys
sys.dont_write_bytecode = True


def claim(hits):
    """Non-overlapping hits.  Identical spans keep the earlier declared variant."""
    claimed, cursor = [], 0
    for hit in sorted(hits, key=lambda hit: (hit[0], -hit[1])):
        if hit[0] < cursor:
            continue
        claimed.append(hit)
        cursor = hit[1]
    return tuple(claimed)
