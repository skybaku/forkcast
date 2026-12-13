// Upgrade advisor for one isolated historical WooCommerce installation. Only the host needs ARCHIL_API_KEY.
import { decide, discover } from './planner.mjs';
import { Archil } from 'disk';
import { randomUUID, createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const dir = fileURLToPath(new URL('./',import.meta.url));
const read = f => readFileSync(resolve(dir,f));
const recipe = ['sources.json','fetch.py','wp-config.php','site.php','provision.sh','lab.py'];
const digest = b => createHash('sha256').update(b).digest('hex');
const key = process.env.ARCHIL_API_KEY;
if (!key?.trim()) throw Error('Set ARCHIL_API_KEY to start a paid-resource live run.');
const region = process.env.ARCHIL_REGION || 'aws-us-east-1';
const sdk = new Archil({apiKey:key,region});
const start = Date.now();
const runId = 'fc-wp-'+new Date(start).toISOString().replace(/\D/g,'').slice(0,14)+'-'+randomUUID().slice(0,5);
const dest = resolve('runs',runId);
mkdirSync(dest,{recursive:true});
const save = (file,value) => writeFileSync(resolve(dest,file),value);
const log = (event,more={}) => {
  const item = {ms:Date.now()-start,event,...more};
  record.events.push(item);
  console.log(JSON.stringify(item));
  writeFileSync(resolve(dest,'events.json'),JSON.stringify(record.events,null,2)+'\n');
};
const record = {
  schema:3, catalog:JSON.parse(read('catalog.json')), goal:JSON.parse(read('goal.json')),
  plannerSha256:digest(read('planner.mjs')), runnerSha256:digest(read('live.mjs')), runId, startedAt:new Date(start).toISOString(),region, provider:'Archil', image:'node:24-bookworm',
  inputs:JSON.parse(read('sources.json')), recipe:Object.fromEntries(recipe.map(f=>[f,digest(read(f))])),
  events:[],forks:{},results:{}
};
const owned = [];
function safe(e) {
  return String(e?.message || e).replaceAll(key,'[redacted]').replace(/https?:\/\/\S+/g,'[endpoint]').slice(0,340);
}
async function execute(box,command,action,timeoutSeconds=240) {
  const res=await box.exec(command,{cwd:'/tmp', timeoutSeconds});
  if (res.exitCode!==0) {
    const tail = (res.stdout+'\n'+res.stderr).trim().split(/\n/).slice(-7).join(' ');
    throw Error(action+' exit '+res.exitCode+' '+safe(tail));
  }
  return res.stdout;
}
async function download(box,file) {
  const bufs=[];
  await box.files.downloadFile('/lab/'+file, part=>{bufs.push(Buffer.from(part));});
  return Buffer.concat(bufs);
}
async function run(box,name,trial=null) {
  const args = [name];
  if (trial) {
    if (!/^f[1-9][0-9]*$/.test(name) || !/^\d+\.\d+\.\d+$/.test(trial.to) || !['keep','off'].includes(trial.paypal))
      throw Error('Invalid planning parameters');
    args.push(trial.to,trial.paypal);
  }
  await execute(box,'python3 /case/lab.py '+args.join(' '),name);
  const row=JSON.parse(await download(box,'reports/'+name+'.json'));
  if (row.name!==name) throw Error('Unexpected observation');
  for (const [suffix,hash] of [['',row.captureSha256],['-cart',row.cartCaptureSha256]]) {
    if (!hash && suffix) continue;
    const file=name+suffix+'.png';
    const image=await download(box,'reports/'+file);
    if (digest(image)!==hash) throw Error('Capture mismatch: '+name);
    save(file,image);
  }
  record.results[name]=row;
  log('measured',{name,version:row.plugins.woopayments.version,paypal:row.plugins.paypal.active,
    status:row.requests.map(x=>x.status),pass:row.requests.filter(x=>x.passed).length,
    fatal:row.fatal,initialFingerprint:row.initialFingerprint});
}
// Fail closed. Never boot the historical site with outbound network access.
async function isolate(box) {
  let net=await box.getNetwork();
  const isolated=()=>net.egress?.default==='deny' && !net.egress.allow?.length;
  if (!isolated() && !net.managed) {
    await box.updateNetwork({egress:{default:'deny'}});
    net=await box.getNetwork();
  }
  if (!isolated()) throw Error('Egress isolation required');
  return 'deny';
}

async function fork(parent,trial) {
  const at=Date.now();
  const box=await parent.fork({name:runId+'-'+trial.id});
  owned.push(box);
  if (box.status!=='running') await box.start();
  const source=parent.name.slice(runId.length+1);
  record.forks[trial.id]={source,readyMs:Date.now()-at,egress:await isolate(box)};
  log('fork',{step:trial.id,...record.forks[trial.id]});
  await run(box,trial.id,trial);
  await box.stop();
}
async function experiment() {
  log('create',{runId,region});
  const base=await sdk.sandboxes.create({
    name:runId+'-base',baseImage:record.image,vcpuCount:2,memSizeMiB:4096,labels:{forkcast:runId},
    maxTtlSeconds:1200,onTimeout:'delete'
  });
  owned.push(base);
  record.imageDigest=base.imageDigest;
  const payload=execFileSync('tar',['-C',dir,'-czf','-',...recipe]);
  await base.files.uploadFile(payload,'/tmp/recipe.tar.gz');
  await execute(base,'mkdir /case && tar --no-same-owner -xzf /tmp/recipe.tar.gz -C /case','recipe');
  log('provision');
  await execute(base,'bash /case/provision.sh','packages',600);
  log('package-install-finished');
  if (process.env.FORKCAST_RELEASES) {
    // Optional preverified public archives, never the project or the host environment.
    await execute(base,'mkdir /downloads','downloads');
    for (const spec of Object.values(record.inputs)) {
      const blob = readFileSync(resolve(process.env.FORKCAST_RELEASES,spec.name));
      if (digest(blob)!==spec.sha256) throw Error('Invalid input: '+spec.name);
      await base.files.uploadFile(blob,'/downloads/'+spec.name);
    }
  }
  await execute(base,'python3 /case/fetch.py','pinned downloads',350);
  record.egress=await isolate(base);
  log('archives-verified',{count:Object.keys(record.inputs).length,egress:record.egress});
  await run(base,'baseline');
  record.runtime=JSON.parse(await download(base,'runtime.json'));
  record.snapshot=JSON.parse(await download(base,'reports/snapshot.json')).sha256;
  if (!record.results.baseline.requests.every(x=>x.passed) || record.results.baseline.fatal)
    throw Error('Unhealthy baseline, cannot evaluate upgrades');
  record.plan=discover(record);
  log('planned',{from:record.plan.current,series:record.goal.series,releases:record.plan.releases,
    branches:record.plan.trials.map(x=>[x.id,x.to,x.paypal])});
  await base.stop();
  log('checkpoint',{fingerprint:record.snapshot});
  // All trials fork the same healthy stopped database. No trial can modify another.
  if (record.plan.trials.length>6) throw Error('Too many trials for the bounded historical case');
  const group=await Promise.allSettled(record.plan.trials.map(trial=>fork(base,trial)));
  for (const r of group) if (r.status==='rejected') throw r.reason;
  await base.start();
  record.sourceEgress=await isolate(base);
  await run(base,'source');
  await base.stop();
  record.decisions={early:decide(record,record.goal.earlier),latest:decide(record)};
  log('decision',{early:record.decisions.early.action,latest:record.decisions.latest.action,
    selection:record.decisions.latest.selected,sourceOK:record.decisions.latest.sourceOK});
  record.elapsedMs=Date.now()-start;
  log('finished');
}

async function main() {
  let success=false;
  try {
    await experiment();
    success=true;
  } finally {
    // Children must be deleted before their stopped parent. Never delete an unrelated sandbox.
    for (const sb of owned.reverse()) {
      try { await sb.delete(); }
      catch { console.warn('Recheck deletion for '+sb.name); }
    }
    const leftover = await sdk.sandboxes.list({namePrefix:runId+'-'});
    record.remaining=leftover.length;
    log('cleanup',{owned:owned.length,remaining:record.remaining});
    if (record.remaining) process.exitCode=1;
    if (success) {
      for (const [name,decision] of Object.entries(record.decisions))
        save('decision-'+name+'.json',JSON.stringify(decision,null,2)+'\n');
    }
    save(success?'evidence.json':'partial.json',JSON.stringify(record,null,2)+'\n');
    console.log(dest);
  }
}
main().catch(e=>{console.error(safe(e));process.exitCode=1;});
