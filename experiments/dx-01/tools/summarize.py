"""Compute observed outcomes from frozen receipts. Time comparisons use completed submissions only."""
from pathlib import Path
import json, statistics, sys

root=Path(__file__).resolve().parents[1]
dest=root/'evidence'
arms=['native','prototype','convex']
def read(path):
    return json.loads(path.read_text())
def save(path, data):
    path.write_text(json.dumps(data,indent=2,ensure_ascii=False)+'\n')
def stats(items):
    if not items:return None
    return {'median':statistics.median(items),'min':min(items),'max':max(items)}
def summarize(lab,final=False):
    rows=[]
    for i,round_ in enumerate(read(root/'protocol/rounds.json'),1):
        for id,arm in round_.items():
            t={'id':id,'round':i,'arm':arm}
            for phase in ('base','change'):
                p=lab/'scores'/'v1'/phase/(id+'.json')
                d=lab/'scores'/'diagnostics'/phase/(id+'.json')
                q=lab/'replay'/'scores'/'replay'/phase/(id+'.json')
                if not all(x.exists() for x in (p,d,q)):
                    if final:raise RuntimeError('Missing results '+id+' '+phase)
                    break
                main=read(p);diagnostics=read(d);replay=read(q)
                receipt=read(lab/'snapshots'/phase/id/'receipt.json')
                for r in [main,diagnostics,replay]:
                    assert r['arm']==arm and r['phase']==phase and r['seconds']==receipt['seconds'] and r['id']==id
                    assert not r.get('evaluatorError'),r
                checks=main['checks']
                assert len(checks)==(8 if phase=='base' else 10)
                raw=[int(j) for j,c in checks.items() if c['status']!='passed']
                issue=checks['4'].get('reason')=='enabled Add contact'
                observation=diagnostics['checks']['1'].get('observation')
                separate=(issue and observation=='separate private write confirmed')
                adjusted=[j for j in raw if j!=4 or not separate]
                elapsed=receipt['seconds']
                assert 0<=elapsed<=receipt['budget']
                assert main['score']==len(checks)-len(raw)
                assert main['complete']==(not raw and receipt['withinBudget'])
                rerun=[int(j) for j,c in replay['checks'].items() if c['status']!='passed']
                item={'seconds':elapsed,'submitted':receipt['withinBudget'],'started':main['ready'],
                      'gates':main['score'],'missed':raw,'originalPass':main['complete'],
                      'workspaceCheck':observation,'adjustedMisses':adjusted,
                      'adjustedPass':not adjusted and receipt['withinBudget'],
                      'replayMisses':rerun,'replayMatches':raw==rerun}
                if phase=='change':
                    item['newChecksPassed']=all(checks[j]['status']=='passed' for j in ['9','10'])
                    item['racePasses']=sum(v['status']=='passed' for j,v in diagnostics['checks'].items() if j!='1')
                t[phase]=item
            if 'change' in t:rows.append(t)
    report={'trials':rows,'arms':{}}
    for arm in arms:
        trials=[t for t in rows if t['arm']==arm]
        value={'n':len(trials)}
        for phase in ['base','change']:
            obs=[t[phase] for t in trials]
            value[phase]={'original':sum(e['originalPass'] for e in obs),'adjusted':sum(e['adjustedPass'] for e in obs),
                          'secondsOriginal':stats([e['seconds'] for e in obs if e['originalPass']]),
                          'secondsAdjusted':stats([e['seconds'] for e in obs if e['adjustedPass']]),
                          'reproduced':sum(e['replayMatches'] for e in obs)}
        value['maintenanceOnly']=sum(t['change']['newChecksPassed'] for t in trials)
        value['concurrency']=sum(t['change']['racePasses'] for t in trials)
        report['arms'][arm]=value
    if final:assert len(rows)==15
    if final:
        save(dest/'summary.json',report)
        blind={}
        for label,arm in zip(['K','M','R'],['convex','native','prototype']):
            group=[t for t in rows if t['arm']==arm]
            blind[label]={'summary':report['arms'][arm],
              'rounds':[{'baseSeconds':t['base']['seconds'],'changeSeconds':t['change']['seconds'],'baseMissed':t['base']['missed'],
                         'changeMissed':t['change']['missed'],'baseAdjustedMissed':t['base']['adjustedMisses'],
                         'changeAdjustedMissed':t['change']['adjustedMisses'],'racePasses':t['change']['racePasses'],
                         'baseReplayMissed':t['base']['replayMisses'],'changeReplayMissed':t['change']['replayMisses']} for t in group]}
        save(dest/'blind.json',blind)
    return report
if __name__=='__main__':
    print(json.dumps(summarize(Path(sys.argv[1]),'--final' in sys.argv)['arms'],indent=2))
