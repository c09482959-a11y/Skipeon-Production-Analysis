'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),
 crypto=require('node:crypto'),os=require('node:os'),
 path=require('node:path'),cp=require('node:child_process');
const root=path.resolve(__dirname,'../..');
const source=path.join(root,'application','background.js');
const original=path.join(__dirname,'qa1134_exact38.cjs');
const positive=path.join(__dirname,'qa988_derived_real_owner_41_source_bound_nonrelease.cjs');
const negative=path.join(__dirname,'qa988_derived_session_stop_mock_mutant_nonrelease.cjs');
const sha=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex').toUpperCase();
const SOURCE='2981C4DA9E70C55644A16FAD1FF0C4D92EC68212656F6F0755D5C77409B039B6';
assert.equal(sha(source),SOURCE,'EXACT_SOURCE_HASH_CHANGED');
assert.equal(sha(original),'FA059C8DDD64CB44DAC4BB99132CC923FF5E89040D2AEFA8481B75EC94AADCD3',
 'FROZEN_QA988_ORIGINAL_CHANGED');
assert.equal(sha(positive),'4118E08E59A0324045537CAA41332B9DBCDABA0ABA600F36075EA0AD76577666');
assert.equal(sha(negative),'392D37D11CF362D4CF43FABFBCF08809C2F8797065441234B1E76AFBA3CB0813');
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'skipeon-qa988-nonrelease-'));
function run(test,output){
 const p=cp.spawnSync(process.execPath,[test,source,output],{
  cwd:root,encoding:'utf8',timeout:55000,windowsHide:true,maxBuffer:4*1024*1024});
 assert.ifError(p.error);
 assert.ok(fs.existsSync(output),'DERIVED_QA988_RECEIPT_MISSING');
 return {status:p.status,record:JSON.parse(fs.readFileSync(output,'utf8')),
  stdout:p.stdout,stderr:p.stderr};
}
try{
 const good=run(positive,path.join(tmp,'positive.json'));
 assert.equal(good.status,0,'DERIVED_QA988_41_RED: '+good.stderr.slice(-1000));
 assert.equal(good.record.sourceSHA256,SOURCE);
 assert.equal(good.record.testCount,41);assert.equal(good.record.passing,41);
 assert.equal(good.record.failed,0);
 assert.equal(good.record.physicalSends,0);assert.equal(good.record.queueShifts,0);
 assert.ok(good.record.cases.every(c=>c.pass===true),'NEGATIVE_TEST_NOT_PASSED');
 const stopNames=['session Stop-fence marker denies exact durable WAITING postwrite',
  'missing session Stop-fence key denies exact durable WAITING postwrite',
  'failed session Stop-fence read denies exact durable WAITING postwrite'];
 for(const name of stopNames){
  const c=good.record.cases.find(x=>x.name===name);
  assert.ok(c && c.pass && c.expected===false && c.actual===false,
   'STOP_FENCE_ADMISSION_NOT_REJECTED:'+name);
  assert.equal(c.activePhase,'SUBMITTING');
  assert.equal(c.savedPhase,'WAITING');
  assert.equal(c.writes,2);
  assert.equal(c.clickCalls,0);assert.equal(c.queueShiftCalls,0);
 }
 const bad=run(negative,path.join(tmp,'unsafe-session-marker.json'));
 assert.equal(bad.status,2,'NEGATIVE_MUTATION_WAS_NOT_DETECTED');
 assert.equal(bad.record.sourceSHA256,SOURCE);
 assert.equal(bad.record.testCount,41);
 assert.equal(bad.record.passing,40);
 assert.equal(bad.record.failed,1);
 const killed=bad.record.cases.filter(x=>!x.pass);
 assert.equal(killed.length,1);
 assert.equal(killed[0].name,stopNames[0],
  'UNSAFE_STOP_MARKER_NEGATIVE_NOT_SENSITIVE');
 console.log('QA988_REAL_SOURCE_POSTWRITE_41_AND_DETECTOR_NONRELEASE '+JSON.stringify({
  sourceSHA256:SOURCE,derivedCases:41,derivedPass:41,
  sessionStopNegatives:3,negativeMockMutationDetected:true,
  originalFrozenUnchanged:true,authenticatedSends:0,
  originalQA988ReleaseGateCredit:false,originalG16ReleaseGateCredit:false,
  realDurableWriterAtomicityUnqualified:true,release:'BLOCKED'}));
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
