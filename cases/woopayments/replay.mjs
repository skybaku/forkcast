import { parseArgs } from 'node:util';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { here, loadRun, sha } from './verify.mjs';

const {values}=parseArgs({options:{dir:{type:'string'},out:{type:'string'}}});
const {record,captures,evidence}=loadRun(values.dir);
const images=Object.fromEntries(Object.entries(captures).map(([file,b])=>[file,'data:image/png;base64,'+b.toString('base64')]));
const template=readFileSync(resolve(here,'replay.html'),'utf8');
const out=resolve(values.out||'.');
mkdirSync(out,{recursive:true});
console.log('Verified '+record.runId+' · '+Object.keys(captures).length+' images · '+sha(evidence));
const file=resolve(out,'Forkcast-Upgrade-EN.html');
const html=template.replace('@@RUN@@',evidence.toString('base64'))
  .replace('@@DIGEST@@',sha(evidence))
  .replace('@@IMAGES@@',()=>JSON.stringify(images));
writeFileSync(file,html);
console.log(file);
