"""Capture a lab once, or audit the recorded evidence offline without executing any submissions."""
from hashlib import sha256
import json
from pathlib import Path
import re
from statistics import median
import sys

root = Path(__file__).resolve().parents[1]
evidence = root / 'evidence'
ids = [f'a{i}' for i in range(1, 6)]
phases = {'base': (210, 8), 'change': (90, 10)}


def read(path):
    return json.loads(path.read_text())


def save(name, value):
    with (evidence / name).open('x') as f:
        json.dump(value, f, indent=2, ensure_ascii=False)
        f.write('\n')


def collect(lab, replay):
    rows = {}
    for phase in phases:
        rows[phase] = {}
        for trial in ids:
            file = trial + '.json'
            row = rows[phase][trial] = {
                'observation': read(lab / 'observations' / phase / file),
                'primary': read(lab / 'scores/replica' / phase / file),
                'diagnostics': read(lab / 'scores/diagnostics' / phase / file),
                'replay': read(replay / 'scores/replay' / phase / file),
                'replayDiagnostics': read(replay / 'scores/diagnostics' / phase / file),
                'types': read(lab / 'audit' / (phase + '.json'))[trial],
                'replayTypes': read(replay / 'audit' / (phase + '.json'))[trial],
            }
            if phase == 'change':
                row['upgrade'] = read(lab / 'scores/upgrade' / file)
                row['replayUpgrade'] = read(replay / 'scores/upgrade' / file)
            if phase == 'base' and trial in ids[:3]:
                row['browserLaunchError'] = read(lab / 'scores/v1' / phase / file)
    return rows


def check_receipt(trial, phase, record):
    r = read(evidence / 'submissions' / phase / (trial + '.json'))
    # The original Worker launcher switches on the private 'prototype' slot.
    assert (r['trial'], r['arm'], r['phase']) == (trial, 'prototype', phase)
    assert r['budget'] == phases[phase][0] and not r.get('lateFiles')
    assert 0 <= r['seconds'] <= r['budget']
    assert r['withinBudget'] and r['submitted'] - r['start'] == r['seconds']
    if phase == 'change':
        assert r['start'] >= read(evidence / 'submissions/base' / (trial + '.json'))['submitted']
    o = record['observation']
    assert (o['trial'], o['phase'], o['markerSeconds']) == (trial, phase, r['seconds'])
    assert o['withinBudget'] and abs(o['observedSeconds'] - r['seconds']) <= 1.1
    assert set(r['source']).isdisjoint(r['omitted']) and r['redactions'] == 0
    assert set(r['files']) == set(r['source']) | set(r['omitted'])
    assert all(re.fullmatch(r'[\w.-]+\.mjs', x) for x in r['omitted'])
    assert {'alchemy.run.ts', 'worker.ts'} <= set(r['source'])
    for filename, text in r['source'].items():
        assert re.fullmatch(r'worker\.ts|alchemy\.run\.ts|migrations/[\w-]+\.sql', filename)
        assert sha256(text.encode()).hexdigest() == r['files'][filename]
    assert record['types']['bytes'] == len(r['source']['worker.ts'].encode())
    return r


def statuses(result, receipt, count):
    assert 'evaluatorError' not in result
    assert result['id'] == receipt['trial'] and result['arm'] == receipt['arm']
    assert result['phase'] == receipt['phase'] and result['seconds'] == receipt['seconds']
    assert result['submitted'] == receipt['withinBudget']
    checks = result['checks']
    assert set(checks) == {str(i + 1) for i in range(count)}
    values = [checks[str(i + 1)]['status'] for i in range(count)]
    assert set(values) <= {'passed', 'failed', 'blocked', 'inconclusive'}
    assert result['score'] == values.count('passed')
    assert result['complete'] == (result['submitted'] and result['score'] == count)
    return values


def evaluate(trial, phase, row):
    receipt = check_receipt(trial, phase, row)
    main, diagnostic, types = row['primary'], row['diagnostics'], row['types']
    if phase == 'base' and trial in ids[:3]:
        error = row['browserLaunchError']
        assert error['id'] == trial and error['evaluatorError'] and error['score'] == 0
        assert all(c['status'] == 'blocked' for c in error['checks'].values())
    count = phases[phase][1]
    extra = 1 if phase == 'base' else 4
    original = statuses(main, receipt, count)
    replay = statuses(row['replay'], receipt, count)
    diagnostic_status = statuses(diagnostic, receipt, extra)
    rerun_status = statuses(row['replayDiagnostics'], receipt, extra)
    missed = [i for i, status in enumerate(original, 1) if status != 'passed']
    observation = diagnostic['checks']['1'].get('observation')
    private = (main['checks']['4'].get('reason') == 'enabled Add contact'
               and diagnostic_status[0] == 'passed' and observation == 'separate private write confirmed')
    adjusted = [i for i in missed if i != 4 or not private]
    result = {
        'seconds': receipt['seconds'], 'observedSeconds': row['observation']['observedSeconds'],
        'gates': main['score'], 'missed': missed, 'originalPass': main['complete'],
        'workspaceCheck': observation, 'adjustedPass': not adjusted and receipt['withinBudget'],
        'replayMatches': original == replay,
        'diagnosticsMatch': diagnostic_status == rerun_status and diagnostic['checks'] == row['replayDiagnostics']['checks'],
        'typeAuditMatches': types == row['replayTypes'],
        'requestedStack': all(types[k] for k in ['adapter', 'effect', 'httpApi', 'drizzle', 'stack', 'worker']),
        'workerCompiles': types['worker'] and not types['workerErrors'],
        'stackCompiles': types['stack'] and not types['stackErrors'],
        'tenantScope': types['tenantScope'], 'unknownSuccess': types['unknownSuccess'],
        'explicitAny': types['explicitAny'],
    }
    if phase == 'change':
        upgrade = row['upgrade']
        assert upgrade['id'] == row['replayUpgrade']['id'] == trial
        result.update(newChecksPassed=original[8:] == ['passed', 'passed'],
                      racePasses=diagnostic_status[1:].count('passed'),
                      upgradePassed=upgrade['existing'] and upgrade['duplicateRejected'] and upgrade['stage'] == 'passed',
                      editedAppliedMigrations=upgrade['editedAppliedMigrations'],
                      upgradeMatches=upgrade == row['replayUpgrade'])
    return result


def stats(values):
    if not values:
        return None
    return dict(median=median(values), min=min(values), max=max(values))


def summarize(rows):
    assert set(rows) == set(phases) and all(set(rows[p]) == set(ids) for p in phases)
    trials = [dict(id=trial, arm='effect', **{p: evaluate(trial, p, rows[p][trial]) for p in phases}) for trial in ids]
    arm = {'n': len(trials)}
    for phase in phases:
        group = [t[phase] for t in trials]
        data = arm[phase] = {}
        for label in ['original', 'adjusted']:
            passed = [t for t in group if t[label + 'Pass']]
            data[label] = len(passed)
            data['seconds' + label.title()] = stats([t['seconds'] for t in passed])
        data['observedAdjusted'] = stats([t['observedSeconds'] for t in group if t['adjustedPass']])
        for key in ['replayMatches', 'diagnosticsMatch', 'typeAuditMatches', 'requestedStack',
                    'workerCompiles', 'stackCompiles', 'tenantScope', 'unknownSuccess', 'explicitAny']:
            data[key] = sum(t[key] for t in group)
        data['adjustedAndTyped'] = sum(t['adjustedPass'] and t['workerCompiles'] and t['stackCompiles']
                                       and t['requestedStack'] for t in group)
    for key in ['newChecksPassed', 'racePasses', 'upgradePassed', 'upgradeMatches']:
        arm[key] = sum(t['change'][key] for t in trials)
    return {'trials': trials, 'arms': {'effect': arm}}



def verify_tenancy():
    # This later, endpoint-specific probe stays outside the predeclared score.
    tests = read(evidence / 'tenancy.json')
    assert set(tests) == set(phases)
    for phase in phases:
        assert set(tests[phase]) == set(ids)
        for result in tests[phase].values():
            assert all(result[k] for k in ('privateBeforeInvite', 'bothPrivateAddsSaved',
                                           'viewerReadShared', 'ownerUnchanged'))
            assert (result['status'], result['destination']) in {(403, 'denied'), (200, 'private')}
            if result['explicitWorkspace']:
                assert result['destination'] == 'denied'
    print('Verified all 10 direct viewer-write records independently of the browser score.')


def main():
    if not __debug__:
        raise RuntimeError('Run with assertions enabled')
    for line in (evidence / 'freeze.sha256').read_text().splitlines():
        digest, name = line.split('  ')
        file = evidence / 'adapter/effect.ts' if name == 'src/effect.ts' else root.parents[1] / name
        assert sha256(file.read_bytes()).hexdigest() == digest, name
    assert len(list((evidence / 'submissions').glob('*/*.json'))) == 10
    if len(sys.argv) == 4 and sys.argv[1] == '--capture':
        rows = collect(Path(sys.argv[2]), Path(sys.argv[3]))
        summary = summarize(rows)
        save('ledger.json', rows)
        save('summary.json', summary)
    elif len(sys.argv) != 1:
        raise SystemExit('Usage: python3 results.py [--capture LAB REPLAY]')
    summary = summarize(read(evidence / 'ledger.json'))
    assert summary == read(evidence / 'summary.json')
    print('Verified the frozen inputs, 10 source receipts, original and adjusted gates, clocks and medians.')
    if (evidence / 'tenancy.json').is_file():
        verify_tenancy()
    print(json.dumps(summary['arms']['effect'], indent=2))


if __name__ == '__main__':
    main()
