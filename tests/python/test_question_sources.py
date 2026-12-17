"""Nonclinical source-boundary checks; parser output remains provisional."""
from pathlib import Path
import sys
import unittest

sys.path.insert(0,str(Path(__file__).resolve().parents[2]/'scripts'))
from prepare_uam_source_ledger import parse, raw_review_signature
from reconcile_uam_groups import exact_key, reconcile


def line(text,top):
    return {'text':text,'x0':72,'x1':420,'top':top,'bottom':top+12,
            'yellowText':'','yellowChars':0,'totalChars':len(text),'boldChars':0}


class QuestionSourceTests(unittest.TestCase):
    def test_decision_signature_changes_when_test_sign_changes(self):
        common={'uid':'synthetic-1','sourceSha256':'0'*64,'options':[{'label':'A','text':'Blue'}]}
        self.assertNotEqual(raw_review_signature({**common,'rawStem':'Test (+).'}),
                            raw_review_signature({**common,'rawStem':'Test (-).'}))

    def test_duplicate_key_preserves_clinical_signs_and_decimal_values(self):
        self.assertNotEqual(exact_key('Case, test (+), length 1.5.'), exact_key('Case, test (-), length 1.5.'))
        self.assertNotEqual(exact_key('Case, length 1.5.'), exact_key('Case, length 15.'))

    def test_exact_comparison_does_not_truncate_clinical_content(self):
        self.assertNotEqual(exact_key('Case rahang atas, root mature.'), exact_key('Case rahang atas, root immature.'))
        self.assertNotEqual(exact_key('Which box? Marked (+).'), exact_key('Which box? Marked (-).'))

    def test_same_stem_different_answer_units_is_not_an_automatic_link(self):
        stem='A box has a capacity of 20 litres. What is its maximum amount?'
        entries=[{'uid':'a','rawStem':stem,'options':[{'text':'20 litres'},{'text':'40 litres'}]},
                 {'uid':'b','rawStem':stem,'options':[{'text':'2 containers'},{'text':'4 containers'}]}]
        links=reconcile(entries,[{'code':'U001'}],[{'uid':'a','code':'U001'}])
        self.assertEqual([e['uid'] for e in links],['a'])

    def test_full_option_content_can_match_when_option_order_changes(self):
        stem='A blue box is placed on a long table. Which colour is this box?'
        entries=[{'uid':'a','rawStem':stem,'options':[{'text':'Blue'},{'text':'Red'}]},
                 {'uid':'b','rawStem':stem,'options':[{'text':'Red'},{'text':'Blue'}],
                  'exactStemOptionsSignature':'synthetic','sourceSha256':'0'*64}]
        links=reconcile(entries,[{'code':'U001'}],[{'uid':'a','code':'U001'}])
        self.assertEqual({e['uid'] for e in links},{'a','b'})

    def test_context_and_image_prompts_are_not_merged_from_text_alone(self):
        entries=[{'uid':'a','rawStem':'Apakah diagnosis yang paling tepat pada pasien tersebut?', 'exactStemOptionsSignature':'one'},
                 {'uid':'b','rawStem':'Apakah diagnosis yang paling tepat pada pasien tersebut?', 'exactStemOptionsSignature':'two'}]
        links=reconcile(entries,[{'code':'U001'}],[{'uid':'a','code':'U001'}])
        self.assertEqual([e['uid'] for e in links],['a'])

    def parse_lines(self,texts):
        file={'key':'synthetic','file':'synthetic.pdf','sha256':'0'*64,'relativePath':'soal/synthetic.pdf'}
        geometry={'pages':[{'page':1,'height':792,'lines':[line(t,100+i*16) for i,t in enumerate(texts)]}]}
        return parse(file,geometry)[0]

    def test_option_annotations_and_decimal_are_not_question_boundaries(self):
        entries=self.parse_lines(['1. Which length is given?','a. Small','12.5 units','*b. Large','2. Which colour is given?','a. Red','Xb. Blue'])
        self.assertEqual(len(entries),2)
        self.assertEqual(entries[0]['options'][0]['text'],'Small 12.5 units')
        self.assertEqual([o['label'] for o in entries[1]['options']],['A','B'])

    def test_same_scenario_different_target_has_different_signature(self):
        entries=self.parse_lines(['1. A red box is large. What colour is it?','a. Red','b. Blue',
                                  '2. A red box is large. What size is it?','a. Red','b. Blue'])
        self.assertNotEqual(entries[0]['exactStemOptionsSignature'],entries[1]['exactStemOptionsSignature'])
        self.assertTrue(all(e['verification']=='unverified' for e in entries))

    def test_obscured_option_prefix_is_flagged_without_inventing_a_label(self):
        entries=self.parse_lines(['1. Which box?', 'a. Red', 'b. Blue', '&c. Green', 'd. White', 'e. Black'])
        entry=entries[0]
        self.assertEqual([o['label'] for o in entry['options']],['A','B','D','E'])
        self.assertIn('&c. Green',entry['options'][1]['text'])
        self.assertIn('option-label-gap-or-order-needs-visual-review',entry['structuralFlags'])
        self.assertEqual(entry['verification'],'unverified')

    def test_number_restart_creates_distinct_occurrences(self):
        entries=self.parse_lines(['1. Select a letter.','a. A','b. B','1. Select a number.','a. One','b. Two'])
        self.assertEqual([e['sectionOrdinal'] for e in entries],[1,2])
        self.assertNotEqual(entries[0]['uid'],entries[1]['uid'])

    def test_wrapped_reference_number_stays_inside_scenario(self):
        file={'key':'synthetic','file':'synthetic.pdf','sha256':'0'*64,'relativePath':'soal/synthetic.pdf'}
        geometry={'pages':[{'page':1,'height':792,'lines':[line('1. Pilih kotak nomor',100),
                    line('75. Warna apakah yang sesuai?',116),line('a. Merah',140),line('b. Biru',156)]}]}
        entries,_=parse(file,geometry)
        self.assertEqual(len(entries),1)
        self.assertIn('75. Warna',entries[0]['rawStem'])


if __name__=='__main__':unittest.main()
