"""Bind review results to the complete, ordered material snapshot."""
import hashlib
import re


def binding(document):
    return {'documentId': document['documentId'], 'textLength': len(document['text']),
            'textSha256': hashlib.sha256(document['text'].encode('utf-8')).hexdigest()}


def bindings_valid(entries):
    return (type(entries) is list and 0 < len(entries) <= 64
            and all(type(e) is dict and type(e.get('documentId')) is str
                    and bool(e['documentId']) and type(e.get('textLength')) is int
                    and 0 <= e['textLength'] <= 1000000
                    and type(e.get('textSha256')) is str
                    and re.fullmatch('[0-9a-f]{64}', e['textSha256']) for e in entries)
            and len({e['documentId'] for e in entries}) == len(entries))


def matches(documents, entries):
    return bindings_valid(entries) and [binding(d) for d in documents] == [
        {k: e[k] for k in ('documentId', 'textLength', 'textSha256')} for e in entries]
