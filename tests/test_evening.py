import unittest
from datetime import datetime,timedelta,timezone
from zoneinfo import ZoneInfo
from tibber_local.evening import simulate_evening


def history(start='2025-01-03T00:00:00+01:00',hours=240):
    start=datetime.fromisoformat(start).astimezone(timezone.utc)
    c=[];p=[]
    for i in range(hours):
        t=start+timedelta(hours=i);local=t.astimezone(ZoneInfo('Europe/Berlin'))
        q=3 if local.hour==20 else 1
        price=(.05 if local.weekday()>=5 else .1) if 11<=local.hour<17 else .4
        c.append({'from':t.isoformat(),'to':(t+timedelta(hours=1)).isoformat(),'consumption':q,'cost':q*price,'currency':'EUR'})
        p.append({'startsAt':t.isoformat(),'total':price,'currency':'EUR'})
    return c,p


class EveningTests(unittest.TestCase):
    def run_model(self,c,p,**kw):
        return simulate_evening(c,p,'Europe/Berlin',through='2025-12-31',**kw)

    def test_share_and_cost_reconciliation(self):
        c,p=history();r=self.run_model(c,p,fraction=.5)
        self.assertEqual(r['eligible_days'],10)
        a=r['scenarios'][1]
        self.assertAlmostEqual(a['candidate_kwh'],10)
        self.assertAlmostEqual(a['shifted_kwh'],10)
        self.assertAlmostEqual(a['saving'],3.2)
        self.assertAlmostEqual(a['original_cost']-a['modeled_cost'],a['saving'])
        self.assertAlmostEqual(sum(d['source_cost']-d['target_cost'] for d in a['daily']),a['saving'])
        full=self.run_model(c,p,fraction=1)['scenarios'][1]
        self.assertAlmostEqual(full['saving'],a['saving']*2)
        self.assertEqual(self.run_model(c,p,fraction=0)['scenarios'][1]['saving'],0)

    def test_weekend_filter_keeps_previous_month_targets(self):
        c,p=history('2025-08-30T00:00:00+02:00',96)
        r=self.run_model(c,p,year='2025',month='09',daytype='weekday')
        self.assertEqual(r['eligible_days'],2)
        s=r['scenarios'][2]
        self.assertEqual(s['unavailable_target_days'],0)
        self.assertAlmostEqual(s['saving'],.7)

    def test_missing_source_day_and_previous_weekend(self):
        c,p=history();c[20]['consumption']=None
        r=self.run_model(c,p)
        self.assertEqual(r['excluded_days'],1)
        self.assertEqual(r['eligible_days'],9)
        c,p=history()
        self.assertEqual(self.run_model(c,p)['scenarios'][2]['unavailable_target_days'],1)

    def test_cutoff_and_empty_selection(self):
        c,p=history()
        r=simulate_evening(c,p,'Europe/Berlin',through='2025-01-05')
        self.assertEqual(r['eligible_days'],3)
        r=self.run_model(c,p,month='02')
        self.assertEqual(r['eligible_days'],0)
        self.assertIsNone(r['scenarios'][0]['saving'])
        for fraction in (-1,2,float('nan')):
            with self.assertRaises(ValueError):self.run_model(c,p,fraction=fraction)
        with self.assertRaises(ValueError):simulate_evening(c,p,'Europe/Berlin')

    def test_no_move_to_more_expensive_window(self):
        c,p=history()
        for v in p:
            hour=datetime.fromisoformat(v['startsAt']).astimezone(ZoneInfo('Europe/Berlin')).hour
            v['total']=.9 if 11<=hour<17 else -.1
        r=self.run_model(c,p)
        self.assertTrue(all(s['saving']==0 and s['shifted_kwh']==0 for s in r['scenarios']))

    def test_dst_complete_physical_days(self):
        for start,count in [('2025-03-30T00:00:00+01:00',23),('2025-10-26T00:00:00+02:00',25)]:
            c,p=history(start,count);r=self.run_model(c,p)
            self.assertEqual(r['eligible_days'],1)
            self.assertAlmostEqual(r['scenarios'][1]['candidate_kwh'],1)
