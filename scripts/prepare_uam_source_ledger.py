"""Provisional Pedo UAM occurrence parser. No automatic clinical/key decisions.

Preserves line/page evidence and exact-match suggestions. Human review must
reconcile segmentation, marker conflicts, semantic duplicates and scientific keys.
"""
import json
import re
import sys
import unicodedata
from collections import Counter, defaultdict
from pathlib import Path
from index_module_materials import ROOT, read, write, digest

BASE=ROOT/'content/private/pedo-uam'


def raw_review_signature(entry):
    payload = {'uid': entry['uid'], 'sourceSha256': entry['sourceSha256'],
               'stem': entry['rawStem'],
               'options': [{'label': o['label'], 'text': o['text']} for o in entry['options']]}
    return digest(json.dumps(payload, ensure_ascii=False, sort_keys=True, separators=(',', ':')).encode())


def norm(text):
    text=unicodedata.normalize('NFKC',text).lower()
    return re.sub(r'[^a-z0-9]+','',text)


def parse(file, geometry):
    entries=[]; current=None; option=None; section=1; sequence=0; lastnum=0
    preamble=[]; lastpage=0; lastbottom=0
    unnumbered=file['key'] in ('52770411d1d38474','f4929df389f3f9ce')
    for page in geometry['pages']:
        pn=page['page']
        for line in page['lines']:
            text=line['text'].strip()
            if not text: continue
            loc={'page':pn,'text':text,'box':[round(line[k],2) for k in ('x0','top','x1','bottom')],
                 **{k:line[k] for k in ('yellowText','yellowChars','totalChars','boldChars')}}
            # Keep headings/footers apart from stem/options. Their coordinates
            # remain available in geometry even when they are not question text.
            if re.match(r'^(?:UAM|UTM|GSM|ANGKATAN|PARALEL|PAR\s*\d|SOAL\s*$|Jawaban:|https?://)',text,re.I):
                preamble.append(loc); continue
            if re.fullmatch(r'\d{1,3}',text) and (line['top']>page['height']-60 or line['top']<40): continue
            number=re.match(r'^[‰•#]?\s*(\d{1,3})\s*[.)](?!\d)\s*(.*)',text)
            # A wrapped tooth/reference number is not a new question. Keep the
            # complete scenario instead of inventing a question numbered 75.
            if number and current and not current['options'] and current['stemLines']:
                preceding=current['stemLines'][-1]['text']
                if pn==lastpage and line['top']-lastbottom<8 and re.search(r'\b(?:dan|gigi|regio|nomor)\s*$',preceding,re.I):
                    number=None
            label=re.match(r'^[*Xx]?\s*([a-eA-E])\s*[.)]\s*(.*)',text)
            new_unnum=unnumbered and not label and ((option and option['label']=='E' and
                        ((pn==lastpage and line['top']-lastbottom>6) or
                         re.match(r'^(Seorang|Keberhasilan|Pada perawatan|Tindakan|Apakah|Anak|Bagaimana|Syarat|Indikasi|Yang|Bahan|Keadaan|Tujuan)',text,re.I)))
                        or (current is None and not label))
            if number and line['x0']<170:
                n=int(number[1])
                if n<=lastnum: section+=1
                lastnum=n; sequence+=1
                current={'uid':file['key']+f'-s{section}-n{n}-o{sequence}','sourceFile':file['file'],
                         'sourceSha256':file['sha256'],'sourceRelativePath':file['relativePath'],
                         'sectionOrdinal':section,'originalNumber':str(n),'firstPage':pn,'pages':[pn],
                         'stemLines':[{**loc,'text':number[2]}],'options':[],'rawLines':[loc],
                         'status':'provisional-unreviewed','verification':'unverified'}
                entries.append(current); option=None
            elif new_unnum:
                sequence+=1
                current={'uid':file['key']+f'-unnumbered-o{sequence}','sourceFile':file['file'],
                         'sourceSha256':file['sha256'],'sourceRelativePath':file['relativePath'],
                         'sectionOrdinal':1,'originalNumber':f'unnumbered-{sequence}','firstPage':pn,'pages':[pn],
                         'stemLines':[loc],'options':[],'rawLines':[loc],'status':'provisional-unreviewed','verification':'unverified'}
                entries.append(current); option=None
            elif current:
                if pn not in current['pages']: current['pages'].append(pn)
                current['rawLines'].append(loc)
                if label:
                    option={'label':label[1].upper(),'lines':[{**loc,'text':label[2]}]}; current['options'].append(option)
                elif option: option['lines'].append(loc)
                else: current['stemLines'].append(loc)
            else: preamble.append(loc)
            lastpage=pn; lastbottom=line['bottom']
    for e in entries:
        e['rawStem']=' '.join(l['text'] for l in e['stemLines'])
        for opt in e['options']:
            opt['text']=' '.join(l['text'] for l in opt['lines'])
            opt['yellowChars']=sum(l['yellowChars'] for l in opt['lines'])
            opt['boldChars']=sum(l['boldChars'] for l in opt['lines'])
            opt['totalChars']=sum(l['totalChars'] for l in opt['lines'])
        e['yellowCandidates']=[o['label'] for o in e['options'] if o['yellowChars']>0]
        e['boldCandidates']=[o['label'] for o in e['options'] if o['totalChars']>4 and o['boldChars']/o['totalChars']>.8]
        e['exactStemSignature']=digest(norm(e['rawStem']).encode())
        e['exactStemOptionsSignature']=digest((norm(e['rawStem'])+'|'+ '|'.join(sorted(norm(o['text']) for o in e['options']))).encode())
        # Normalized signatures above are search hints, never sufficient to bind
        # a clinical decision: they deliberately omit punctuation and +/-.
        e['rawReviewSignature']=raw_review_signature(e)
        e['structuralFlags']=[]
        if len(e['options'])<2:e['structuralFlags'].append('no-complete-option-set')
        if len({o['label'] for o in e['options']})!=len(e['options']):e['structuralFlags'].append('repeated-option-labels-or-segmentation')
        labels = [o['label'] for o in e['options']]
        if labels and labels != list('ABCDE'[:len(labels)]):
            # A drawn mark can hide an option prefix and move its highlight to
            # the preceding option. Flag it without changing reviewed text/IDs.
            e['structuralFlags'].append('option-label-gap-or-order-needs-visual-review')
        if re.search(r'(gambar|foto|berikut ini|di bawah)',e['rawStem'],re.I):e['structuralFlags'].append('check-visual-context')
    return entries,preamble


def main():
    manifest=read(BASE/'manifest.json'); entries=[]; summaries=[]
    indexed=read(BASE/'question-source-index.json') if (BASE/'question-source-index.json').exists() else {'documents':[]}
    by_path={d['relativePath']:d for d in indexed['documents']}
    for f in [f for f in manifest['files'] if f['role']=='soal']:
        folder=BASE/'questions'/(f['key']+'-'+f['sha256'][:16])
        prior=by_path.get(f['relativePath'])
        assert prior is None or prior['sha256']==f['sha256'], 'Refresh question evidence before parsing changed sources'
        geo=ROOT/prior['geometry'] if prior else folder/'geometry.json'
        if not geo.exists(): continue
        result,preamble=parse(f,read(geo)); entries+=result
        write(folder/'provisional-occurrences.json',{'parser':'uam-provisional-v2','sourceSha256':f['sha256'],'entries':result,'preamble':preamble})
        summaries.append({'file':f['file'],'pages':f['pages'],'parserOccurrences':len(result),'key':f['key']})
    # Human-selected regions recover unnumbered quiz blocks and recall notes
    # which the provisional numbered parser cannot safely separate. Old UIDs
    # remain intact for the audit trail; merged envelopes are superseded only.
    supplement_path = BASE / 'source-supplements.json'
    if supplement_path.exists():
        supplements = read(supplement_path)
        source_hashes = {f['sha256'] for f in manifest['files'] if f['role'] == 'soal'}
        by_uid = {e['uid']: e for e in entries}
        for extra in supplements['entries']:
            assert extra['sourceSha256'] in source_hashes, 'Refresh changed supplemental source region'
            assert extra['uid'] not in by_uid, 'Duplicate supplemental UID'
            assert extra['rawReviewSignature'] == raw_review_signature(extra)
            entries.append(extra)
            by_uid[extra['uid']] = extra
        for parent in supplements.get('supersededEnvelopes', []):
            by_uid[parent['uid']]['supersededBy'] = parent['children']
            by_uid[parent['uid']]['status'] = 'superseded-parser-envelope-preserved-for-audit'
    exact=defaultdict(list)
    for e in entries:exact[e['exactStemOptionsSignature']].append(e['uid'])
    write(BASE/'provisional-ledger.json',{'schemaVersion':1,'sourceFingerprint':manifest['sourceFingerprint'],'status':'unreviewed-parser-output-not-question-count','files':summaries,'entries':entries})
    write(BASE/'provisional-duplicate-suggestions.json',{'type':'exact-normalized-text-and-options-only','groups':[{'signature':k,'members':v} for k,v in exact.items() if len(v)>1],'warning':'No fuzzy matches are accepted automatically; no keys or approvals are inferred.'})
    (BASE/'provisional-compact.txt').write_text('\n\n'.join(e['uid']+f" | p{e['firstPage']} | Y:{','.join(e['yellowCandidates'])} B:{','.join(e['boldCandidates'])}\n"+e['rawStem']+'\n'+'\n'.join(o['label']+'. '+o['text'] for o in e['options']) for e in entries),encoding='utf-8')
    print(json.dumps({'indexedFiles':len(summaries),'parserOccurrences':len(entries),'exactTextGroups':len(exact),'files':summaries},ensure_ascii=False))


if __name__=='__main__':
    sys.stdout.reconfigure(encoding='utf-8'); main()
