'use strict';
// One unsafe behavioral mutation of the new post-await queue-content guard.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const crypto=require('node:crypto');
const child=require('node:child_process');
const src=path.resolve(__dirname,'../../application/background.js');
const test=path.join(__dirname,'qa1649_queue_tail_postawait_source_bound.cjs');
const source=fs.readFileSync(src,'utf8');
const sha=bytes=>crypto.createHash('sha256').update(bytes).digest('hex').toUpperCase();
const expected='05A366014F40B5F60AFB2849CACE5A9A7BD1F118F17D9E4B31D15A1377357159';
assert.equal(sha(source),expected,'Exact QA1646 source required');
const guard=` for(let index=0;index<before.queuedMessages.length;index++){
  if(!Object.hasOwn(s.queue,index)||
     s.queue[index]!==before.queuedMessages[index])return null;
 }`;
assert.equal(source.split(guard).length-1,1,'Only one pending-tail guard exists');
const mutant=source.replace(guard,' // MUTANT: deleted post-await pending-queue ownership fence');
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'skipeon-qa1646-mut-'));
try{
 const candidate=path.join(tmp,'mutated-background.js');
 fs.writeFileSync(candidate,mutant);
 const r=child.spawnSync(process.execPath,[test,candidate,'green'],{
  encoding:'utf8',windowsHide:true,timeout:20000});
 assert.equal(r.error,undefined,'Unexpected runner error');
 assert.equal(r.status,1,'Unsafe mutation survived');
 assert.match(r.stderr,/Stale tail admitted|All invalid tail changes must be rejected/,
  'Mutation was not killed for the intended behavioral reason');
 assert.equal(sha(fs.readFileSync(src)),expected);
 console.log('QA1646_TAIL_GUARD_MUTATION_KILLED '+JSON.stringify({
  sourceSHA256:expected,mutantSHA256:sha(mutant),
  unsafeMutation:'delete postawait middle and tail value fence',
  detectedByOriginalRegression:true,originalFixtureUnchanged:true,
  mutantInstalled:false,physicalSend:false,release:'BLOCKED'
 }));
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
