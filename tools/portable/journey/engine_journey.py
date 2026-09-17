#!/usr/bin/env python3
"""The engine half of the T09.4 packaged journey, as two separate processes.

`review-publish` takes the parsed material the packaged application produced,
scans it, records the lawyer's decisions, and publishes a release inside the
case's Agent folder.  `agent-read` is handed *only* that Agent folder - no case
root, no workspace, no release id - and reads the release back the way an Agent
would.

Splitting them is the point.  "An Agent can read it" is a different claim from
"the publisher can read it", and the difference is only measurable if the second
process was never given the first one's inputs.  So the two prohibition lists
travel through a handoff file written *next to* the case rather than inside the
Agent folder, and this file asserts that separation instead of assuming it.

Nothing here writes document text into its report.  Every reading is a count, a
digest, or a name - the corpus stays on disk where it was found.
"""

import argparse
import hashlib
import json
import os
import re
import secrets
import sys
import uuid

V4 = re.compile(r'^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$')

# The two names the packaged application lays down when it creates a workspace's
# Agent folder, and the layout file that declares them.  Repeated here because
# the acceptance has to name the folder it was handed; asserted below so a rename
# on either side is a refusal rather than a wrong reading.
AGENT_FOLDER_NAME = '02_Agent脱敏材料'
PARSED_DIRECTORY_NAME = '02_解析中间产物'
PARSED_ARTIFACT_NAME = 'document.md'


def sha256_hex(data):
    return hashlib.sha256(data).hexdigest()


def read_bytes(path):
    with open(path, 'rb') as handle:
        return handle.read()


def read_text(path):
    return read_bytes(path).decode('utf-8')


def write_json(path, payload):
    with open(path, 'wb') as handle:
        handle.write((json.dumps(payload, ensure_ascii=False, indent=2, sort_keys=True) + '\n')
                     .encode('utf-8'))


# ---------------------------------------------------------------------------
# review-publish
# ---------------------------------------------------------------------------
def review_publish(args, sensitive, review_module, decisions_module, safe_markdown,
                   release_allowlist, atomic_release, agent_index):
    engine = {}

    documents = []
    for spelling in args.document:
        if '=' not in spelling:
            raise SystemExit('--document wants <documentId>=<path>, got %r' % spelling)
        document_id, path = spelling.split('=', 1)
        # The publish layer spells a document's own path as release-relative and
        # pins the id to a v4 UUID, while the resolution layer accepts any short
        # name.  A material id that the stricter of the two refuses would be a
        # journey that got four steps in and stopped, so it is refused here.
        if V4.match(document_id) is None:
            raise SystemExit('document id %r is not a v4 UUID' % document_id)
        text = read_text(path)
        documents.append({'documentId': document_id, 'text': text, 'sourcePath': path})
    engine['documents'] = [{'documentId': entry['documentId'],
                            'chars': len(entry['text']),
                            'textSha256': sha256_hex(entry['text'].encode('utf-8'))}
                           for entry in documents]
    inputs = [{'documentId': entry['documentId'], 'text': entry['text']} for entry in documents]

    policy = {'policyVersion': sensitive.POLICY_VERSION,
              'enabled': list(sensitive.IMPLEMENTED_IDS)}
    engine['policy'] = {'policyVersion': policy['policyVersion'], 'enabled': len(policy['enabled'])}

    resolution = sensitive.resolve(inputs, policy)
    engine['resolution'] = {
        'resolutionVersion': resolution['resolutionVersion'],
        'resolved': resolution['resolved'],
        'documentCount': resolution['stats']['documentCount'],
        'mentionCount': resolution['stats']['mentionCount'],
        'entityCount': resolution['stats']['entityCount'],
        'unifiedEntityCount': resolution['stats']['unifiedEntityCount'],
        'conflictCount': resolution['stats']['conflictCount'],
        'unresolvedMentionCount': resolution['stats']['unresolvedMentionCount'],
        'byCategory': resolution['stats']['byCategory'],
        'basisCounts': resolution['stats']['basisCounts'],
    }

    listing = review_module.findings_list(resolution)
    engine['review'] = {
        'reviewVersion': listing['reviewVersion'],
        'rowCount': listing['stats']['rowCount'],
        'documentCount': listing['stats']['documentCount'],
        'pendingCount': listing['stats']['pendingCount'],
        'conflictRowCount': listing['stats']['conflictRowCount'],
        'riskCounts': listing['stats']['riskCounts'],
        'byCategory': listing['stats']['byCategory'],
    }

    # The lawyer's act, one row at a time.  A row the engine placed gets
    # `confirm`; a row it left unplaced gets `keep`, because `confirm` on an
    # unplaced row is refused by name (`SENSITIVE_DECISION_ROW_UNPLACED`) and the
    # two must not become interchangeable just because one row was left open.
    salt = args.salt if args.salt else secrets.token_hex(16)
    journal = decisions_module.new_journal(resolution['resolutionVersion'], salt)
    placed = 0
    kept = 0
    for row in listing['rows']:
        kind = 'confirm' if row['suggestedToken'] is not None else 'keep'
        journal = decisions_module.decide(journal, listing, salt, row['rowId'], kind,
                                          args.actor, args.at)
        if kind == 'confirm':
            placed += 1
        else:
            kept += 1
    view = decisions_module.replay(journal, listing, salt)
    engine['decisions'] = {
        'decisionsVersion': view['decisionsVersion'],
        'saltFingerprint': view['saltFingerprint'],
        'recordCount': view['stats']['recordCount'],
        'settledCount': view['stats']['settledCount'],
        'undecidedCount': view['stats']['undecidedCount'],
        'keptCount': view['stats']['keptCount'],
        'unplacedCount': view['stats']['unplacedCount'],
        'byKind': view['stats']['byKind'],
        'readyToPublish': view['stats']['readyToPublish'],
        'confirmedRows': placed,
        'keptRows': kept,
    }
    if not view['stats']['readyToPublish']:
        raise SystemExit('the review did not settle every row')

    draft = decisions_module.apply_decisions(inputs, listing, journal, salt)
    engine['draft'] = {
        'state': draft['state'],
        'rowCount': draft['stats']['rowCount'],
        'substitutedCount': draft['stats']['substitutedCount'],
        'keptCount': draft['stats']['keptCount'],
        'untouchedCount': draft['stats']['untouchedCount'],
        'undecidedCount': draft['stats']['undecidedCount'],
        'documents': [{'documentId': entry['documentId'], 'length': entry['length'],
                       'substitutedCount': entry['substitutedCount'],
                       'untouchedCount': entry['untouchedCount']}
                      for entry in draft['documents']],
    }
    if draft['state'] != 'ready':
        raise SystemExit('the draft is %s, not ready' % draft['state'])

    # What the release must not carry, and what it must: the values that were
    # replaced, and the tokens that replaced them.  Kept values are deliberately
    # in neither list - they were left in the text by an explicit act, so
    # demanding their absence would be asking the release to contradict the
    # review.
    state_of = {entry['rowId']: entry['state'] for entry in view['entries']}
    text_of = {entry['documentId']: entry['text'] for entry in draft['documents']}
    source_text = {entry['documentId']: entry['text'] for entry in documents}
    prohibited, required = set(), set()
    for row in listing['rows']:
        if state_of[row['rowId']] not in ('confirm', 'edit'):
            continue
        prohibited.add(source_text[row['documentId']][row['start']:row['end']])
        token = next((entry['token'] for entry in view['entries']
                      if entry['rowId'] == row['rowId'] and entry['token']), None)
        if token:
            required.add(token)

    release_id = args.release_id or str(uuid.uuid4())
    if V4.match(release_id) is None:
        raise SystemExit('release id %r is not a v4 UUID' % release_id)

    markdown = [{'documentId': entry['documentId'],
                 'path': 'versions/%s/documents/%s.md' % (release_id, entry['documentId']),
                 'markdown': text_of[entry['documentId']]}
                for entry in draft['documents']]
    report = safe_markdown.sanitize(markdown, release_id)
    engine['safeMarkdown'] = {
        'publishVersion': report['publishVersion'],
        'reportDigest': report['reportDigest'],
        'converged': report['stats']['converged'],
        'rounds': report['stats']['rounds'],
        'findingCount': report['stats']['findingCount'],
        'removedCharacterCount': report['stats']['removedCharacterCount'],
        'refusedReferenceCount': report['stats']['refusedReferenceCount'],
        'documents': [{'documentId': entry['documentId'],
                       'findingCount': entry['stats']['findingCount'],
                       'removalCount': sum(len(finding['removals']) for finding in entry['findings']),
                       'sourceLength': entry['sourceLength'],
                       'safeLength': entry['safeLength'],
                       'rounds': entry['rounds']}
                      for entry in report['documents']],
        'byKind': [{'kind': entry['kind'], 'count': entry['count']} for entry in report['byKind']],
        'byFamily': [{'family': entry['family'], 'count': entry['count']}
                     for entry in report['byFamily']],
    }

    # The tree the allowlist carries is built from the *safe* text, cut by the
    # intervals the report names - the same reconstruction a second party could
    # do from the report alone.
    source_root = args.source
    os.makedirs(os.path.join(source_root, 'documents'), exist_ok=True)
    os.makedirs(os.path.join(source_root, 'assets'), exist_ok=True)
    for entry, original in zip(report['documents'], markdown):
        text = original['markdown']
        spans = sorted((span for finding in entry['findings'] for span in finding['removals']),
                       key=lambda item: item['start'])
        pieces, cursor = [], 0
        for span in spans:
            pieces.append(text[cursor:span['start']])
            cursor = span['end']
        pieces.append(text[cursor:])
        safe = ''.join(pieces)
        # The report says what the safe text's digest is; cutting the intervals
        # it names has to reproduce exactly that text.  A publisher that acted on
        # the removals without this comparison would be publishing whatever its
        # own cut produced, and the report would be a description of a different
        # deletion.
        if sha256_hex(safe.encode('utf-8')) != entry['safeDigest']:
            raise SystemExit('the report and the cut disagree about `%s`' % entry['documentId'])
        with open(os.path.join(source_root, 'documents', '%s.md' % entry['documentId']),
                  'wb') as handle:
            handle.write(safe.encode('utf-8'))
    with open(os.path.join(source_root, 'assets', args.asset_name), 'wb') as handle:
        handle.write(ASSET_BYTES)

    plan = release_allowlist.plan(source_root, args.target)
    engine['allowlist'] = {'planDigest': plan['planDigest'], 'counts': plan['counts'],
                           'refused': len(plan['refused'])}

    provenance = {'sourcePlanDigest': plan['planDigest'], 'indexDigest': None,
                  'reportDigest': report['reportDigest']}
    holder = {}

    def fill(staging):
        holder['build'] = release_allowlist.build(source_root, staging, plan['planDigest'])
        # One call, because the order matters: the safety report is part of the
        # version the index describes, so an index built before the report would
        # be an index that does not list it.
        documents = agent_index.write_version_documents(staging, report)
        holder['index'] = documents['payload']
        provenance['indexDigest'] = documents['payload']['indexDigest']

    outcome = atomic_release.publish(args.grant, release_id, fill, provenance)
    engine['release'] = {
        'releaseVersion': outcome['releaseVersion'],
        'releaseId': outcome['releaseId'],
        'versionPath': outcome['versionPath'],
        'manifestDigest': outcome['manifestDigest'],
        'contentDigest': outcome['contentDigest'],
        'entryCount': outcome['entryCount'],
        'byteCount': outcome['byteCount'],
        'previousReleaseId': outcome['previousReleaseId'],
        'wroteInstructions': outcome['wroteInstructions'],
        'indexCounts': holder['index']['counts'],
        'indexDigest': provenance['indexDigest'],
        'aliasGroupCount': len(holder['index']['aliasGroups']),
    }
    state = atomic_release.inspect(args.grant)
    engine['releaseArea'] = {
        'consistent': state['consistent'],
        'issues': state['issues'],
        'versionCount': len(state['versions']),
        'current': state['current']['releaseId'] if state['current'] else None,
        'stagingCount': len(state['staging']),
        'journalState': state['journal']['state'] if state['journal'] else None,
    }

    # The handoff, deliberately outside the Agent folder: the reader is given the
    # prohibitions, never the case they came from.
    grant = os.path.realpath(args.grant)
    handoff = os.path.realpath(args.handoff)
    if handoff == grant or handoff.startswith(grant + os.sep):
        raise SystemExit('the handoff must not land inside the Agent folder')
    write_json(args.handoff, {
        'releaseId': release_id,
        'prohibited': sorted(value.encode('utf-8').hex() for value in prohibited if value),
        'required': sorted(value.encode('utf-8').hex() for value in required if value),
        'documents': [{'documentId': entry['documentId'],
                       'path': 'documents/%s.md' % entry['documentId']}
                      for entry in report['documents']],
    })
    engine['handoff'] = {'prohibitedCount': len(prohibited), 'requiredCount': len(required),
                         'insideGrant': False}
    return engine


# ---------------------------------------------------------------------------
# agent-read
# ---------------------------------------------------------------------------
def agent_read(args, agent_access):
    grant = args.grant
    if os.path.basename(os.path.normpath(grant)) != AGENT_FOLDER_NAME:
        raise SystemExit('the grant is `%s`, not a case Agent folder'
                         % os.path.basename(os.path.normpath(grant)))

    handoff = json.loads(read_text(args.handoff))
    prohibited = [bytes.fromhex(value) for value in handoff['prohibited']]
    required = [bytes.fromhex(value) for value in handoff['required']]

    engine = {'grantName': AGENT_FOLDER_NAME, 'releaseIdHandedOver': handoff['releaseId'],
              'prohibitedTotal': len(prohibited), 'requiredTotal': len(required)}

    # Whoever asked this process for a reading started it with one directory and
    # nothing else, so every name below is reached from the grant rather than
    # pasted onto it.
    published = agent_access.read_published(grant)
    engine['view'] = {
        'accessVersion': published['accessVersion'],
        'releaseId': published['releaseId'],
        'releasePath': published['releasePath'],
        'materialCount': len(published['documents']),
        'entryCount': len(published['entries']),
        'boundaryRoles': sorted(entry['role'] for entry in published['entries']
                                if entry['role'] != agent_access.ROLE_MATERIAL),
        'sectionCount': published['sectionCount'],
        'byteCount': published['byteCount'],
        'findings': published['findings'],
    }
    if published['releaseId'] != handoff['releaseId']:
        raise SystemExit('the release read back is `%s`, not the one published'
                         % published['releaseId'])

    read = []
    prohibited_found = 0
    required_found = 0
    for material in published['documents']:
        named = agent_access.read_material(grant, material['path'])
        if named['path'] != material['path']:
            raise SystemExit('a material asked for by name came back as something else')
        relative = '%s/%s' % (published['releasePath'], material['path'])
        data = read_bytes(os.path.join(grant, *relative.split('/')))
        found_prohibited = [value for value in prohibited if value in data]
        found_required = [value for value in required if value in data]
        prohibited_found += len(found_prohibited)
        required_found += len(found_required)
        read.append({'path': material['path'], 'bytes': len(data),
                     'digestMatchesView': sha256_hex(data) == named['digest'],
                     'prohibitedFound': len(found_prohibited),
                     'requiredFound': len(found_required)})
    engine['read'] = read
    engine['prohibitedFound'] = prohibited_found
    engine['requiredFound'] = required_found

    # Four requests that must not be answered, asked in the vocabulary a reader
    # would use: this release's own bookkeeping, the internal directory the
    # versions live in, a name no release declares, and a climb out of the grant.
    # Asked through `read_material` rather than `resolve`, because those are two
    # different questions - `resolve` answers "is this path one a release could
    # name at all" and a well-formed path for a document nobody published passes
    # it - and only the second one is "the reader was refused".
    refusals = []
    for request in ('current.json', 'versions',
                    'documents/00000000-0000-4000-8000-000000000000.md',
                    '../../outside.txt'):
        try:
            agent_access.read_material(grant, request)
            refusals.append({'request': request, 'code': None})
        except agent_access.AgentAccessError as error:
            refusals.append({'request': request, 'code': error.code})
    engine['refusals'] = refusals
    engine['refusedCount'] = sum(1 for entry in refusals if entry['code'])

    # The material the case was built from is really one level above the grant -
    # otherwise "the grant does not reach it" would be true of nothing.
    leak = os.path.realpath(args.leak_target)
    grant_real = os.path.realpath(grant)
    engine['leakTarget'] = {
        'exists': os.path.exists(leak),
        'outsideGrant': not leak.startswith(grant_real + os.sep),
        'bytes': os.path.getsize(leak) if os.path.exists(leak) else None,
    }
    return engine


ASSET_BYTES = bytes.fromhex(
    '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c489'
    '0000000a49444154789c6360000002000100f9f2b1eb0000000049454e44ae426082')


def main(argv):
    parser = argparse.ArgumentParser()
    parser.add_argument('verb', choices=('review-publish', 'agent-read'))
    parser.add_argument('--python-core', required=True,
                        help='the python-core directory of the package under test')
    parser.add_argument('--out', required=True)
    sub = parser

    sub.add_argument('--workspace')
    sub.add_argument('--document', action='append', default=[],
                     help='<documentId>=<parsed document path>, repeatable')
    sub.add_argument('--grant')
    sub.add_argument('--source')
    sub.add_argument('--target')
    sub.add_argument('--handoff')
    sub.add_argument('--release-id')
    sub.add_argument('--asset-name', default='cover.png')
    sub.add_argument('--actor', default='t094-reviewer')
    sub.add_argument('--at')
    sub.add_argument('--salt')
    sub.add_argument('--leak-target')
    args = parser.parse_args(argv)

    sys.path.insert(0, os.path.realpath(args.python_core))
    from desensitizer_core import sensitive  # noqa: E402
    from desensitizer_core.sensitive import decisions as decisions_module  # noqa: E402
    from desensitizer_core.sensitive import review as review_module  # noqa: E402
    from desensitizer_core.publish import agent_access  # noqa: E402
    from desensitizer_core.publish import agent_index  # noqa: E402
    from desensitizer_core.publish import atomic_release  # noqa: E402
    from desensitizer_core.publish import release_allowlist  # noqa: E402
    from desensitizer_core.publish import safe_markdown  # noqa: E402

    if args.verb == 'review-publish':
        engine = review_publish(args, sensitive, review_module, decisions_module,
                               safe_markdown, release_allowlist, atomic_release, agent_index)
    else:
        engine = agent_read(args, agent_access)

    write_json(args.out, {'phase': args.verb, 'engine': engine})
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
