// Recompute a historical decision using only releases available by the cutoff.
import { parseArgs } from 'node:util';
import { loadRun } from './verify.mjs';
import { decide } from './planner.mjs';

const {values}=parseArgs({options:{dir:{type:'string'},'as-of':{type:'string'}}});
const {record}=loadRun(values.dir);
console.log(JSON.stringify(decide(record,values['as-of']),null,2));
