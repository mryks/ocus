"""Private duplicate suggestions, never scientific decisions or accepted fuzzy merges."""
from collections import defaultdict
import re
import sys
import unicodedata
from index_module_materials import ROOT, read, write

BASE=ROOT/'content/private/pedo-uam'


def cleaned(stem):
    stem=unicodedata.normalize('NFKC',stem).replace('⁄','/')
    stem=re.sub(r'\((?:dok|drg|dokter)\b[^)]*\)','',stem,flags=re.I)
    stem=re.sub(r'\bDOBEL\s*\d*','',stem,flags=re.I)
    # Drop lecture labels/rationale after the completed question, while keeping
    # raw lines untouched in the occurrence ledger.
    if '?' in stem:stem=stem.split('?',1)[0]+'?'
    stem=re.split(r'\bRahang Atas\b|\bIndirect\s*(?:→|->)|\bPulp Capping\s*(?:→|->)',stem,flags=re.I)[0]
    return stem.strip()


def normal(stem):
    return re.sub('[^a-z0-9]','',cleaned(stem).lower())


def grams(s):return {s[i:i+5] for i in range(max(0,len(s)-4))}


def target(stem):
    stem=cleaned(stem)
    matches=list(re.finditer(r'\b(?:apakah|bagaimanakah|manakah|termasuk|apa yang|apa diagnosis|apakah diagnosis)\b',stem,re.I))
    return normal(stem[matches[-1].start():] if matches else stem)


def similarity(a,b):
    return 2*len(a&b)/(len(a)+len(b)) if a and b else 0


def main():
    ledger=read(BASE/'provisional-ledger.json');entries=ledger['entries'];by={e['uid']:e for e in entries}
    registry=read(BASE/'review-registry.json')['records']
    links_path=BASE/'accepted-target-links.json'
    links=read(links_path if links_path.exists() else BASE/'accepted-core-links.json')['links']
    assigned={l['uid']:l['code'] for l in links}
    core=[]
    for r in registry:
        e=by[r['anchor']];s=normal(e['rawStem']);core.append((r,grams(s),grams(target(e['rawStem']))))
    suggestions=[];unmatched=[]
    for e in entries:
        if e['uid'] in assigned:continue
        s=normal(e['rawStem']);sg=grams(s);tg=grams(target(e['rawStem']))
        if len(s)<12:
            unmatched.append(e);continue
        scored=[]
        for r,cg,ct in core:
            whole=similarity(sg,cg);tail=similarity(tg,ct)
            scored.append((.7*whole+.3*tail,whole,tail,r))
        score,whole,tail,r=max(scored,key=lambda p:p[0])
        if score>=.72:
            anchor=by[r['anchor']]
            numbers=lambda text:sorted(re.findall(r'\d+(?:[.,/]\d+)?',cleaned(text)))
            suggestions.append({'uid':e['uid'],'suggestedCode':r['code'],'score':round(score,3),
                'wholeScore':round(whole,3),'targetScore':round(tail,3),'numericTokensEqual':numbers(e['rawStem'])==numbers(anchor['rawStem']),
                'sourceFile':e['sourceFile'],'pages':e['pages'],'originalNumber':e['originalNumber'],
                'stem':cleaned(e['rawStem']),'target':target(e['rawStem']),
                'canonicalStem':cleaned(anchor['rawStem']),'status':'suggestion-not-accepted'})
        else:unmatched.append(e)
    exact=defaultdict(list)
    for e in unmatched:
        # Context-dependent prompts and image questions cannot be deduplicated
        # from their question text alone. Keep distinct occurrences for review.
        stem=cleaned(e['rawStem'])
        contextual=bool(re.search(r'kasus (?:di ?atas|ini|tersebut)|pasien (?:tersebut|ini)|pada gambar|tang berikut|gambar berikut',stem,re.I))
        key=normal(stem)
        if contextual and not re.match(r'(?:Seorang|Anak|Pasien).*\b(?:usia|berusia|umur|tahun)\b',stem,re.I):key=e['uid']
        exact[key].append(e)
    write(BASE/'semantic-match-suggestions.json',{'sourceFingerprint':ledger['sourceFingerprint'],'suggestions':suggestions,
        'unmatchedExactTextGroups':[{'representative':group[0]['uid'],'members':[e['uid'] for e in group]} for group in exact.values()],
        'warning':'Fuzzy suggestions are not accepted merges. Numeric/target checks and full option/key context remain mandatory.'})
    (BASE/'unmatched-compact.txt').write_text('\n\n'.join(e['uid']+' | '+e['sourceFile']+' | p'+str(e['firstPage'])+' | '+str(len(group))+' occurrences\n'+cleaned(e['rawStem'])+'\n'+' | '.join(o['label']+':'+o['text'] for o in e['options']) for group in exact.values() for e in [group[0]]),encoding='utf-8')
    print({'acceptedCoreLinks':len(assigned),'suggestions':len(suggestions),'unmatchedOccurrences':len(unmatched),'unmatchedExactTextGroups':len(exact)})


if __name__=='__main__':
    sys.stdout.reconfigure(encoding='utf-8');main()
