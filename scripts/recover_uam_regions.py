"""Compile human-selected PDF text regions from cached geometry, privately.

No OCR/rendering, clinical answers, image substitutions or publication. Region
plans bind original PDF hashes; option labels may represent visible bullet order.
"""
import re
import sys
from index_module_materials import ROOT, read, write, digest
from prepare_uam_source_ledger import norm, raw_review_signature

BASE = ROOT / 'content/private/pedo-uam'


def recover_region(document, geometry, plan):
    if document['sha256'] != plan['sourceSha256']:
        raise ValueError('Changed PDF for region: ' + plan['uid'])
    start, end = tuple(plan['startInclusive']), tuple(plan['endExclusive'])
    excluded = {tuple(x) for x in plan.get('excludedAnnotationLines', [])}
    option_starts = {tuple(x[:2]): x[2] for x in plan.get('optionStarts', [])}
    overrides = {tuple(x['at']): x for x in plan.get('annotationTextOverrides', [])}
    raw, selected = [], []
    for page in geometry['pages']:
        for i, line in enumerate(page['lines']):
            location = (page['page'], i)
            if not start <= location < end:
                continue
            record = {'page': page['page'], 'text': line['text'],
                'box': [line[k] for k in ('x0', 'top', 'x1', 'bottom')],
                **{k: line[k] for k in ('yellowText', 'yellowChars', 'totalChars', 'boldChars')}}
            raw.append(record)
            if location in excluded:
                continue
            record = dict(record)
            if location in overrides:
                override = overrides[location]
                if record['text'] != override['before']:
                    raise ValueError('Changed annotation boundary: ' + plan['uid'])
                record['text'] = override['after']
            selected.append((location, record))
    if not raw:
        raise ValueError('Empty region: ' + plan['uid'])
    stem, options, option = [], [], None
    for location, line in selected:
        match = re.match(r'^\s*([a-eA-E])\s*[.)]\s*(.*)', line['text'])
        label = option_starts.get(location) or (match[1].upper() if match else None)
        if label:
            text = match[2] if match else re.sub(r'^[•●]\s*', '', line['text'])
            option = {'label': label, 'lines': [{**line, 'text': text}]}
            options.append(option)
        elif option is not None:
            option['lines'].append(line)
        else:
            stem.append(line)
    for option in options:
        option['text'] = ' '.join(line['text'] for line in option['lines'])
        for field in ('yellowChars', 'boldChars', 'totalChars'):
            option[field] = sum(line[field] for line in option['lines'])
    text = ' '.join(line['text'] for line in stem)
    entry = {'uid': plan['uid'], 'sourceFile': document['file'], 'sourceSha256': document['sha256'],
        'sourceRelativePath': document['relativePath'], 'sectionOrdinal': 'manual-region',
        'originalNumber': plan['originalNumber'], 'firstPage': start[0],
        'pages': sorted({line['page'] for line in raw}), 'stemLines': stem, 'options': options,
        'rawLines': raw, 'rawStem': text, 'status': 'manual-region-source-recovered-not-clinically-approved',
        'verification': 'unverified', 'yellowCandidates': [o['label'] for o in options if o['yellowChars']],
        'boldCandidates': [o['label'] for o in options if o['totalChars'] > 4 and o['boldChars'] / o['totalChars'] > .8],
        'structuralFlags': ['manual-region-needs-editorial-and-clinical-review'],
        'region': {'geometry': document['geometry'], **{k: v for k, v in plan.items() if k not in ('uid', 'key', 'sourceSha256', 'originalNumber')}}}
    entry['exactStemSignature'] = digest(norm(text).encode())
    entry['exactStemOptionsSignature'] = digest((norm(text) + '|' + '|'.join(sorted(norm(o['text']) for o in options))).encode())
    entry['rawReviewSignature'] = raw_review_signature(entry)
    return entry


def main():
    index = read(BASE / 'question-source-index.json')
    by_key = {d['key']: d for d in index['documents']}
    plan = read(BASE / 'source-region-plan.json')
    geometries = {}
    entries = []
    for region in plan['regions']:
        document = by_key[region['key']]
        if region['key'] not in geometries:
            geometries[region['key']] = read(ROOT / document['geometry'])
        entries.append(recover_region(document, geometries[region['key']], region))
    write(BASE / 'source-supplements.json', {'schemaVersion': 1,
        'sourceFingerprint': index['sourceFingerprint'], 'entries': entries,
        'supersededEnvelopes': plan.get('supersededEnvelopes', []),
        'note': 'Human-selected source regions. Original lines retained; annotation removal and unlettered option order are explicit. No answer/key inferred.'})
    print({'recoveredRegions': len(entries), 'sourcePDFs': len(geometries), 'ocrOrRenderRepeated': False})


if __name__ == '__main__':
    sys.stdout.reconfigure(encoding='utf-8')
    main()
