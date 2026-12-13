import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempDisposableSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { loadRun, validate, here, sha } from './verify.mjs';
import { decide, discover } from './planner.mjs';

const {record,captures}=loadRun();
const copy=()=>structuredClone(record);
const image=n=>captures[n];

test('the downloadable demo matches the verified recording and the current renderer', t => {
  const out = mkdtempDisposableSync(resolve(tmpdir(), 'forkcast-replay-'));
  t.after(() => out.remove());
  execFileSync(process.execPath, [resolve(here, 'replay.mjs'), '--out', out.path]);
  const filename = 'Forkcast-Upgrade-EN.html';
  const built = readFileSync(resolve(out.path, filename));
  const bundled = readFileSync(resolve(here, '../../demo', filename));
  assert.equal(sha(bundled), sha(built), 'Rebuild the demo with npm run woo:replay -- --out demo');
});

test('four isolated sandboxes, three sibling trials and a healthy re-tested source',()=>{
  assert.equal(validate(record,image),true);
  assert.equal(Object.keys(captures).length,9);
  assert.equal(record.results.source.plugins.woopayments.version,'7.9.2');
  assert.equal(record.decisions.latest.sourceOK,true);
  const forks=record.events.filter(e=>e.event==='fork').map(e=>e.ms);
  const done=record.events.filter(e=>e.event==='measured' && e.name.startsWith('f')).map(e=>e.ms);
  assert.ok(Math.max(...forks)<Math.min(...done));
});
test('release discovery ignores localization and test packages and never looks ahead',()=>{
  const asOf=t=>'2024-07-31T'+t+'Z';
  for (const [time,versions] of [['11:45:31',[]],['11:45:32',['8.0.0']],['16:51:19',['8.0.0']],['16:51:20',['8.0.0','8.0.1']]]) {
    assert.deepEqual(discover(record,asOf(time)).releases,versions);
  }
  assert.equal(decide(record,asOf('11:45:31')).action,'wait');
  assert.throws(()=>discover(record,asOf('24:00:00')),/outside/);
  assert.throws(()=>discover(record,'2026-12-13T00:00:00Z'),/outside/);
});
test('no 8.0.1 at noon, no fallback to a passing control',()=>{
  const d=decide(record,record.goal.earlier);
  assert.deepEqual(d.options.map(x=>x.to),['8.0.0','8.0.0']);
  assert.equal(d.action,'wait');
  assert.equal(d.selected,null);
  assert.deepEqual(d.changes,[]);
  assert.deepEqual(d.options[0].reasons,['store']);
  assert.equal(d.options[1].passes,5);
  assert.deepEqual(d.options[1].reasons,['control','paypal']);
});
test('report is derived from checks and the required plugin state',()=>{
  const d=decide(record);
  assert.deepEqual(d.options.map(o=>o.eligible),[false,false,true]);
  assert.equal(d.changes.length,1);
  assert.deepEqual([d.changes[0].from,d.changes[0].to],['7.9.2','8.0.1']);
  assert.equal(d.applied,false);
  for (const name of ['latest','early']){
    assert.deepEqual(JSON.parse(readFileSync(resolve(here,'recorded','decision-'+name+'.json'))),record.decisions[name]);
  }
});
test('no preassigned winning branch, no dependence on a known fatal signature',()=>{
  const c=copy();
  for(const key of ['requests','fatal','matchedFatal']){
    const a=c.results.f1,b=c.results.f3;
    [a[key],b[key]]=[b[key],a[key]];
  }
  c.results.f3.matchedFatal=null;
  assert.equal(decide(c).targetVersion,'8.0.0');
});
test('a newer unmeasured release is not recommended or silently trusted',()=>{
  const c=copy();
  const row=structuredClone(c.catalog.releases.at(-1));
  row.tag='8.0.2';
  c.catalog.releases.push(row);
  assert.throws(()=>discover(c),/Unverified/);
});
test('observed behavior, not HTTP 200 alone, determines eligibility',()=>{
  const c=copy();
  c.results.f3.requests[4].detail.minorUnits='2000';
  assert.equal(decide(c).action,'wait');
});
for(const [label,change] of [
  ['missing request',r=>r.results.f3.requests.pop()],
  ['an unexpected failure',r=>{r.results.f3.fatal=true;}],
  ['plugin deactivation after startup',r=>{r.results.f3.pluginsAfter.paypal.active=false;}],
  ['PayPal off despite passing checks',r=>{r.results.f3.plugins.paypal.active=false;r.results.f3.pluginsAfter.paypal.active=false;}],
  ['unverified baseline',r=>{r.results.baseline.requests[0].status=404;}],
  ['a different branch database',r=>{r.results.f3.initialFingerprint='different';}],
  ['a different release archive',r=>{r.results.f3.archiveSha256='wrong';}],
  ['the wrong parent',r=>{r.forks.f3.source='f1';}],
  ['missing network isolation',r=>{r.forks.f3.egress='allow';}],
  ['an incomplete measurement',r=>{delete r.results.f3;}],
  ['a changed source after the trials',r=>{r.results.source.plugins.woopayments.version='8.0.1';}],
]) test('withhold recommendation for '+label,()=>{
  const c=copy();
  change(c);
  const d=decide(c);
  assert.equal(d.action,'wait');
  assert.deepEqual(d.changes,[]);
  assert.equal(d.selected,null);
  assert.throws(()=>validate(c,image));
});
for(const [label,change] of [
  ['incomplete cleanup',r=>{r.remaining=1;}],
  ['a modified release date',r=>{r.catalog.releases.at(-1).publishedAt=r.goal.earlier;}],
  ['an altered recipe',r=>{r.recipe['lab.py']='wrong';}],
  ['an edited recommendation',r=>{r.decisions.latest.selected='f2';}],
  ['a missing checkpoint',r=>{r.events=r.events.filter(e=>e.event!=='checkpoint');}],
  ['an incorrect timestamp sequence',r=>{r.events[2].ms=-1;}],
]) test('reject '+label,()=>{
  const c=copy();
  change(c);
  assert.throws(()=>validate(c,image));
});
test('reject a changed cart screenshot',()=>{
  assert.throws(()=>validate(record,n=>n==='f3-cart.png'?Buffer.from('altered'):image(n)),/digest mismatch/);
});
