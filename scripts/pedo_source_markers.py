"""Read-only handwritten marker evidence for the current long Pedo source.

These are candidates, not approved or clinically verified keys. Source circles,
notes and underlines must be compared with visual renders and counterpart files.
"""
import json
import re
from pathlib import Path
import pdfplumber

ROOT=Path(__file__).resolve().parents[1]
BASE=ROOT/'content/private/pedo-utm'
source=ROOT/'modul/Pedo utm/soal/-------.pdf'
cache=BASE/'dashes-marker-pages.json'
if cache.exists():pages=json.loads(cache.read_text(encoding='utf-8'))
else:
    pages=[]
    with pdfplumber.open(source) as pdf:
        for pn,p in enumerate(pdf.pages,1):
            lines=[{k:line[k] for k in ['text','x0','top','x1','bottom']} for line in p.extract_text_lines(x_tolerance=1)]
            curves=[{k:c[k] for k in ['x0','x1','top','bottom','height','width']} for c in p.curves if isinstance(c.get('stroking_color'),(tuple,list)) and len(c['stroking_color'])==3 and c['stroking_color'][2]>.65 and c['stroking_color'][0]<.4]
            pages.append({'page':pn,'lines':lines,'curves':curves})
    cache.write_text(json.dumps(pages,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')

records=[];current=None;option=None;lastnum=0
for page in pages:
    pn=page['page']
    if pn in [1,29,41]:
        section='UTM6519 utama' if pn==1 else 'UTM6519 Par1' if pn==29 else 'UTM6519 Par2'
        current=None;option=None;lastnum=0
    for line in page['lines']:
        text=line['text'].strip()
        blank_sequence=re.fullmatch(r'(?:\d{1,2}\s*\.\s*){2,}',text)
        if blank_sequence:
            for num in re.findall(r'\d+',text):
                n=int(num)
                if n>lastnum:
                    records.append({'section':section,'originalNumber':num,'pages':[pn],'stemLines':[],'options':[],'blueCandidates':[],'placeholder':True});lastnum=n
            current=None;option=None;continue
        start=re.match(r'^(\d{1,2})\s*[.)]\s*(.*)',text)
        embedded=pn==37 and start and int(start[1])==8 and start[2].startswith('Seorang')
        if start and (int(start[1])>lastnum or embedded) and line['x0']<110:
            n=int(start[1]);sec=section+' (sisipan)' if embedded else section
            current={'section':sec,'originalNumber':str(n),'pages':[pn],'stemLines':[start[2]],'options':[],'blueCandidates':[]}
            records.append(current)
            if not embedded:lastnum=n
            option=None;continue
        if current is None:continue
        if pn not in current['pages']:current['pages'].append(pn)
        label=re.match(r'^([a-eA-E])[.)]\s*(.*)',text)
        if label and line['x0']<130:
            option={'label':label[1].upper(),'lines':[label[2]],'page':pn,'box':[line[k] for k in ['x0','top','x1','bottom']],'blueCurveBoxes':[]}
            current['options'].append(option)
            ax=line['x0']+3;ay=(line['top']+line['bottom'])/2
            for curve in page['curves']:
                if 4<curve['height']<38 and 5<curve['width']<300 and curve['x0']-4<=ax<=curve['x1']+4 and curve['top']-3<=ay<=curve['bottom']+3:
                    option['blueCurveBoxes'].append([round(curve[k],2) for k in ['x0','top','x1','bottom']])
            if option['blueCurveBoxes']:current['blueCandidates'].append(option['label'])
        elif option:option['lines'].append(text)
        else:current['stemLines'].append(text)
for record in records:
    record['rawStem']=' '.join(record['stemLines']);record['blueCandidates']=sorted(set(record['blueCandidates']))
    record['rawOptions']=[{'label':o['label'],'text':' '.join(o['lines'])} for o in record['options']]
result={'source':source.name,'status':'provisional-marker-evidence-not-verification','records':records,'limitations':'Some option lines are inline or missing. Marker candidate shapes may include notes. Placeholder counts are not usable-question counts. Root must reconcile all scientific/key conflicts.'}
(BASE/'dashes-provisional.json').write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
from collections import Counter
print(json.dumps({'records':len(records),'sections':dict(Counter(r['section'] for r in records)),'multipleMarkerRecords':[(r['section'],r['originalNumber'],r['blueCandidates']) for r in records if len(r['blueCandidates'])>1]},ensure_ascii=False))
