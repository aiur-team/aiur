import json, os, sys
sys.path.insert(0, '/home/everdred/code/aiur-workspaces/aiur-team/aiur/8716/analytics/lib')
from analytics.stats.analyze import analyze
base = '/home/everdred/code/aiur-workspaces/aiur-team/aiur/8716/.experiment-input/'
spec = json.load(open(base + 'spec.json'))
kinds = {'creation_to_final_merge': 'duration', 'hung_tickets': 'binary', 'no_progress_hours': 'count'}
rows = []
for g, f in (('before', 'before.r1'), ('after', 'after.r1')):
    d = json.load(open(base + f + '.json'))
    for m, v in d['metrics'].items():
        for o in v['observations']:
            rows.append({'metric': m, 'group': g, 'unit_id': o['unit_id'], 'value': o['value'],
                         'censored': o['censored'], 'attrs': o.get('attrs', {})})
spec['metrics'] = [dict(m, kind=kinds[m['ref'].split('/')[1]]) for m in spec['metrics']]
try:
    r = analyze({'rows': rows, 'experiment_id': spec['id']}, spec)
    json.dump(r, open(os.environ['TMPDIR'] + '/an/result.json', 'w'), indent=1)
    for k, v in r['metrics'].items():
        print(k, v.get('status'), v.get('summary_text'))
    print(r['overall'], r['warnings'])
except Exception as e:
    print('ERR', repr(e))
