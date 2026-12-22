'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),cp=require('node:child_process'),crypto=require('node:crypto');
const ROOT=path.resolve(__dirname,'../..');
const SOURCE=path.join(ROOT,'application/background.js');
const POSITIVE=path.join(__dirname,'queue_regression_tests.js');
const NEGATIVE=path.join(__dirname,'NEGATIVE_STOP_POSTCOMMIT_WAITING.js');
const SHA='58A3AD35D2A2F410BFB4F38437C4872CE8070B0FE03ACD2093D03B9200C0CA3A';
const SHA_POSITIVE='51BAF6EE2C0645FE0BB920C725561D1F6172111633511C427184CE17915B0F97';
const SHA_NEGATIVE='99DB7723B77A589C56453928751095EA28BF3C7E30AD286546D82E00E6AA4636';
const sha=x=>crypto.createHash('sha256').update(fs.readFileSync(x)).digest('hex').toUpperCase();
assert.equal(sha(SOURCE),SHA);assert.equal(sha(POSITIVE),SHA_POSITIVE);
assert.equal(sha(NEGATIVE),SHA_NEGATIVE);
const name='Unknown phase with committed user turn resumes WAITING not resend';
const positive=fs.readFileSync(POSITIVE,'utf8'),baseline=fs.readFileSync(NEGATIVE,'utf8');
const matches=[...positive.matchAll(/await test\('((?:\\'|[^'])+)'/g)];
assert.equal(matches.length,324);
const ordinals=matches.map((x,i)=>x[1]===name?i+1:null).filter(Boolean);
assert.equal(ordinals.length,1);
const ordinal=ordinals[0];
const start=baseline.indexOf("await test('"+name+"'");
const end=baseline.indexOf('await test(',start+20);
assert(start>=0&&end>start);
const part=baseline.slice(start,end);
const injection=[
"                emergencyStop.skipeonStopRecoveryFenceV1={",
"                    kind:'EMERGENCY_STOP',committed:true,at:Date.now()};"
].join('\n');
assert.equal(part.split(injection).length,2);
const replacements={
 SESSION_STOP_AFTER_PERSIST:injection,
 LOCAL_STOP_AFTER_PERSIST:'                durableControl.automationUserStop=true;',
 RUN_EPOCH_REPLACED_AFTER_PERSIST:"                durableControl.automationRunEpoch='different-run-epoch';",
 QUEUED_OCCURRENCE_REPLACED_AFTER_PERSIST:"                durableControl.automationState.queue=['different queued prompt'];",
 LOCAL_PRIORITY_STOP_AFTER_PERSIST:"                durableControl.skipeonStopPriorityIntentV1={kind:'STOP_REQUESTED'};",
 SESSION_STOP_DURING_FINAL_SESSION_READ:'                // Deliberate final-read session Stop race'
};
function negativeFixture(kind){
 assert(Object.hasOwn(replacements,kind));
 let section=part.replace(injection,replacements[kind]);
 if(kind==='SESSION_STOP_DURING_FINAL_SESSION_READ'){
  const marker='        const emergencyStop={skipeonStopRecoveryFenceV1:null};';
  assert.equal(section.split(marker).length,2);
  section=section.replace(marker,marker+'\n        let sessionReads=0;');
  const get='session:{get:async()=>structuredClone(emergencyStop)}';
  assert.equal(section.split(get).length,2);
  section=section.replace(get,[
   'session:{get:async()=>{',
   '  sessionReads++;',
   '  if(sessionReads>=3) emergencyStop.skipeonStopRecoveryFenceV1={',
   "    kind:'EMERGENCY_STOP',committed:true,at:Date.now()};",
   '  return structuredClone(emergencyStop);',
   '}}'
  ].join('\n'));
  const assertion='        assert.equal(observations,0);';
  assert.equal(section.split(assertion).length,2);
  section=section.replace(assertion,assertion+'\n        assert.ok(sessionReads>=3);');
 }
 assert.equal(section.split('assert.equal(observations,0)').length,2);
 return baseline.slice(0,start)+section+baseline.slice(end);
}
const src=fs.readFileSync(SOURCE,'utf8');
const guarded=[
'        if (!stillRecoveryOwner(false) ||',
'            !await exactReadyPostwriteOwner(candidate, stillRecoveryOwner))',
'            return;'
].join('\n');
assert.equal(src.split(guarded).length,2);
const mutant=src.replace(guarded,'        if (!stillRecoveryOwner(false)) return;');
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'skipeon-source5-stop-native-'));
function run(code,body,expectedSuccess){
 const root=path.join(tmp,'test-runtime');
 fs.mkdirSync(path.join(root,'tests'),{recursive:true});
 fs.writeFileSync(path.join(root,'background.js'),code,'utf8');
 const fixture=path.join(root,'tests/queue_regression_tests.js');
 fs.writeFileSync(fixture,body,'utf8');
 const p=cp.spawnSync(process.execPath,[fixture],{
  cwd:root,windowsHide:true,encoding:'utf8',timeout:45000,maxBuffer:8*1024*1024,
  env:{...process.env,SKI_QUEUE_CASE_ORDINAL:String(ordinal)}
 });
 assert.equal(p.error,undefined,String(p.error||''));
 const combined=(p.stdout||'')+'\n'+(p.stderr||'');
 if(expectedSuccess){
  assert.equal(p.status,0,combined.slice(-1200));
  assert(combined.includes('PASS '+name),combined.slice(-1000));
  assert(combined.includes('REGRESSION RESULTS: 1/1 passed'));
 }else{
  assert.notEqual(p.status,0,'A missing postwrite Stop fence was wrongly accepted.');
  assert(combined.includes('FAIL '+name),combined.slice(-1000));
  assert(combined.includes('REGRESSION RESULTS: 0/1 passed'));
 }
 return {exit:p.status,payload:combined.slice(-450)};
}
try {
 const rows=[];
 for(const lane of ['PRIMARY','IDENTICAL']){
  run(src,positive,true);
  for(const kind of Object.keys(replacements)){
   const fixture=negativeFixture(kind);
   run(src,fixture,true);
   run(mutant,fixture,false);
   rows.push({lane,kind,originalSourceDenied:true,unsafeMutantDetected:true});
  }
 }
 assert.equal(rows.length,12);
 console.log('SOURCE5_POSTWRITE_STOP_OWNER_NONRELEASE '+JSON.stringify({
  schema:'skipeon-source5-hosted-postwrite-six-independent-Stop-owner-races-v1',
  source5SHA256:SHA,positiveOriginalCases:2,negativeCasesPassed:12,
  unsafeSource4PostwriteBypassMutantsKilled:12,
  pairedVerdictsIdentical:true,rows,
  installedSourceChanged:false,physicalSends:0,
  G16Frozen:'182/324 RED',G17:'BLOCKED',G18:'BLOCKED',releaseAuthority:false
 }));
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
