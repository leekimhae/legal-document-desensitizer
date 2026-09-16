"""Agent-facing publication of reviewed material (`safe-markdown-v1`).

T05 found what the rules can find and T06 let the lawyer decide about it.  This
package is where a decision stops being an internal record and becomes a file an
Agent is allowed to read - and the only thing that may cross that line is text
whose every reference has been shown to stay inside the release folder.

`safe_markdown` is the whole of T07.1: it takes the reviewed Markdown of one
case and returns Markdown in which nothing points out of the release.  Nothing
here reads a file, a clock or a log, and nothing here decides whether a case may
be published at all.

`agent_index` is T07.2, one step further out: given the release folder those
documents were written into, it walks it and produces the index of the materials
and the note that tells a reader what may be read.  It reads files - the release
and nothing else - and it is still not a decision about publication.

`release_allowlist` is T07.3, and it is a different kind of module from the two
above.  Where they ask "is this text, or this folder, sound?", it asks "may this
entry enter the release at all?" - and answers by building the release directory
again from an allowlist rather than copying a folder across.  The difference is
what happens to a file nobody wrote a rule about: a copier keeps it, a builder
leaves it behind.  It refuses in two levels, and the level matters: an exclusion
leaves one entry behind and carries on, while a stop - a link, a target that is
already occupied, a bound passed - ends the run having written nothing, because
the tree it was about to read is not the tree it enumerated.

`atomic_release` is T07.4, and it is where a release stops being a directory and
becomes the thing a reader is handed.  It builds the candidate outside the
release root, on the same volume, and turns it into a version with **one rename**
onto a name that does not exist yet - so a version is either absent or whole, and
a release number that is already taken is refused rather than replaced.  Then it
moves the pointer with **one file-replace**: the new `current.json` is written
beside the old one and renamed onto it, so the live pointer is never truncated
and a crash leaves either the old release or the new one.  Recovery cleans what an
interruption left and, when the pointer has nothing to stand behind, falls back to
the remaining version only when there is exactly one - with two candidates the
answer would be a guess, and a guess about which release a reader is handed is
worse than a refusal.

`agent_access` is T07.5, and it is the first module here that stands *outside* the
board.  Everything above it asks whether a release is sound; this one asks what a
program that was given nothing but the published folder can actually reach.  The
answer is measured rather than intended: the boundary is where a path *lands*,
compared by components - because a junction that leaves the release is not
reported by anything that asks what kind of thing a path is - and the release's own
bookkeeping (a version number, the pointer, the journal, a staging directory) is
refused by name before the filesystem is asked anything, since the layer that made
those knows they were never part of what was handed over.  What a reader gets back
is text they can search, answered in paragraphs with the unit of every column
printed, and a record of the requests that were refused so that "the wall held" is
a number rather than a paragraph.
"""
import sys
sys.dont_write_bytecode = True

from . import agent_access  # noqa: F401
from . import agent_index  # noqa: F401
from . import atomic_release  # noqa: F401
from . import release_allowlist  # noqa: F401
from . import safe_markdown  # noqa: F401
