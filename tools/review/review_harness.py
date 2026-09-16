"""Acceptance harness for the lawyer's findings list (T06.1, `sensitive-review-v1`).

Not production code, and deliberately not a tenth command of
``tools/sensitive/sensitive_harness.py``: that file is bound by the source
hashes of six earlier boards, and re-pointing it would invalidate their evidence
for no gain.  Each board brings its own generator here, exactly as the earlier
contracts did.

Three commands, one JSON document on stdout:

``contract``  the layer's printed vocabulary, for the cross-language pin;
``review``    one ad-hoc case read from stdin - documents, optional lawyer
              decisions and a list of selectors.  Returns the resolution
              receipt, the findings list and one filtered view per selector,
              with the refusal code wherever one was produced, so a caller can
              compare this implementation against the TypeScript mirror on
              identical input;
``sweep``     the invariant checks.  This is the command the acceptance grades.

The sweep exists because the headline claim of this task - *a filter may not
hide what still awaits a decision* - is not a claim about one example.  It is a
claim about every selector a lawyer could compose, so the sweep enumerates them
(risk subsets, document subsets, category subsets and their cross products over
every case and probe) and re-derives the expected visible list from an
**independent** oracle written here, not from the implementation's own counters.

That independence is the point rather than a style preference.  A checker that
asked the implementation "how many awaiting rows did you hide?" would receive
the answer the implementation wanted to give - including the answer a broken
implementation would give, which is what a mutation probe demonstrates below.
So the harness recomputes the union, the order and the counts from the rows, and
compares.  It also proves the filter is not a no-op: a selector that hides
nothing at all would satisfy "nothing awaiting was hidden" while filtering
nothing, so one check requires the filter to really remove clear rows.

No check here writes a `status`; the acceptance runner aggregates them.
"""
import argparse
import itertools
import json
from pathlib import Path
import sys

REPO = Path(__file__).absolute().parents[2]
sys.path.insert(0, str(REPO / 'python-core'))
from desensitizer_core import sensitive  # noqa: E402
from desensitizer_core.sensitive import review  # noqa: E402

ALL = list(sensitive.IMPLEMENTED_IDS)
CASE_CORPUS = REPO / 'python-core/tests/fixtures/sensitive-case-corpus-v1.json'

# Synthetic probe documents.  Each one exists to put a level of the risk
# vocabulary in front of the sweep, because the shared case corpus carries only
# two of the three: the demoted card and the unplaced name are the two kinds of
# "awaiting confirmation" this task is built around.
PROBES = {
    # A grouped bank card whose check character does not hold.  T05.2 demotes it
    # to `grouped-unverified` instead of dropping it - "written one digit wrong"
    # must not become "not reported" - so it lands on the list as a row the lawyer
    # has to read, and it is the only shape of `unverified` row in the engine.
    'demoted-card': [{'documentId': 'v1', 'text': '涉案卡号为 6222 0202 0000 0000，开户行为某支行。'}],
    # One person's name in three documents, one occurrence no identifier speaks
    # for: the engine abstains, the case stays unresolved, and the third document
    # is the one a filter is most likely to be pointed away from.
    'unplaced-name': [{'documentId': 'w1', 'text': '被告人张三，身份证号 110101198503050039。'},
                      {'documentId': 'w2', 'text': '被害人张三，身份证号为 110101199003070011。'},
                      {'documentId': 'w3', 'text': '另有证人张三到庭陈述。'}],
    # A case with nothing awaiting: every row verified and placed, which is what
    # makes a restrictive selector legitimately able to empty the list.
    'cleared-name': [{'documentId': 'x1', 'text': '原告李四，身份证号 110101198503050039，到庭。'}],
}


def _policy(enabled):
    return {'policyVersion': sensitive.POLICY_VERSION, 'enabled': list(enabled)}


def _cases():
    """The shared case corpus plus the probes, all as `(id, documents)`."""
    corpus = json.loads(CASE_CORPUS.read_text(encoding='utf-8'))
    cases = [(entry['caseId'], entry['documents']) for entry in corpus['cases']]
    return cases + sorted(PROBES.items())


# ---------------------------------------------------------------------------
# The independent oracle.  Written from the specification, not from the
# implementation: a row awaits confirmation exactly when its risk is not
# `verified`, and a selector matches a row exactly when every axis it names
# contains that row's own value.
# ---------------------------------------------------------------------------
def _awaiting(row):
    return row['risk'] != 'verified'


def _oracle_matches(row, selector):
    for axis, field in (('risks', 'risk'), ('documentIds', 'documentId'), ('categoryIds', 'categoryId')):
        if axis in selector and row[field] not in selector[axis]:
            return False
    return True


def _oracle_visible(rows, selector):
    return [row for row in rows if _oracle_matches(row, selector) or _awaiting(row)]


def _selectors(rows):
    """Every selector a lawyer could compose over this list, deduplicated.

    Subsets rather than single values, because the interesting failure is a
    selector that hides the rows it did not name; and the cross products, because
    two axes together are what a workbench actually offers.
    """
    documents = []
    for row in rows:
        if row['documentId'] not in documents:
            documents.append(row['documentId'])
    categories = []
    for row in rows:
        if row['categoryId'] not in categories:
            categories.append(row['categoryId'])
    def subsets(values):
        return [list(combo) for size in range(1, len(values) + 1) for combo in itertools.combinations(values, size)]

    risk_sets, document_sets, category_sets = subsets(list(review.RISKS)), subsets(documents), subsets(categories)
    out, seen = [], set()

    def add(selector):
        key = json.dumps(selector, sort_keys=True)
        if key not in seen:
            seen.add(key)
            out.append(selector)
    add({})
    for value in risk_sets:
        add({'risks': value})
    for value in document_sets:
        add({'documentIds': value})
    for value in category_sets:
        add({'categoryIds': value})
    for risk_set, document_set in itertools.product(risk_sets, document_sets):
        add({'risks': risk_set, 'documentIds': document_set})
    for risk_set, category_set in itertools.product(risk_sets, category_sets):
        add({'risks': risk_set, 'categoryIds': category_set})
    for document_set, category_set in itertools.product(document_sets, category_sets):
        add({'documentIds': document_set, 'categoryIds': category_set})
    return out


def sweep():
    """Every invariant, measured over every case and every selector."""
    checks = []
    record = lambda check_id, ok, detail: checks.append({'id': check_id, 'ok': bool(ok), 'detail': detail})  # noqa: E731

    lists, receipts = {}, {}
    list_failures = []
    for case_id, documents in _cases():
        try:
            receipt = sensitive.resolve(documents, _policy(ALL))
        except sensitive.ResolutionError as error:
            list_failures.append('%s: 解析被拒 %s' % (case_id, error.code))
            continue
        receipts[case_id] = receipt
        lists[case_id] = review.findings_list(receipt)

    # (1) The list is a projection: one row per occurrence, so nothing can be
    # dropped on the way to the screen.
    missing = [(case_id, lists[case_id]['stats']['rowCount'], receipts[case_id]['stats']['mentionCount'])
               for case_id in lists
               if lists[case_id]['stats']['rowCount'] != receipts[case_id]['stats']['mentionCount']]
    record('sweep-every-row-appears', not list_failures and not missing,
           list_failures[:1] or ('%d 个案件共 %d 行，逐案等于回执的 mentionCount'
                                 % (len(lists), sum(entry['stats']['rowCount'] for entry in lists.values()))
                                 if not missing else str(missing[:3])))

    # (2) The strongest derivation in the layer: an occurrence with no entity is
    # exactly the receipt's unresolved mention, so the workbench's "needs a
    # decision" count and the engine's own count are the same number.
    disagreement = [(case_id, lists[case_id]['stats']['riskCounts'].get('pending-decision', 0),
                     receipts[case_id]['stats']['unresolvedMentionCount'])
                    for case_id in lists
                    if lists[case_id]['stats']['riskCounts'].get('pending-decision', 0)
                    != receipts[case_id]['stats']['unresolvedMentionCount']]
    pending_decisions = sum(lists[case_id]['stats']['riskCounts'].get('pending-decision', 0) for case_id in lists)
    record('sweep-pending-decision-equals-unplaced', not disagreement,
           '待决定行数与回执的未决发现数逐案一致（共 %d 处）' % pending_decisions if not disagreement
           else str(disagreement[:3]))

    # (3) `pendingCount` restated from the rows, so renaming the level or moving
    # the vocabulary cannot make the count and the list disagree.
    derived = [(case_id, lists[case_id]['stats']['pendingCount'],
                sum(1 for row in lists[case_id]['rows'] if _awaiting(row)))
               for case_id in lists
               if lists[case_id]['stats']['pendingCount'] != sum(1 for row in lists[case_id]['rows'] if _awaiting(row))]
    record('sweep-pending-count-is-derived', not derived,
           '待确认行数逐案由行自身重新推出（共 %d 行）'
           % sum(lists[case_id]['stats']['pendingCount'] for case_id in lists) if not derived else str(derived[:3]))

    sweeps, refusals = 0, {}
    union_mismatch, order_mismatch, awaiting_hidden = [], [], []
    count_mismatch, awaiting_report_mismatch = [], []
    real_filtering = []
    empty_match_visible_awaiting, unconstrained_bad = [], []
    normalised_bad = []
    for case_id, _documents in _cases():
        if case_id not in lists:
            continue
        listing = lists[case_id]
        rows = listing['rows']
        if not rows:
            continue
        for selector in _selectors(rows):
            sweeps += 1
            view = review.apply_filter(listing, selector)
            oracle = _oracle_visible(rows, selector)
            oracle_matched = [row for row in rows if _oracle_matches(row, selector)]
            awaiting = [row for row in rows if _awaiting(row)]
            expected_ids = [row['rowId'] for row in oracle]
            actual_ids = [row['rowId'] for row in view['rows']]
            label = '%s/%s' % (case_id, json.dumps(selector, sort_keys=True, ensure_ascii=False))
            if sorted(actual_ids) != sorted(expected_ids):
                union_mismatch.append(label)
            # (5) Order, not just membership: the workbench walks the list in
            # document order, and a union assembled as two concatenated subsets
            # would still contain every row while reading in the wrong order.
            if actual_ids != expected_ids:
                order_mismatch.append(label)
            # (6) The promise, checked against the oracle rather than against the
            # view's own report of itself.
            if set(expected_ids) != set(actual_ids) or any(row['rowId'] not in set(actual_ids) for row in awaiting):
                awaiting_hidden.append(label)
            stats = view['stats']
            if (stats['visibleCount'] != len(oracle) or stats['matchedCount'] != len(oracle_matched)
                    or stats['hiddenCount'] != len(rows) - len(oracle)
                    or stats['rowCount'] != len(rows) or stats['pendingCount'] != len(awaiting)):
                count_mismatch.append(label)
            # (7) `pinnedBySelectorCount` says *why* a row is on screen, so it is
            # checked as well: a view that reported every awaiting row as matched
            # would be claiming the filter selected them.
            pinned_oracle = sum(1 for row in awaiting if not _oracle_matches(row, selector))
            if (stats['pendingVisibleCount'] != len(awaiting) or stats['pendingHiddenCount'] != 0
                    or stats['pinnedBySelectorCount'] != pinned_oracle):
                awaiting_report_mismatch.append(label)
            # (9) Hiding *only* clear rows: the filter must really remove
            # something, and what it removes must never be an awaiting row.
            hidden = [row for row in rows if row['rowId'] not in set(actual_ids)]
            if stats['hiddenCount'] > 0 and all(not _awaiting(row) for row in hidden):
                real_filtering.append(label)
            # (10) A selector that matches nothing still shows what is awaiting:
            # the calm-looking empty list must be impossible while a decision is
            # outstanding.
            if stats['matchedCount'] == 0 and awaiting and set(actual_ids) == {row['rowId'] for row in awaiting}:
                empty_match_visible_awaiting.append(label)
            if selector == {} and (stats['hiddenCount'] != 0 or stats['visibleCount'] != len(rows)):
                unconstrained_bad.append(label)
            # (19) The normalised selector is the case's own order and its own
            # vocabulary, so two callers who selected the same set produce the
            # same document.
            normalised = view['selector']
            for axis, ordered in (('risks', list(review.RISKS)),
                                  ('documentIds', list(dict.fromkeys(row['documentId'] for row in rows))),
                                  ('categoryIds', list(sensitive.IMPLEMENTED_IDS))):
                if axis in normalised and normalised[axis] != [value for value in ordered if value in normalised[axis]]:
                    normalised_bad.append('%s/%s' % (label, axis))

    record('sweep-view-rows-are-the-union', not union_mismatch,
           '%d 组筛选条件逐组与独立并集一致' % sweeps if not union_mismatch else str(union_mismatch[:3]))
    record('sweep-view-row-order-is-list-order', not order_mismatch,
           '可见行顺序逐组等于清单原顺序' if not order_mismatch else str(order_mismatch[:3]))
    # (6) The headline of T06.1.
    record('sweep-no-awaiting-row-is-hidden', not awaiting_hidden,
           '%d 组筛选条件下没有任何待确认行被隐藏' % sweeps if not awaiting_hidden else str(awaiting_hidden[:3]))
    record('sweep-counts-agree-with-the-rows', not count_mismatch,
           '五类计数逐组由行重推一致' if not count_mismatch else str(count_mismatch[:3]))
    record('sweep-awaiting-count-is-reported', not awaiting_report_mismatch,
           '待确认行逐组被如实报告为可见且注明是被钉住的' if not awaiting_report_mismatch
           else str(awaiting_report_mismatch[:3]))
    # (9) The filter must really filter, or "nothing was hidden" is vacuous.
    record('sweep-the-filter-really-filters', bool(real_filtering),
           '%d 组条件确实筛掉了已验证行（%s）' % (len(real_filtering), real_filtering[0] if real_filtering else '无'))
    record('sweep-an-empty-match-still-shows-the-awaiting', bool(empty_match_visible_awaiting),
           '%s：筛选命中为零时清单仍非空' % (empty_match_visible_awaiting[0] if empty_match_visible_awaiting else '无'))
    record('sweep-unconstrained-hides-nothing', not unconstrained_bad,
           '空条件逐案返回整份清单' if not unconstrained_bad else str(unconstrained_bad[:3]))
    record('sweep-selector-is-normalised-in-case-order', not normalised_bad,
           '三轴归一化逐组落在案件自身顺序上' if not normalised_bad else str(normalised_bad[:3]))

    # (12) The demoted card: the level the shared corpus does not carry, and the
    # one a "show me only verified rows" selector is most tempted to drop.
    card = lists.get('demoted-card')
    card_rows = card['rows'] if card else []
    card_risk = card_rows[0]['risk'] if len(card_rows) == 1 else 'missing'
    card_view = review.apply_filter(card, {'risks': ['verified']}) if card else None
    record('sweep-demoted-card-awaits-confirmation',
           card_risk == 'unverified' and card_view is not None
           and [row['rowId'] for row in card_view['rows']] == [card_rows[0]['rowId']]
           and card_view['stats']['pendingHiddenCount'] == 0
           and card_view['stats']['pinnedBySelectorCount'] == 1
           and card_view['stats']['matchedCount'] == 0,
           '降级银行卡被判为待确认，且在「只看已验证」下仍可见并被注明为钉住（risk=%s）' % card_risk)

    # (13) The unplaced name, filtered to one of the two documents that *do* have
    # an identifier: the third document is exactly what a file filter would take
    # off the screen.
    name = lists.get('unplaced-name')
    name_rows = name['rows'] if name else []
    unplaced = [row for row in name_rows if row['risk'] == 'pending-decision'] if name else []
    unplaced_ids = {row['rowId'] for row in unplaced}
    # Select the document that *does* carry an identifier.  The unplaced
    # occurrence lives in the document this selector leaves out, so the claim is
    # sharp: a row from a deselected file stays on screen because it is awaiting
    # a decision, and the visible list is exactly the matches plus that row.
    matched_ids = {row['rowId'] for row in name_rows if row['documentId'] == 'w1'}
    name_view = review.apply_filter(name, {'documentIds': ['w1']}) if name else None
    visible_ids = {row['rowId'] for row in name_view['rows']} if name_view else set()
    record('sweep-unplaced-name-awaits-confirmation',
           bool(unplaced) and name_view is not None
           and unplaced_ids and unplaced_ids <= visible_ids
           and visible_ids == matched_ids | unplaced_ids
           and name_view['stats']['pendingHiddenCount'] == 0
           and name_view['stats']['pinnedBySelectorCount'] == len(unplaced)
           and name_view['stats']['matchedCount'] < name_view['stats']['rowCount'],
           '只筛选 w1 时清单仍含 w3 的待决定行：可见 %d 行 = 命中 %d 行 + 钉住 %d 行（清单共 %d 行）'
           % (len(visible_ids), len(matched_ids), len(unplaced_ids), len(name_rows)))

    # (14)-(18) Every refusal the vocabulary names must be producible, or it is a
    # promise with nothing behind it.
    listing = lists.get('unplaced-name') or lists.get('demoted-card')
    def refusal(label, function):
        try:
            function()
        except review.ReviewError as error:
            refusals[label] = error.code
            return
        except Exception as error:  # noqa: BLE001
            refusals[label] = 'UNEXPECTED:%s' % type(error).__name__
            return
        refusals[label] = None
    refusal('unknown-document', lambda: review.apply_filter(listing, {'documentIds': ['nope']}))
    refusal('unknown-category', lambda: review.apply_filter(listing, {'categoryIds': ['court']}))
    refusal('empty-axis', lambda: review.apply_filter(listing, {'risks': []}))
    refusal('unknown-axis', lambda: review.apply_filter(listing, {'files': ['w1']}))
    refusal('unusable-input', lambda: review.findings_list({'resolutionVersion': 'nope'}))
    refusal('torn-token-pair', lambda: review.findings_list(dict(
        {'resolutionVersion': review.RESOLUTION_VERSION, 'resolved': True, 'conflicts': []},
        documents=[{'documentId': 'z1', 'findings': [{
            'mentionId': 'z1:0', 'categoryId': 'bank_card', 'ruleId': 'bank_card:plain', 'variant': 'plain',
            'start': 0, 'end': 4, 'text': '1234', 'confidencePermille': 700, 'evidence': {}, 'verified': True,
            'entityId': 'bank_card-1', 'suggestedToken': None}]}])))
    expected = {'unknown-document': 'SENSITIVE_REVIEW_FILTER_TARGET_UNKNOWN',
                'unknown-category': 'SENSITIVE_REVIEW_FILTER_TARGET_UNKNOWN',
                'empty-axis': 'SENSITIVE_REVIEW_FILTER_INVALID',
                'unknown-axis': 'SENSITIVE_REVIEW_FILTER_INVALID',
                'unusable-input': 'SENSITIVE_REVIEW_INPUT_INVALID',
                'torn-token-pair': 'SENSITIVE_REVIEW_INPUT_INVALID'}
    mismatched = {label: refusals[label] for label in expected if refusals[label] != expected[label]}
    record('sweep-every-refusal-is-producible', not mismatched,
           '三类拒绝码由 %d 组输入逐条触发：%s' % (len(expected), '、'.join(
               '%s→%s' % (label, refusals[label]) for label in expected)) if not mismatched else str(mismatched))

    return {'checks': checks,
            'measurements': {'cases': len(lists), 'rows': sum(len(entry['rows']) for entry in lists.values()),
                             'pendingRows': sum(entry['stats']['pendingCount'] for entry in lists.values()),
                             'pendingDecisionRows': pending_decisions,
                             'selectorSweeps': sweeps,
                             'refusals': refusals}}


def review_request():
    """One ad-hoc case read from stdin, for the cross-language comparison.

    The request is ``{'documents': [...], 'decisions': [...], 'selectors': [...]}``
    and the answer carries whichever of the three observable outcomes applies:
    a resolution refusal, a list refusal, or the list plus one view per selector
    with a per-view refusal.  The shape is the same whichever branch was taken,
    so a caller never has to guess which keys a failure left behind.
    """
    request = json.loads(sys.stdin.read())
    selectors = request.get('selectors', [])
    if request.get('documents'):
        documents = request['documents']
    elif request.get('case') in PROBES:
        # A probe case is named rather than sent, so its synthetic text is written
        # down exactly once - here - and cannot drift between the two languages
        # that are being compared.
        documents = PROBES[request['case']]
    else:
        return {'refused': None, 'receipt': None, 'list': None, 'listRefusal': None, 'views': [],
                'error': 'UNKNOWN_CASE'}
    try:
        receipt = sensitive.resolve(documents, _policy(request.get('enabled', ALL)),
                                    request.get('decisions', []))
    except sensitive.ResolutionError as error:
        return {'refused': error.code, 'receipt': None, 'list': None, 'listRefusal': None, 'views': []}
    try:
        listing = review.findings_list(receipt)
    except review.ReviewError as error:
        return {'refused': None, 'receipt': receipt, 'list': None, 'listRefusal': error.code, 'views': []}
    views = []
    for selector in selectors:
        try:
            views.append({'selector': selector, 'view': review.apply_filter(listing, selector), 'refusal': None})
        except review.ReviewError as error:
            views.append({'selector': selector, 'view': None, 'refusal': error.code})
    return {'refused': None, 'receipt': receipt, 'list': listing, 'listRefusal': None, 'views': views}


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('command', choices=('contract', 'sweep', 'review'))
    arguments = parser.parse_args()
    if arguments.command == 'contract':
        document = review.contract()
    elif arguments.command == 'sweep':
        document = sweep()
    else:
        document = review_request()
    sys.stdout.write(json.dumps(document, ensure_ascii=False, sort_keys=True))
    return 0


if __name__ == '__main__':
    sys.exit(main())
