// A version is eligible only if its measured behavior and required plugins match.
import { isDeepStrictEqual as equal } from 'node:util';

export const checks = ['home', 'product', 'catalog', 'add', 'cart'];
const versionPattern = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
const releaseBase = 'https://github.com/Automattic/woocommerce-payments/releases/';
const validTime = t => typeof t === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(t)
  && Number.isFinite(Date.parse(t)) && new Date(t).toISOString() === t.replace('Z','.000Z');

function compare(a, b) {
  const v = a.split('.').map(Number), w = b.split('.').map(Number);
  return v[0]-w[0] || v[1]-w[1] || v[2]-w[2];
}

// Offline for reproducibility. catalog.py imports the public GitHub release feed.
// The release note text and the historical incident signature play no part in ranking.
export function discover({ catalog, inputs, goal, results }, asOf = goal.asOf) {
  if (!validTime(asOf) || asOf < catalog.start || asOf > catalog.end || asOf > goal.asOf)
    throw new Error('Date outside the historical catalog window');
  const plugins = results.baseline.plugins;
  const current = plugins.woopayments.version;
  if (!versionPattern.test(current) || !/^\d+\.\d+$/.test(goal.series)) throw new Error('Invalid version');
  if (goal.plugin !== 'WooPayments' || !equal(goal.keep,['woocommerce','paypal']))
    throw new Error('Unexpected goal for this case');
  const seen = new Set();
  const releases = catalog.releases.filter(r => {
    if (r.prerelease !== false || !versionPattern.test(r.tag) || !validTime(r.publishedAt)
        || r.publishedAt > asOf || r.publishedAt < catalog.start
        || !r.tag.startsWith(goal.series + '.') || compare(r.tag,current) <= 0) return false;
    if (seen.has(r.tag)) throw new Error('Duplicate release tag');
    seen.add(r.tag);
    const spec = inputs['woo-' + r.tag];
    if (!spec || !/^[a-f0-9]{64}$/.test(spec.sha256)
        || spec.size !== r.archive?.size || spec.url !== r.archive?.url
        || spec.url !== releaseBase+'download/'+r.tag+'/woocommerce-payments.zip'
        || r.releaseUrl !== releaseBase+'tag/'+r.tag) throw new Error('Unverified release '+r.tag);
    return true;
  }).sort((a,b) => a.publishedAt.localeCompare(b.publishedAt) || compare(a.tag,b.tag));
  const trials = [];
  function add(release, paypal) {
    trials.push({
      id: 'f'+(trials.length+1), role: paypal==='keep' ? 'upgrade' : 'control',
      from: current, to: release.tag, paypal, publishedAt:release.publishedAt,
      archiveSha256: inputs['woo-'+release.tag].sha256,
    });
  }
  for (const r of releases) {
    add(r,'keep');
    // This diagnostic control is always excluded from recommendations.
    if (r===releases[0] && plugins.paypal?.active && goal.diagnoseFirstRelease) add(r,'off');
  }
  return { asOf, current, releases: releases.map(r=>r.tag), trials };
}

export function behavior(row, baseline) {
  if (!row || !Array.isArray(row.requests) || row.requests.length !== checks.length) return false;
  return row.fatal === false && row.matchedFatal === null && checks.every((name,i)=>{
    const q = row.requests[i], original=baseline?.requests?.[i];
    return q?.check === name && q.status === 200 && q.passed === true && q.bytes>0
      && typeof q.path === 'string' && q.path === original?.path
      && q.detail != null && equal(q.detail, original.detail);
  });
}

export function decide(record, asOf=record.goal.asOf) {
  const {goal, results, forks, snapshot, inputs} = record;
  const plan = discover(record, asOf);
  const {baseline, source} = results;
  const baseOK = behavior(baseline,baseline) && baseline.plugins.woopayments.active===true
    && goal.keep.every(k=>baseline.plugins[k]?.active===true)
    && equal(baseline.plugins,baseline.pluginsAfter)
    && baseline.archiveSha256 === inputs['woo-'+plan.current]?.sha256;
  const sourceOK = baseOK && behavior(source,baseline)
    && source.initialFingerprint === snapshot && source.archiveSha256 === baseline.archiveSha256
    && equal(source.plugins,baseline.plugins) && equal(source.pluginsAfter,baseline.plugins);
  const policyOK = record.provider==='Archil' && record.egress==='deny'
    && record.sourceEgress==='deny' && /^[a-f0-9]{64}$/.test(snapshot);
  const options = plan.trials.map(t=>{
    const row = results[t.id], fork = forks[t.id];
    const reasons = [];
    if (!sourceOK) reasons.push('baseline');
    if (!policyOK || fork?.source !== 'base' || fork?.egress!=='deny' || row?.initialFingerprint !== snapshot)
      reasons.push('isolation');
    if (t.role==='control') reasons.push('control');
    if (!behavior(row,baseline)) reasons.push('store');
    if (row?.name!==t.id || row?.archiveSha256!==t.archiveSha256 ||
        !equal(row?.plugins?.woopayments,{version:t.to,active:true}) ||
        !equal(row?.plugins,row?.pluginsAfter)) reasons.push('version');
    for (const key of goal.keep)
      if (!equal(row?.plugins?.[key],baseline.plugins[key])) reasons.push(key);
    return {...t, passes:row?.requests?.filter(q=>q?.passed===true && q.status===200).length ?? 0,
      reasons, eligible:reasons.length===0};
  });
  const winner = options.filter(o=>o.eligible).sort((a,b)=>compare(b.to,a.to))[0];
  return {runId:record.runId, asOf, scope:'historical-replay', current:plan.current,
    target:goal.series+'.x', keep:goal.keep, sourceOK, options,
    action:winner?'review':'wait', selected:winner?.id??null, targetVersion:winner?.to??null,
    changes:winner?[{plugin:goal.plugin,from:plan.current,to:winner.to,archiveSha256:winner.archiveSha256}]:[],
    applied:false};
}
