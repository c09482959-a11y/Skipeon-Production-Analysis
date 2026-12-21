'use strict';
const fs=require('node:fs'),crypto=require('node:crypto'),
 path=require('node:path'),os=require('node:os'),
 cp=require('node:child_process'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../..');
const source=path.join(root,'application/background.js');
const original=path.join(__dirname,'qa1134_exact38.cjs');
const derived=path.join(__dirname,'qa1134_source_bound_exact40_postwrite_denials_nonrelease.cjs');
const SHA_SOURCE='2981C4DA9E70C55644A16FAD1FF0C4D92EC68212656F6F0755D5C77409B039B6';
const SHA_FROZEN='FA059C8DDD64CB44DAC4BB99132CC923FF5E89040D2AEFA8481B75EC94AADCD3';
const SHA_DERIVED='6CC43FACE578A2796A7BCC6E3929579DB813E3184CD356648197CAED3EC9F568';
const sha=f=>crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex').toUpperCase();
assert.equal(sha(source),SHA_SOURCE);
assert.equal(sha(original),SHA_FROZEN);
assert.equal(sha(derived),SHA_DERIVED);
const old=fs.readFileSync(original,'utf8').replace(/\r\n/g,'\n');
let changed=fs.readFileSync(derived,'utf8');
const start="const readyOwnerStart=source.indexOf('async function exactReadyPostwriteOwner(');";
const finish="const reference='native successor';";
assert.equal(changed.split(start).length-1,1);
const i=changed.indexOf(start),j=changed.indexOf(finish,i);
assert.ok(j>i);
changed=changed.slice(0,i)+changed.slice(j);
const modifiedSession="chrome:{storage:{session:{get:async()=>{if(o.sessionReadUnavailable)throw Error('SESSION_READ_UNAVAILABLE');return {skipeonStopRecoveryFenceV1:o.sessionStopActive?{nonce:'stop-priority'}:null};}},local:{get:async ()=>{";
const originalSession="chrome:{storage:{local:{get:async ()=>{";
assert.equal(changed.split(modifiedSession).length-1,1);
changed=changed.replace(modifiedSession,originalSession);
const modifiedEval="vm.runInContext(readyOwner,ctx);\n  vm.runInContext(actualAck,ctx);";
const originalEval="vm.runInContext(actualAck,ctx);";
assert.equal(changed.split(modifiedEval).length-1,1);
changed=changed.replace(modifiedEval,originalEval);
const addedStart=" await test('postwrite owner must reject active independent session Stop',";
const addedEnd=" const failed=cases.filter(x=>!x.pass);";
assert.equal(changed.split(addedStart).length-1,1);
const startIdx=changed.indexOf(addedStart),endIdx=changed.indexOf(addedEnd,startIdx);
assert.ok(endIdx>startIdx);
changed=changed.slice(0,startIdx)+changed.slice(endIdx);
assert.equal(changed,old,'ORIGINAL_ASSERTIONS_OR_VM_FIXTURE_DRIFT');
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'skipeon-v1122-'));
function execute(f,name){
 const receipt=path.join(tmp,name+'.json');
 const p=cp.spawnSync(process.execPath,[f,source,receipt],{cwd:root,
  encoding:'utf8',timeout:115000,windowsHide:true,maxBuffer:5*1024*1024});
 assert.ifError(p.error);
 assert.ok(fs.existsSync(receipt),name+' EVIDENCE_MISSING');
 const obj=JSON.parse(fs.readFileSync(receipt,'utf8'));
 assert.equal(obj.sourceSHA256,SHA_SOURCE);
 assert.equal(obj.physicalSends,0);
 assert.equal(obj.queueShifts,0);
 return {code:p.status,obj};
}
try{
 const frozen=execute(original,'frozen');
 assert.equal(frozen.code,2,'UNWAIVED_FROZEN_ORIGINAL_UNEXPECTEDLY_PASS');
 assert.equal(frozen.obj.testCount,38);assert.equal(frozen.obj.passing,37);
 assert.deepEqual(frozen.obj.cases.filter(x=>!x.pass).map(x=>x.name),
  ['positive exact native once to committed WAITING']);
 const repaired=execute(derived,'source_exact_closure');
 assert.equal(repaired.code,0,'DERIVED_40_SOURCE_OWNER_RED');
 assert.equal(repaired.obj.testCount,40);assert.equal(repaired.obj.passing,40);
 const two=repaired.obj.cases.filter(x=>x.name.startsWith('postwrite owner must reject'));
 assert.equal(two.length,2);
 for(const c of two){
  assert(c.pass);assert.equal(c.expected,false);assert.equal(c.actual,false);
  assert.equal(c.activePhase,'SUBMITTING');assert.equal(c.savedPhase,'WAITING');
  assert.equal(c.clickCalls,0);assert.equal(c.queueShiftCalls,0);
 }
 console.log('V1122_QA988_EXACT_SOURCE_OWNER_40_AND_FROZEN_37_NONRELEASE '+
  JSON.stringify({sourceSHA256:SHA_SOURCE,originalFrozen:'37/38 RED',
   independentSourceClosure:'40/40 GREEN',postwriteStopOrNoSessionDenied:2,
   durableWAITINGBeforeDenial:true,fullPersistStateQualificationOutstanding:true,
   originalFrozenFixtureUnmodified:true,originalReleaseCredit:false}));
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
