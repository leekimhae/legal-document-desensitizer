"""Replay received synthetic data through the local pure coordinate planner only.

No parser, model, native broker, target UI, lawyer decision, renderer or publisher
is invoked. Default execution reads inputs and prints a redacted JSON summary;
--write-result writes only this directory's new replay result.
"""
import sys
sys.dont_write_bytecode = True

import argparse
import hashlib
import importlib
import json
import math
import re
import struct
import zipfile
from pathlib import Path, PurePosixPath

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[2]
RAW = REPO / 'artifacts/WB-08/remote-ui-20261013/diagnostics/raw-region-source-review-20261015'
RESULT = HERE / 'received-snapshot-replay.json'
WORKSPACE = '6c0b6283-3d31-4ec1-addc-cdc81b1176fc'
OCR_DOCUMENT = '16d40107-4aa5-44fd-ba5c-988df688537c'
ARCHIVES = {
    'parsed-source.zip': 'ef9a04308f64ba9473bedf1eb98d7d840b4602f074a1d629c76942ead894d1a7',
    'resolve.zip': 'd2fe5ba6481d64f879263796fd6410eb63bbca165b1104b3780928d8d4659f5d',
}


def require(condition, message):
    if not condition:
        raise ValueError(message)


def sha(data):
    return hashlib.sha256(data).hexdigest()


def canonical(value):
    return json.dumps(value, ensure_ascii=False, sort_keys=True,
                      separators=(',', ':')).encode('utf-8')


def decode(data):
    def unique(pairs):
        value = {}
        for key, item in pairs:
            require(key not in value, 'Duplicate JSON key')
            value[key] = item
        return value
    return json.loads(data.decode('utf-8'), object_pairs_hook=unique)


def safe_relative(value):
    require(type(value) is str and '\\' not in value and ':' not in value
            and not any(ord(char) < 32 for char in value), 'Unsafe snapshot path')
    path = PurePosixPath(value)
    require(not path.is_absolute() and all(part not in ('.', '..') for part in path.parts),
            'Unsafe snapshot path')
    target = (RAW / value).resolve()
    require(target.is_relative_to(RAW.resolve()), 'Snapshot path escapes root')
    return target


def load_snapshot():
    manifest_bytes = (RAW / 'archive-manifest.json').read_bytes()
    manifest = decode(manifest_bytes)
    require({asset['path'] for asset in manifest['assets']} == set(ARCHIVES), 'Unexpected archives')
    files, records, archives = {}, [], []
    for asset in manifest['assets']:
        archive_bytes = safe_relative(asset['path']).read_bytes()
        require(sha(archive_bytes) == ARCHIVES[asset['path']] == asset['sha256'],
                'Received ZIP fingerprint changed')
        # Match the original archive reader: UTF-8 when flagged, otherwise CP936.
        with zipfile.ZipFile(safe_relative(asset['path']), metadata_encoding='cp936') as archive:
            require(len(archive.infolist()) == len(asset['members']), 'Archive member set changed')
            for member in asset['members']:
                if member['directory']:
                    continue
                path = member['path']
                require(path.startswith(('parsed/', 'resolved/')) and path not in files,
                        'Unexpected or duplicate snapshot member')
                data = safe_relative(path).read_bytes()
                require(data == archive.read(member['originalMember'])
                        and len(data) == member['bytes'] and sha(data) == member['sha256'],
                        'Received member bytes changed: ' + path)
                files[path] = data
                records.append({'path': path, 'bytes': len(data), 'sha256': sha(data)})
        archives.append({'path': asset['path'], 'bytes': len(archive_bytes),
                         'sha256': sha(archive_bytes)})
    return files, sorted(records, key=lambda item: item['path']), archives, sha(manifest_bytes)


def compute():
    files, fingerprints, archives, manifest_sha = load_snapshot()
    used = set()

    def get(path):
        require(path in files, 'Snapshot member missing: ' + path)
        used.add(path)
        return files[path]

    def artifact(job, report):
        require(re.fullmatch(r'[0-9a-f-]{36}', job) is not None, 'Invalid job ID')
        data = get('parsed/' + job + '/' + report['path'])
        require(len(data) == report['bytes'] and sha(data) == report['sha256'],
                'Artifact fingerprint mismatch')
        return data

    containers = [name for name in files if name.startswith('resolved/objects/')]
    successors = [name for name in files if name.startswith('resolved/successors/')]
    require(len(containers) == len(successors) == 1, 'Expected the received single-generation snapshot')
    container_bytes = get(containers[0])
    container, activation = decode(container_bytes), decode(get(successors[0]))
    require(container['action'] == activation['object']['containerAction'] == 'resolve.run'
            and activation['workspaceId'] == WORKSPACE
            and activation['object']['sha256'] == sha(container_bytes)
            and activation['object']['bytes'] == len(container_bytes)
            and container['payload'] == container['resultPayload'], 'Resolution binding mismatch')
    require(sha(canonical({key: value for key, value in container.items()
                           if key != 'containerSha256'})) == container['containerSha256']
            and sha(canonical(container['resultPayload'])) == container['stableDigest'],
            'Resolution digest mismatch')
    receipt = container['payload']
    routes = {}
    for path in files:
        if path.startswith('parsed/') and path.endswith('/route.json'):
            route = decode(get(path))
            require(route['workspaceId'] == WORKSPACE and route['status'] == 'succeeded'
                    and path == 'parsed/' + route['routeJobId'] + '/route.json'
                    and route['materialId'] not in routes, 'Route identity or state mismatch')
            routes[route['materialId']] = route
    require(len(routes) == len(receipt['documents']) == 4
            and set(routes) == {item['documentId'] for item in receipt['documents']},
            'Resolution and routes must cover the same four materials')
    documents, materials, document_summary, page_summary = [], [], [], []
    for bound in receipt['documents']:
        route = routes[bound['documentId']]
        product = route['artifact']
        data = artifact(product['jobId'], {'path': product['output'],
                        'bytes': product['bytes'], 'sha256': product['sha256']})
        if route['finalEngine'] == 'mineru':
            require(product['output'] == 'ocr.json', 'Unexpected OCR product')
            ocr = decode(data)
            complete = decode(get('parsed/' + product['jobId'] + '/ocr-complete.json'))
            require(complete['workspaceId'] == WORKSPACE
                    and complete['materialId'] == bound['documentId']
                    and complete['jobId'] == product['jobId']
                    and complete['result']['sourceSha256'] == ocr['sourceSha256'] == route['sourceSha256']
                    and complete['result']['sha256'] == product['sha256']
                    and complete['result']['bytes'] == product['bytes']
                    and ocr['pageCount'] == len(ocr['pages']) == 2, 'OCR completion binding mismatch')
            artifact(product['jobId'], ocr['markdown'])
            pages = []
            for number, page in enumerate(ocr['pages'], 1):
                image = artifact(product['jobId'], page['image'])
                require(page['page'] == number and len(image) >= 26
                        and image[:16].hex() == '89504e470d0a1a0a0000000d49484452'
                        and struct.unpack('>II', image[16:24]) == (page['width'], page['height'])
                        and image[24:26] == bytes((8, 2)), 'Expected a bound RGB8 OCR page')
                blocks = [{'blockId': block['id'], 'text': block['text'],
                           'bbox': [math.floor(block['bbox'][0]), math.floor(block['bbox'][1]),
                                    math.ceil(block['bbox'][2]), math.ceil(block['bbox'][3])]}
                          for block in ocr['blocks'] if block['page'] == number]
                pages.append({'page': number, 'width': page['width'], 'height': page['height'],
                              'channels': 3, 'imageSha256': page['image']['sha256'], 'blocks': blocks})
                page_summary.append({'documentId': bound['documentId'], 'page': number,
                                     'imageSha256': page['image']['sha256'], 'channels': 3,
                                     'width': page['width'], 'height': page['height'], 'blockCount': len(blocks)})
            text = '\n'.join(block['text'] for page in pages for block in page['blocks'])
            kind = 'ocr'
            materials.append({'documentId': bound['documentId'], 'text': text, 'pages': pages})
        else:
            require(route['finalEngine'] == 'markitdown' and product['output'] == 'document.md',
                    'A text source needs an explicit successful MarkItDown route')
            text, kind = data.decode('utf-8'), 'verified-text'
        require(len(text) == bound['textLength'] and sha(text.encode('utf-8')) == bound['textSha256'],
                'Parsed body differs from resolution')
        documents.append({'documentId': bound['documentId'], 'text': text, 'sourceKind': kind,
                          'sourceSha256': route['sourceSha256'], 'routeJobId': route['routeJobId'],
                          'jobId': product['jobId']})
        document_summary.append({key: value for key, value in documents[-1].items() if key != 'text'}
                                | {'textLength': len(text), 'textSha256': bound['textSha256']})
    require(sum(len(item['text']) for item in documents) == 450
            and [item['documentId'] for item in materials] == [OCR_DOCUMENT], 'Unexpected received cohort')
    sys.path.insert(0, str(REPO / 'python-core'))
    regions = importlib.import_module('desensitizer_core.sensitive.regions')
    plan = regions.plan_regions(materials, receipt, verified_images=True, case_documents=documents)
    occurrences = [occurrence for material in plan['materials'] for page in material['pages']
                   for occurrence in page['occurrences']]
    require(plan['stats']['materialCount'] == 1 and plan['stats']['pageCount'] == 2
            and plan['stats']['blockCount'] == 12 and plan['stats']['boxCount'] == 2
            and len(occurrences) == 2 and all(item['categoryId'] == 'organization' for item in occurrences)
            and {item['page'] for item in occurrences} == {1, 2}, 'Unexpected coordinate suggestions')
    engine_sources = []
    for name, module in sorted(sys.modules.copy().items()):
        filename = getattr(module, '__file__', None)
        if name.startswith('desensitizer_core') and filename:
            path = Path(filename).resolve()
            require(path.is_relative_to(REPO / 'python-core') and path.suffix == '.py', 'Unexpected engine module')
            engine_sources.append({'path': path.relative_to(REPO).as_posix(), 'sha256': sha(path.read_bytes())})
    return {
        'schemaVersion': 1, 'scope': 'offline-memory-only-received-synthetic-snapshot-coordinate-replay',
        'workspaceIdDeclaredBySnapshot': WORKSPACE,
        'inputRoot': RAW.relative_to(REPO).as_posix(), 'archiveManifestSha256': manifest_sha,
        'archives': archives,
        'sourceFiles': [item | {'usedByReplay': item['path'] in used} for item in fingerprints],
        'script': {'path': Path(__file__).resolve().relative_to(REPO).as_posix(),
                   'sha256': sha(Path(__file__).read_bytes())}, 'engineSources': engine_sources,
        'caseDocuments': document_summary, 'totalTextLength': 450, 'sourceCount': 4,
        'ocrSourceCount': 1, 'verifiedTextSourceCount': 3, 'ocrPages': page_summary,
        'result': {'stats': plan['stats'], 'regionDigest': plan['regionDigest'],
                   'canonicalPlanSha256': sha(canonical(plan)),
                   'engineSuggestionPublishableField': plan['publishable'],
                   'ocrDocumentIds': [item['documentId'] for item in plan['materials']],
                   'occurrences': [{key: value for key, value in item.items() if key not in ('text', 'token')}
                                   | {'textSha256': sha(item['text'].encode('utf-8')), 'textLength': len(item['text'])}
                                   for item in occurrences]},
        'boundaries': {key: False for key in ('nativeHostStarted', 'modelStarted', 'targetExecutionVerified',
                       'currentTargetFilesVerified', 'lawyerReviewDecisionsReplayed', 'finalPlanComputed',
                       'safeImagesGenerated', 'safeTextPublished', 'overallAcceptanceVerified')},
        'note': 'Only the already-received snapshot is replayed through the local pure coordinate planner. '
                'No target execution, live target files, later lawyer decisions, final masks, safe images, '
                'safe-text publication or overall case acceptance is verified by this replay.',
    }


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--write-result', action='store_true')
    args = parser.parse_args()
    result = compute()
    if args.write_result:
        RESULT.write_text(json.dumps(result, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print(json.dumps({'resultPath': RESULT.relative_to(REPO).as_posix() if args.write_result else None,
                      'sourceCount': result['sourceCount'], 'totalTextLength': result['totalTextLength'],
                      'stats': result['result']['stats'], 'boundaries': result['boundaries']}))
