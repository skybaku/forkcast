// Verify the saved run before rendering a recommendation. No expected winner is an input.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { discover, decide, checks } from './planner.mjs';

export const here=fileURLToPath(new URL('./',import.meta.url));
export const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const files=['sources.json','fetch.py','wp-config.php','site.php','provision.sh','lab.py'];
const read=name=>readFileSync(resolve(here,name));
const readJSON=name=>JSON.parse(read(name));
const hash=/^[a-f0-9]{64}$/;

export function loadRun(dir=resolve(here,'recorded')){
  const evidence=readFileSync(resolve(dir,'evidence.json'));
  const record=JSON.parse(evidence);
  const captures={};
  validate(record,name=>{
    const image=readFileSync(resolve(dir,name));
    captures[name]=image;
    return image;
  });
  return {record,captures,evidence};
}

export function validate(r,readImage){
  assert.equal(r.schema,3);
  assert.equal(r.provider,'Archil');
  assert.match(r.runId,/^fc-wp-\d{14}-[0-9a-f]{5}$/);
  assert.equal(r.runnerSha256,sha(read('live.mjs')),'Runner digest');
  assert.equal(r.plannerSha256,sha(read('planner.mjs')),'Planner digest');
  assert.deepEqual(r.inputs,readJSON('sources.json'),'Release lock');
  assert.deepEqual(r.catalog,readJSON('catalog.json'),'Catalog');
  assert.deepEqual(r.goal,readJSON('goal.json'),'Goal');
  assert.deepEqual(r.recipe,Object.fromEntries(files.map(f=>[f,sha(read(f))])),'Recipe');
  assert.deepEqual(r.plan,discover(r),'Candidate generation');
  assert.equal(r.runtime.wordpress,'6.6.1');
  assert.equal(r.runtime.woocommerce,'9.1.4');
  assert.equal(r.egress,'deny');
  assert.equal(r.sourceEgress,'deny');
  assert.match(r.snapshot,hash);
  assert.equal(r.remaining,0);
  const names=r.plan.trials.map(t=>t.id);
  assert.deepEqual(Object.keys(r.forks).sort(),names.slice().sort());
  assert.deepEqual(Object.keys(r.results).sort(),['baseline','source',...names].sort());
  assert.equal(r.events[0].runId,r.runId);
  assert.equal(r.events.at(-1).event,'cleanup');
  assert.equal(r.events.at(-1).remaining,0);
  assert.equal(r.events.at(-1).owned,names.length+1);
  assert.ok(r.events.every((e,i)=>Number.isSafeInteger(e.ms) && e.ms>=(r.events[i-1]?.ms||0)),'Clock order');
  function event(type,match=()=>true){
    const candidates=r.events.filter(x=>x.event===type && match(x));
    assert.equal(candidates.length,1,'Missing or duplicate '+type);
    return candidates[0];
  }
  const measured=n=>event('measured',x=>x.name===n);
  assert.equal(event('archives-verified').egress,'deny');
  assert.equal(event('archives-verified').count,Object.keys(r.inputs).length);
  assert.ok(event('archives-verified').ms<=measured('baseline').ms);
  const planned=event('planned');
  assert.ok(measured('baseline').ms<=planned.ms && planned.ms<=event('checkpoint').ms);
  assert.deepEqual(planned.releases,r.plan.releases);
  assert.deepEqual(planned.branches,r.plan.trials.map(t=>[t.id,t.to,t.paypal]));
  assert.equal(event('checkpoint').fingerprint,r.snapshot);
  assert.ok(measured('source').ms<=event('decision').ms && event('decision').ms<=r.elapsedMs &&
            r.elapsedMs<=event('finished').ms);
  function png(name,expected){
    const img=readImage(name);
    assert.equal(sha(img),expected,'Image digest mismatch for '+name);
    assert.equal(img.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
    assert.deepEqual([img.readUInt32BE(16),img.readUInt32BE(20)],[1360,860]);
  }
  for(const t of r.plan.trials){
    const e=event('fork',x=>x.step===t.id), fork=r.forks[t.id];
    assert.deepEqual(fork,{source:'base',readyMs:e.readyMs,egress:'deny'},'Invalid fork parent');
    assert.equal(e.source,'base');
    assert.equal(e.egress,'deny');
    assert.ok(Number.isSafeInteger(e.readyMs) && e.readyMs>=0);
    assert.ok(event('checkpoint').ms<=e.ms && e.ms<=measured(t.id).ms && measured(t.id).ms<=measured('source').ms);
  }
  const url=r.results.baseline.requests[3].path;
  assert.match(url,/^\/\?product=beanie&add-to-cart=\d+$/);
  const paths=['/','/?product=beanie','/?rest_route=/wc/store/v1/products&sku=woo-beanie',url,'/?rest_route=/wc/store/v1/cart'];
  for(const [name,row] of Object.entries(r.results)){
    const t=r.plan.trials.find(t=>t.id===name), e=measured(name);
    assert.equal(row.name,name);
    assert.equal(row.initialFingerprint,name==='baseline'?null:r.snapshot,'Wrong starting image');
    assert.equal(row.initialFingerprint,e.initialFingerprint);
    assert.equal(row.archiveSha256,r.inputs['woo-'+(t?.to||r.plan.current)].sha256);
    assert.deepEqual(row.plugins,{
      woocommerce:{version:'9.1.4',active:true},paypal:{version:'2.8.2',active:t?.paypal!=='off'},
      woopayments:{version:t?.to||'7.9.2',active:true}
    },'Installed versions for '+name);
    assert.equal(e.version,row.plugins.woopayments.version);
    assert.equal(e.paypal,row.plugins.paypal.active);
    assert.deepEqual(row.pluginsAfter,row.plugins);
    assert.deepEqual(row.requests.map(q=>q.check),checks);
    assert.deepEqual(row.requests.map(q=>q.path),paths);
    assert.deepEqual(e.status,row.requests.map(q=>q.status));
    assert.equal(e.pass,row.requests.filter(q=>q.passed).length);
    assert.equal(e.fatal,row.fatal);
    for(const q of row.requests){
      assert.ok(Number.isInteger(q.status) && q.status>=100 && q.status<=599);
      assert.ok(Number.isInteger(q.bytes) && q.bytes>0);
      assert.match(q.responseSha256,hash);
      assert.equal(typeof q.passed,'boolean');
      if (q.passed) assert.equal(q.status,200);
    }
    if (row.matchedFatal){
      assert.equal(row.fatal,true);
      assert.match(row.matchedFatal,/Call to undefined function WooCommerce\\PayPalCommerce\\Blocks\\wc_terms_and_conditions_page_id\(\).*ppcp-blocks\/extensions\.php:47$/);
    }
    png(name+'.png',row.captureSha256);
    if (e.pass===5) png(name+'-cart.png',row.cartCaptureSha256);
    else assert.equal(row.cartCaptureSha256,null);
  }
  assert.deepEqual(r.results.baseline.requests[2].detail,[['woo-beanie','1800','USD']]);
  assert.deepEqual(r.results.baseline.requests[4].detail,{contents:[['woo-beanie',1]],minorUnits:'1800',currency:'USD'});
  assert.deepEqual(r.decisions,{early:decide(r,r.goal.earlier),latest:decide(r)},'Decisions must be reproducible');
  assert.equal(event('decision').selection,r.decisions.latest.selected);
  assert.equal(event('decision').early,r.decisions.early.action);
  assert.equal(event('decision').latest,r.decisions.latest.action);
  assert.equal(event('decision').sourceOK,r.decisions.latest.sourceOK);
  return true;
}
