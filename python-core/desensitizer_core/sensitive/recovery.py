"""T08.2 - the dedicated recovery flow: warn, confirm, write internally, close.

F09 asks for four things and this module is one function per thing.

*An explicit warning.*  The warning is composed **here**, not passed in.  A
caller that could supply the text could supply an empty string, and a warning
that is empty is a warning that was never shown.  `WARNING_FACTS` names what has
to be said, the lines are rendered from those facts, and the counts in them come
from the stored envelope rather than from the caller - so a caller cannot warn
about fewer identities than it is about to reveal.  The digest of the whole
composed warning is what the lawyer is asked to acknowledge.

*A lawyer's confirmation.*  Confirming means acknowledging **this** warning, and
the acknowledgement has to carry the warning itself rather than a bare digest: a
digest can be copied, but a body can only be produced by someone who was shown
one.  Three ways of being wrong are kept apart instead of merged.  A body that
does not hash to the digest it arrived with has been edited (`WARNING_DRIFT`); a
digest that matches nothing this session issued is some other recovery's
(`ACKNOWLEDGEMENT_MISMATCH`); a digest with no body at all is an acknowledgement
of nothing (`WARNING_ABSENT`).  Merging them would make a tampered warning
indistinguishable from a mistyped acknowledgement, and those are different
things to be told.  A challenge confirms once, and the grant it produces is
spent on its first use whether that use succeeds or fails, because the product
rule is that a failed attempt *terminates* the flow rather than leaving a spent
authorisation lying about for a second try.

*Internal output.*  The destination must lie in the internal workspace, and the
publish area is refused by its own code - reusing the vault's classifier, which
is the one place that knows why that check comes first: it is the mistake that
cannot be undone by moving a file back.  The ordering that belongs to *this*
layer is the fourth criterion's real content: **the destination is judged before
the key is derived.**  A forbidden destination produces the same refusal in
either order; what differs is that in this order no key and no plaintext ever
existed to be refused about.  That difference is invisible from the outside, so
the session reports `key_loaded` and the acceptance watches it.

*Fail-safe closure.*  The key is derived only after every gate has passed and is
dropped again on the way out, success or failure.  The plaintext reaches the disk
through a staging file in the destination directory followed by one
`os.replace`, so an interrupted write leaves the destination exactly as it was,
and the staging file is removed on the failure path so an abandoned attempt
leaves nothing behind.  Neither is asserted in prose: the receipt says what was
written, and the state that matters - key dropped, destination untouched - is
read back off the session and off the directory.

What this layer does not do: it does not re-verify the mapping.  The cipher is
AEAD, so a ciphertext that has been altered fails its own tag and arrives here as
`DECRYPT_FAILED`; whether a mapping that *opens* is the mapping it claims to be
is T08.1's question, asked by `verify`, and asking it again would be a second
place for the two answers to disagree.
"""
import hashlib
import json
import os
import secrets
import sys
import re
import uuid

from . import categories, vault

sys.dont_write_bytecode = True

RECOVERY_VERSION = 'sensitive-recovery-v1'
WARNING_VERSION = 'recovery-warning-v1'
GRANT_VERSION = 'recovery-grant-v1'
RECEIPT_VERSION = 'recovery-receipt-v1'

# The internal section recovery writes into, and the file it writes.  Pinned
# against `desktop/electron/workspace/layout.ts` by a test, like the vault's two
# section names: recovery is the reason this section exists, so a rename has to
# be a refused build rather than plaintext landing somewhere unpremeditated.
RECOVERY_SECTION = '04_审计与恢复'
RECOVERED_NAME = 'recovered-mapping.json'
# Leading dot so a listing a person reads does not show a half-written attempt;
# in the destination directory so the rename that publishes it is same-volume and
# therefore atomic.
STAGING_SUFFIX = '.staging'
CHECKPOINTS = ('plaintext-staged',)

# The four clauses of the task, as the four stages of the flow.  Named in the
# contract so that "the flow still does all four things" is a statement about a
# list that both languages hold, rather than about a paragraph in a document.
RECOVERY_STEPS = ('warning', 'confirmation', 'internal-output', 'fail-safe-close')

# What an explicit warning has to say.  Named as facts rather than as prose so
# that "the warning was complete" is a statement about a list, and the lines can
# be reworded without weakening the check that every fact is present.
WARNING_FACTS = ('reveals-real-identities', 'identity-count', 'stays-internal',
                 'is-recorded', 'no-sharing')

# The sentences themselves, with `%d` where the envelope supplies a count.  These
# are what the cross-language pin holds, because a pin is a document about the
# product rather than a sample of it.
WARNING_TEMPLATES = {
    'reveals-real-identities': '本次恢复会把代称还原为真实身份，明文将出现在内部工作区。',
    'identity-count': '将被还原的条目数为 %d 项，涉及 %d 个取值。',
    'stays-internal': '恢复结果只写入内部区「%s」，不会写入发布区，也不会进入 Agent 可读目录。'
                      % RECOVERY_SECTION,
    'is-recorded': '本次恢复与确认人将被记入审计。',
    'no-sharing': '恢复结果不得对外提供；确需交付，请另行重新发布。',
}


class RecoveryError(Exception):
    """A recovery that cannot proceed.  Every code is named."""

    CODES = ('SENSITIVE_RECOVERY_INPUT_INVALID',
             'SENSITIVE_RECOVERY_SESSION_CLOSED',
             'SENSITIVE_RECOVERY_WARNING_ABSENT',
             'SENSITIVE_RECOVERY_WARNING_DRIFT',
             'SENSITIVE_RECOVERY_CONFIRMATION_REQUIRED',
             'SENSITIVE_RECOVERY_ACKNOWLEDGEMENT_MISMATCH',
             'SENSITIVE_RECOVERY_CONFIRMATION_REPLAY',
             'SENSITIVE_RECOVERY_GRANT_UNKNOWN',
             'SENSITIVE_RECOVERY_GRANT_SPENT',
             'SENSITIVE_RECOVERY_REALM_MISMATCH',
             'SENSITIVE_RECOVERY_PUBLISH_FORBIDDEN',
             'SENSITIVE_RECOVERY_TARGET_FORBIDDEN',
             'SENSITIVE_RECOVERY_DECRYPT_FAILED',
             'SENSITIVE_RECOVERY_WRITE_FAILED')

    def __init__(self, code='SENSITIVE_RECOVERY_INPUT_INVALID', cause=None):
        self.code = code if code in self.CODES else 'SENSITIVE_RECOVERY_INPUT_INVALID'
        # The underlying engine's own code travels as a *detail*, not as this
        # error's identity.  A caller deciding what to do next is answering the
        # question this layer asked; the vault's vocabulary is for diagnosing
        # why.  Keeping them apart is what lets an acceptance assert "it failed
        # safely" and "it failed because the tag did not verify" as two
        # statements rather than one.
        self.cause = cause if cause in vault.VaultError.CODES else None
        super().__init__(self.code)


def _canonical(document):
    return json.dumps(document, ensure_ascii=False, sort_keys=True,
                      separators=(',', ':')).encode('utf-8')


def _digest(document):
    return hashlib.sha256(_canonical(document)).hexdigest()


def _commit_context(value):
    keys = {'operationId', 'requestDigest', 'inputDigest', 'preStateDigest'}
    if not isinstance(value, dict) or set(value) != keys:
        raise RecoveryError('SENSITIVE_RECOVERY_INPUT_INVALID')
    try:
        if str(uuid.UUID(value['operationId'])) != value['operationId']:
            raise ValueError()
    except (ValueError, TypeError, AttributeError):
        raise RecoveryError('SENSITIVE_RECOVERY_INPUT_INVALID') from None
    for key in ('requestDigest', 'inputDigest', 'preStateDigest'):
        item = value[key]
        if key == 'preStateDigest' and item is None:
            continue
        if not isinstance(item, str) or re.fullmatch('[a-f0-9]{64}', item) is None:
            raise RecoveryError('SENSITIVE_RECOVERY_INPUT_INVALID')
    return dict(value)


def _unique_object(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError()
        result[key] = value
    return result


def validate_container(raw):
    """Validate the current format; old bare payloads are named refusals."""
    keys = {'schemaVersion', 'action', 'operationId', 'requestDigest', 'inputDigest',
            'preStateDigest', 'containerSha256', 'resultPayload', 'stableDigest', 'payload'}
    try:
        value = json.loads(raw, object_pairs_hook=_unique_object)
        if not isinstance(value, dict) or set(value) != keys or type(value['schemaVersion']) is not int:
            raise ValueError()
        if value['schemaVersion'] != 1 or value['action'] != 'recovery.run':
            raise ValueError()
        _commit_context({key: value[key] for key in
                         ('operationId', 'requestDigest', 'inputDigest', 'preStateDigest')})
        unsigned = dict(value)
        unsigned.pop('containerSha256')
        if value['containerSha256'] != _digest(unsigned):
            raise ValueError()
        if not isinstance(value['resultPayload'], dict) or value['stableDigest'] != _digest(value['resultPayload']):
            raise ValueError()
        payload = value['payload']
        if (not isinstance(payload, dict) or set(payload) != {'caseId', 'recoveryVersion', 'records'}
                or payload['recoveryVersion'] != RECOVERY_VERSION or not isinstance(payload['records'], list)):
            raise ValueError()
        records = vault._checked_records(payload['records'])
        if not isinstance(payload['caseId'], str) or not vault._CASE_ID.fullmatch(payload['caseId']):
            raise ValueError()
        result = value['resultPayload']
        if (set(result) != {'caseId', 'recoveryVersion', 'recordCount', 'valueCount', 'categories',
                           'warningSha256', 'actor', 'target'}
                or result['caseId'] != payload['caseId'] or result['recoveryVersion'] != RECOVERY_VERSION
                or type(result['recordCount']) is not int or result['recordCount'] != len(records)
                or type(result['valueCount']) is not int
                or result['valueCount'] != sum(len(record['values']) for record in records)
                or result['categories'] != sorted({record['categoryId'] for record in records})
                or result['target'] != RECOVERY_SECTION + '/' + RECOVERED_NAME
                or not isinstance(result['actor'], str) or not result['actor'].strip()
                or not isinstance(result['warningSha256'], str)
                or re.fullmatch('[a-f0-9]{64}', result['warningSha256']) is None):
            raise ValueError()
        return value
    except (ValueError, TypeError, KeyError, UnicodeError, RecoveryError, vault.VaultError):
        raise RecoveryError('SENSITIVE_RECOVERY_INPUT_INVALID') from None


def _check_prestate(path, expected):
    try:
        if not os.path.lexists(path):
            if expected is not None:
                raise RecoveryError('SENSITIVE_RECOVERY_INPUT_INVALID')
            return
        if os.path.islink(path) or not os.path.isfile(path) or os.path.getsize(path) > 16 * 1024 * 1024:
            raise RecoveryError('SENSITIVE_RECOVERY_INPUT_INVALID')
        from . import checked_io
        with checked_io.reader(path) as handle:
            raw = handle.read(16 * 1024 * 1024 + 1)
        validate_container(raw)
        if len(raw) > 16 * 1024 * 1024 or hashlib.sha256(raw).hexdigest() != expected:
            raise RecoveryError('SENSITIVE_RECOVERY_INPUT_INVALID')
    except OSError:
        raise RecoveryError('SENSITIVE_RECOVERY_INPUT_INVALID') from None


def warning_lines(record_count, value_count):
    """The rendered warning, one line per fact in `WARNING_FACTS`.

    Chinese, because the reader is the lawyer and not the log.  The strings live
    in `WARNING_TEMPLATES` because the contract pins *those* rather than a
    rendering of them: the counts are data that arrive from the envelope, so a pin
    holding one particular rendering would be pinning a sample.  What has to agree
    across languages is the wrapper text, and the rendering is compared separately
    by driving both languages with the same counts.
    """
    return {fact: template % (record_count, value_count) if '%d' in template else template
            for fact, template in WARNING_TEMPLATES.items()}


def warning_payload(case_id, envelope):
    """The warning as the thing that gets digested.

    Separate from the challenge so the digest is taken over composed content and
    not over a structure that carries the digest too: a self-referential
    document cannot be checked against itself.
    """
    return {'warningVersion': WARNING_VERSION, 'caseId': case_id,
            'facts': list(WARNING_FACTS),
            'lines': warning_lines(int(envelope['recordCount']), int(envelope['valueCount'])),
            'recordCount': int(envelope['recordCount']),
            'valueCount': int(envelope['valueCount'])}


def classify_target(path, publish_root=vault.PUBLISH_ROOT_NAME, section=RECOVERY_SECTION):
    """Judge a destination, returning the section it was accepted under.

    The argument is the **file** the plaintext would be written to, not the case
    root: the vault's classifier asks whether the section is present and whether
    anything follows it, and a root cannot answer the second half of that.

    Delegates to the vault's classifier, which is the one place that knows the
    publish area is refused *first* and by its own code.  Re-implementing that
    order here would create a second answer to the same question, and the party
    asking this question is exactly the party who must not be able to obtain two
    answers.  The code is translated so callers catch this layer's vocabulary.
    """
    try:
        vault.assert_mapping_target(path, publish_root, section)
    except vault.VaultError as error:
        if error.code == 'SENSITIVE_VAULT_PUBLISH_FORBIDDEN':
            raise RecoveryError('SENSITIVE_RECOVERY_PUBLISH_FORBIDDEN', error.code) from None
        raise RecoveryError('SENSITIVE_RECOVERY_TARGET_FORBIDDEN', error.code) from None
    # One name, in one place.  Letting the caller choose the file name would let
    # the same recovered plaintext accumulate under names no other part of the
    # product knows about, and "where did the plaintext go" would become a
    # question about history rather than about the design.
    if os.path.basename(str(path).replace('\\', '/')) != RECOVERED_NAME:
        raise RecoveryError('SENSITIVE_RECOVERY_TARGET_FORBIDDEN')
    return section


def _staging_path(directory, name):
    return os.path.join(directory, '.%s%s' % (name, STAGING_SUFFIX))


class RecoverySession:
    """One case's recovery in progress: a warning, at most one grant, one write.

    Holds the case id and the envelope throughout, and a key only for as long as
    the write takes.  Nothing here derives a key before the destination has been
    judged, so a refused destination is refused without the case's key ever
    having existed - which is the difference `key_loaded` exists to expose.
    """

    def __init__(self, case_id, envelope):
        # The case-id rule is read off the vault rather than re-spelled here: a
        # second regex would be a second definition of the case id, and the two
        # would disagree on the day one of them was tightened.
        if not isinstance(case_id, str) or not vault._CASE_ID.match(case_id or ''):
            raise RecoveryError()
        # Validating the envelope here rather than at `recover` is a deliberate
        # ordering: a malformed envelope is a reason not to *show a warning*, not
        # a reason to show one and then fail after the lawyer has confirmed it.
        try:
            description = vault.envelope_receipt(envelope)
        except vault.VaultError as error:
            raise RecoveryError('SENSITIVE_RECOVERY_INPUT_INVALID', error.code) from None
        if envelope['caseId'] != case_id:
            raise RecoveryError('SENSITIVE_RECOVERY_REALM_MISMATCH')
        self._case_id = case_id
        self._envelope = dict(envelope)
        self._payload = warning_payload(case_id, envelope)
        self._warning_sha256 = _digest(self._payload)
        self._challenge = {'warningVersion': WARNING_VERSION, 'caseId': case_id,
                           'warningSha256': self._warning_sha256, 'facts': list(WARNING_FACTS),
                           'warning': dict(self._payload),
                           'vaultVersion': description['vaultVersion'],
                           'recordCount': self._payload['recordCount'],
                           'valueCount': self._payload['valueCount']}
        self._confirmed = False
        self._grant = None
        self._spent = False
        self._closed = False
        self._vault = None

    # -- observation ------------------------------------------------------
    @property
    def case_id(self):
        return self._case_id

    @property
    def challenge(self):
        """A copy, so a caller editing the warning it was handed is arguing with
        the session instead of editing its state."""
        return json.loads(json.dumps(self._challenge, ensure_ascii=False))

    @property
    def warning_sha256(self):
        return self._warning_sha256

    @property
    def closed(self):
        return self._closed

    @property
    def confirmed(self):
        return self._confirmed

    @property
    def spent(self):
        return self._spent

    @property
    def key_loaded(self):
        """Whether a key currently exists in this session.

        Read by the acceptance to tell "refused before deriving" from "derived
        and then refused", which are indistinguishable from the outside and
        differ in exactly the way the fourth criterion is about.
        """
        return self._vault is not None and not self._vault.closed

    # -- the flow ---------------------------------------------------------
    def confirm(self, acknowledgement, actor):
        """Accept an acknowledgement of this warning; return a one-use grant."""
        if self._closed:
            raise RecoveryError('SENSITIVE_RECOVERY_SESSION_CLOSED')
        if self._confirmed:
            raise RecoveryError('SENSITIVE_RECOVERY_CONFIRMATION_REPLAY')
        if not isinstance(acknowledgement, dict):
            raise RecoveryError('SENSITIVE_RECOVERY_CONFIRMATION_REQUIRED')
        declared = acknowledgement.get('warningSha256')
        if not isinstance(declared, str) or not declared:
            raise RecoveryError('SENSITIVE_RECOVERY_CONFIRMATION_REQUIRED')
        body = acknowledgement.get('warning')
        if body is None:
            raise RecoveryError('SENSITIVE_RECOVERY_WARNING_ABSENT')
        if _digest(body) != declared:
            raise RecoveryError('SENSITIVE_RECOVERY_WARNING_DRIFT')
        if declared != self._warning_sha256:
            raise RecoveryError('SENSITIVE_RECOVERY_ACKNOWLEDGEMENT_MISMATCH')
        if not isinstance(actor, str) or not actor.strip():
            raise RecoveryError('SENSITIVE_RECOVERY_CONFIRMATION_REQUIRED')
        self._confirmed = True
        # The grant id carries a nonce on purpose.  Deriving it from the case and
        # the warning alone would make it *reproducible*, and a reproducible
        # token is a portable one: the same case would mint the same grant in
        # every session, so an authorisation issued to one would be accepted by
        # the next.  A token that cannot be reproduced cannot be transplanted.
        self._grant = {'grantVersion': GRANT_VERSION, 'caseId': self._case_id,
                       'warningSha256': self._warning_sha256, 'actor': actor,
                       'grantId': hashlib.sha256(
                           _canonical({'grantVersion': GRANT_VERSION, 'caseId': self._case_id,
                                       'warningSha256': self._warning_sha256,
                                       'nonce': secrets.token_hex(16)})).hexdigest()[:32]}
        return dict(self._grant)

    def recover(self, grant, target, master, checkpoint=None, *, commit_context=None):
        """Write the recovered mapping to an internal destination, once.

        Gates are ordered so the refusal that still tells the truth comes first,
        and so that nothing secret is produced on a path that ends in a refusal.
        `checkpoint` is called with one of `CHECKPOINTS` after the plaintext is
        staged and before it is published; a callback that raises is how the
        acceptance interrupts a write that is already half done.
        """
        authorized = self._authorize(grant, target, checkpoint, commit_context, master)
        return self._write_authorized(authorized, master, checkpoint)

    def recover_with_key_loader(self, grant, target, load_master, checkpoint=None, *, commit_context=None):
        """Consume live session state before collecting a secret or deriving a key.

        The loader is an in-process callback, never a serializable permission.
        A cancelled collection closes the spent session just like a failed write.
        """
        if not callable(load_master):
            raise RecoveryError('SENSITIVE_RECOVERY_INPUT_INVALID')
        authorized = self._authorize(grant, target, checkpoint, commit_context, deferred=True)
        master = None
        try:
            master = load_master()
            if not isinstance(master, (bytes, bytearray)) or len(master) < vault.MASTER_MIN_BYTES:
                raise RecoveryError('SENSITIVE_RECOVERY_INPUT_INVALID')
            return self._write_authorized(authorized, master, checkpoint)
        finally:
            self.close()
            if isinstance(master, bytearray):
                for index in range(len(master)):
                    master[index] = 0

    def _authorize(self, grant, target, checkpoint, commit_context, master=None, deferred=False):
        if not isinstance(grant, dict) or not grant.get('grantId'):
            raise RecoveryError('SENSITIVE_RECOVERY_GRANT_UNKNOWN')
        if self._grant is None or grant.get('grantId') != self._grant['grantId']:
            raise RecoveryError('SENSITIVE_RECOVERY_GRANT_UNKNOWN')
        # A grant whose id is right but whose declared case or warning has been
        # edited is not unknown - it is this session's token, being pointed at
        # something else.  Those are separated because "you fabricated this" and
        # "you retargeted this" call for different answers.
        if grant.get('caseId') != self._case_id:
            raise RecoveryError('SENSITIVE_RECOVERY_REALM_MISMATCH')
        if grant.get('warningSha256') != self._warning_sha256:
            raise RecoveryError('SENSITIVE_RECOVERY_ACKNOWLEDGEMENT_MISMATCH')
        # Spent is asked before closed on purpose: after a failed attempt both are
        # true, and "the authorisation you are holding has already been used" is
        # the fact the caller needs, whereas "the session is closed" is a
        # consequence of it.  Closed is still reachable on its own - a session
        # closed before it was ever spent says so.
        if self._spent:
            raise RecoveryError('SENSITIVE_RECOVERY_GRANT_SPENT')
        if self._closed:
            raise RecoveryError('SENSITIVE_RECOVERY_SESSION_CLOSED')
        if not deferred and (not isinstance(master, (bytes, bytearray)) or len(master) < vault.MASTER_MIN_BYTES):
            raise RecoveryError('SENSITIVE_RECOVERY_INPUT_INVALID')
        if checkpoint is not None and not callable(checkpoint):
            raise RecoveryError('SENSITIVE_RECOVERY_INPUT_INVALID')
        # Judged here, before the key exists.  Everything above is a question
        # about authorisation; this is the first question about the world.
        section = classify_target(target)
        path = str(target)
        directory = os.path.dirname(path)
        if not directory or not os.path.isdir(directory):
            raise RecoveryError('SENSITIVE_RECOVERY_TARGET_FORBIDDEN')
        context = _commit_context(commit_context)
        _check_prestate(path, context['preStateDigest'])
        # Committed from here: a failure is a closure, not a retry, so the grant
        # is marked spent before any secret is produced.
        self._spent = True
        return section, path, directory, context

    def _write_authorized(self, authorized, master, checkpoint):
        section, path, directory, context = authorized
        staging = _staging_path(directory, RECOVERED_NAME)
        try:
            self._vault = vault.CaseVault.reopen(self._case_id, bytes(master), self._envelope)
            records = self._vault.open(self._envelope)
        except vault.VaultError as error:
            self.close()
            raise RecoveryError('SENSITIVE_RECOVERY_DECRYPT_FAILED', error.code) from None
        payload = {'caseId': self._case_id, 'recoveryVersion': RECOVERY_VERSION, 'records': records}
        result = {'caseId': self._case_id, 'recoveryVersion': RECOVERY_VERSION,
                  'recordCount': len(records), 'valueCount': sum(len(record['values']) for record in records),
                  'categories': sorted({record['categoryId'] for record in records}),
                  'warningSha256': self._warning_sha256, 'actor': self._grant['actor'],
                  'target': RECOVERY_SECTION + '/' + RECOVERED_NAME}
        container = dict(schemaVersion=1, action='recovery.run', **context,
                         resultPayload=result, stableDigest=_digest(result), payload=payload)
        container['containerSha256'] = _digest(container)
        plaintext = _canonical(container) + b'\n'
        stage_identity = None
        try:
            from . import checked_io
            with checked_io.pinned_directory(directory):
                with checked_io.writer(staging) as handle:
                    stage_identity = handle.checked_identity
                    handle.write(plaintext)
                    handle.flush()
                    os.fsync(handle.fileno())
                if checkpoint is not None:
                    checkpoint(CHECKPOINTS[0])
                _check_prestate(path, context['preStateDigest'])
                checked_io.promote(staging, path, stage_identity, hashlib.sha256(plaintext).hexdigest())
        except OSError:
            self._discard(staging, stage_identity)
            self.close()
            raise RecoveryError('SENSITIVE_RECOVERY_WRITE_FAILED') from None
        except BaseException:
            # A checkpoint's own signal - a crash, an interrupt.  The world is
            # cleaned up and the signal travels unchanged: swallowing it into a
            # write failure would report this layer's guess about someone else's
            # exception as if it were a measurement.
            self._discard(staging, stage_identity)
            self.close()
            raise
        receipt = {'receiptVersion': RECEIPT_VERSION, 'recoveryVersion': RECOVERY_VERSION,
                   'caseId': self._case_id, 'section': section, 'fileName': RECOVERED_NAME,
                   'recordCount': len(records),
                   'valueCount': sum(len(record['values']) for record in records),
                   'categories': sorted({record['categoryId'] for record in records}),
                   'plaintextSha256': hashlib.sha256(plaintext).hexdigest(),
                   'plaintextBytes': len(plaintext), 'warningSha256': self._warning_sha256,
                   'actor': self._grant['actor'], 'containerSha256': container['containerSha256'],
                   'operationId': context['operationId']}
        self.close()
        return receipt

    def close(self):
        """Drop the key.  Idempotent, so a failure path can always call it."""
        if self._vault is not None:
            self._vault.close()
        self._closed = True

    @staticmethod
    def _discard(staging, identity):
        """Remove a staging file if one is there.

        Never raises: this runs on the failure path, which must not acquire a
        second way to fail.
        """
        try:
            if identity is not None:
                from . import checked_io
                checked_io.remove_owned(staging, identity)
        except OSError:
            pass


def open_session(case_id, envelope):
    """Begin the dedicated flow: compose the warning, issue the challenge."""
    return RecoverySession(case_id, envelope)


def contract():
    """The cross-language pin for this layer, for `contracts/sensitive/`."""
    return {'schemaVersion': 1, 'recoveryVersion': RECOVERY_VERSION,
            'warningVersion': WARNING_VERSION, 'grantVersion': GRANT_VERSION,
            'receiptVersion': RECEIPT_VERSION,
            'recoverySection': RECOVERY_SECTION, 'recoveredName': RECOVERED_NAME,
            'stagingSuffix': STAGING_SUFFIX, 'checkpoints': list(CHECKPOINTS),
            'steps': list(RECOVERY_STEPS),
            'warningFacts': list(WARNING_FACTS), 'warningTemplates': dict(WARNING_TEMPLATES),
            'categories': [entry['id'] for entry in categories.CATEGORIES],
            'codes': list(RecoveryError.CODES),
            'vaultVersion': vault.VAULT_VERSION, 'vaultCodes': list(vault.VaultError.CODES)}
