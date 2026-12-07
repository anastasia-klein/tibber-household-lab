"""Conditional evening-excess scenarios on saved hourly subscription quotes."""
from collections import defaultdict
from datetime import date, datetime, timedelta, timezone
from statistics import median
from zoneinfo import ZoneInfo
from .analysis import normalize, number


def simulate_evening(consumption, prices, zone_name, year='all', month='all',
                     daytype='all', fraction=.5, window='20', through=None):
    if not number(fraction) or not 0 <= fraction <= 1:
        raise ValueError('Movable share must be between zero and one.')
    if window not in ('20', 'evening') or daytype not in ('all', 'weekday', 'weekend'):
        raise ValueError('Unsupported source window or day filter.')
    if year != 'all' and (not year.isdigit() or len(year) != 4):
        raise ValueError('Choose a valid year.')
    if month != 'all' and month not in {f'{i:02}' for i in range(1,13)}:
        raise ValueError('Choose a valid month.')
    if not through:
        raise ValueError('Choose the last trusted consumption date before estimating savings.')
    cutoff = date.fromisoformat(through)
    zone = ZoneInfo(zone_name)
    rows, _ = normalize(consumption, prices)
    days = defaultdict(list)
    for r in rows:
        local = r['utc'].astimezone(zone)
        if local.date() <= cutoff:
            r['hour'] = local.hour
            days[local.date()].append(r)
    selected = sorted(d for d in days if (year == 'all' or str(d.year) == year)
                      and (month == 'all' or f'{d.month:02}' == month)
                      and (daytype == 'all' or (d.weekday() >= 5) == (daytype == 'weekend')))
    complete = {}
    for d, rr in days.items():
        start = datetime.combine(d, datetime.min.time(), zone).astimezone(timezone.utc)
        end = datetime.combine(d+timedelta(days=1), datetime.min.time(), zone).astimezone(timezone.utc)
        expected = {start+timedelta(hours=i) for i in range(int((end-start).total_seconds()/3600))}
        if {r['utc'] for r in rr} == expected and all(number(r['kwh']) and number(r['price']) for r in rr):
            complete[d] = rr
    def windows(d):
        if d not in complete:
            return []
        byhour = {r['hour']: r for r in complete[d]}
        return [(d,h,(byhour[h]['price']+byhour[h+1]['price'])/2) for h in range(11,16)]
    source_hours = [20] if window == '20' else list(range(18,23))
    valid = [d for d in selected if d in complete]
    scenarios = []
    for mode in ('fixed', 'daytime', 'weekend'):
        daily = []; added = defaultdict(float)
        for d in valid:
            rr = complete[d]
            floor = median(r['kwh'] for r in rr if 10 <= r['hour'] < 18)
            if mode == 'fixed':
                choices = [w for w in windows(d) if w[1] == 13]
            elif mode == 'daytime' or d.weekday() >= 5:
                choices = windows(d)
            else:
                sunday = d-timedelta(days=d.weekday()+1)
                choices = windows(sunday-timedelta(days=1))+windows(sunday)
            dst = min(choices, key=lambda w:w[2]) if choices else None
            candidate = shifted = saving = source_cost = target_cost = 0.
            for row in rr:
                if row['hour'] not in source_hours:
                    continue
                q = max(0, row['kwh']-floor)*fraction
                candidate += q
                if not dst or not q or dst[2] >= row['price']:
                    continue
                shifted += q; source_cost += q*row['price']; target_cost += q*dst[2]
                saving += q*(row['price']-dst[2])
                for h in (dst[1], dst[1]+1):
                    added[(dst[0],h)] += q/2
            daily.append({'day':d.isoformat(), 'candidate_kwh':candidate, 'shifted_kwh':shifted,
                          'saving':saving, 'source_cost':source_cost, 'target_cost':target_cost,
                          'target_available':dst is not None})
        monthly = defaultdict(lambda:dict(candidate_kwh=0.,shifted_kwh=0.,saving=0.))
        for item in daily:
            for key in ('candidate_kwh', 'shifted_kwh', 'saving'):
                monthly[item['day'][:7]][key] += item[key]
        total = sum(v['saving'] for v in daily) if daily else None
        original = sum(r['kwh']*r['price'] for d in valid for r in complete[d]) if valid else None
        scenarios.append({'mode':mode, 'saving':total, 'candidate_kwh':sum(v['candidate_kwh'] for v in daily),
                          'shifted_kwh':sum(v['shifted_kwh'] for v in daily),
                          'unavailable_target_days':sum(not v['target_available'] for v in daily),
                          'max_added_target_hour_kwh':max(added.values(),default=0),
                          'original_cost':original, 'modeled_cost':original-total if valid else None,
                          'daily':daily, 'monthly':[{'month':m,**v} for m,v in sorted(monthly.items())]})
    return {'through':cutoff.isoformat(), 'fraction':fraction, 'window':window,
            'selected_days':len(selected), 'eligible_days':len(valid), 'excluded_days':len(selected)-len(valid),
            'first_day':valid[0].isoformat() if valid else None, 'last_day':valid[-1].isoformat() if valid else None,
            'scenarios':scenarios}
