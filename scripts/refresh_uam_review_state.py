"""Refresh private evidence coverage without choosing or approving medical keys."""
from collections import Counter, defaultdict
from datetime import datetime, timezone
import sys
from index_module_materials import ROOT, read, write, digest

BASE = ROOT / 'content/private/pedo-uam'


def main():
    ledger = read(BASE / 'provisional-ledger.json')
    entries = {e['uid']: e for e in ledger['entries']}
    registry = read(BASE / 'review-registry.json')['records']
    links = read(BASE / 'accepted-target-links.json')['links']
    clinical = read(BASE / 'clinical-review.json')
    old = {e['code']: e for e in clinical['groups']}
    decisions = read(BASE / 'user-decisions.json')['decisions']
    skipped = {e['code']: e for e in decisions if e['decision'] == 'skip'}
    members = defaultdict(list)
    assigned = set()
    for link in links:
        members[link['code']].append(link['uid'])
        assigned.add(link['uid'])
    groups = []
    for record in registry:
        source = entries[record['anchor']]
        if record.get('rawReviewSignature') and record['rawReviewSignature'] != source['rawReviewSignature']:
            raise ValueError('Reviewed anchor changed: ' + record['code'])
        group = old.get(record['code'], {**record, 'originalStem': source['rawStem'],
            'originalOptions': [{'label': o['label'], 'text': o['text']} for o in source['options']],
            'status': 'under-review', 'verification': 'unverified'})
        group.update({'rawReviewSignature': source['rawReviewSignature'], 'sourceSha256': source['sourceSha256'],
            'members': members[record['code']], 'publicationApproved': False,
            'releaseGate': 'blocked; complete source variants, clinical/editorial review, image permission, and hash-bound publication approval'})
        if record['code'] in skipped:
            decision = skipped[record['code']]
            if decision.get('rawReviewSignature') != source['rawReviewSignature']:
                raise ValueError('User decision source changed: ' + record['code'])
            group.update({'status': 'user-skipped', 'verification': 'ambiguous',
                'releaseGate': 'blocked by explicit user decision; do not revive through duplicates'})
        groups.append(group)
    clinical.update({'groups': groups, 'updatedAt': datetime.now(timezone.utc).isoformat(),
        'scope': 'Registered review targets, not a final unique bank. Canonical verification does not clear unreviewed variants, images or publication.'})
    write(BASE / 'clinical-review.json', clinical)
    coverage = []
    for file in ledger['files']:
        items = [e for e in entries.values() if e['sourceFile'] == file['file']]
        coverage.append({**file, 'includingSupplementalRegions': len(items),
            'linkedOccurrences': sum(e['uid'] in assigned for e in items),
            'supersededEnvelopes': sum(bool(e.get('supersededBy')) for e in items),
            'notLinked': sum(e['uid'] not in assigned for e in items),
            'warning': 'Occurrence/annotation counts are not unique or publishable question counts.'})
    write(BASE / 'question-coverage.json', {'sourceFingerprint': ledger['sourceFingerprint'],
        'updatedAt': clinical['updatedAt'], 'files': coverage,
        'registeredTargets': len(groups), 'canonicalReviewStatuses': dict(Counter(g['status'] for g in groups)),
        'linkedOccurrences': len(assigned), 'unlinkedOccurrences': len(entries) - len(assigned),
        'publicationApproved': False, 'catalogChanged': False,
        'clinicalInputSha256': digest((BASE / 'clinical-review.json').read_bytes())})
    print({'registeredReviewTargets': len(groups), 'clinicalStatuses': dict(Counter(g['status'] for g in groups)),
        'linkedOccurrences': len(assigned), 'unlinkedOccurrences': len(entries) - len(assigned)})


if __name__ == '__main__':
    sys.stdout.reconfigure(encoding='utf-8')
    main()
