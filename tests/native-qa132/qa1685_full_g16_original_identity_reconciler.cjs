'use strict';
const fs=require('node:fs'),cp=require('node:child_process'),path=require('node:path'),
 crypto=require('node:crypto'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../..');
const sha=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex').toUpperCase();
const source=path.join(root,'application/background.js');
const sourceSHA='3718F69280F5A51C3C8C9DF20E0F3804133AE36931D4E26DA48B0004FEBDF65A';
assert.equal(sha(source),sourceSHA,'QA1685 cannot run on a different code identity');
assert.equal(sha(path.join(root,'tests/g16/background.js')),sourceSHA,'Exact source is not bound to G16 original tests');
const loader=path.join(root,'tests/native-qa132/qa1685_narrow_only_original_legacy_vm_context.cjs');
const changed=new Set([
 'Durable pre-click write occurs before any injected send attempt',
 'Durable positive Send acknowledgment commits WAITING before modifying active worker'
]);
function testCase(lane,preload){
 const f=path.join(root,'tests/g16',lane,'queue_regression_tests.js');
 assert.equal(sha(f),lane==='ORIGINAL'?
 'D490113A0BEF31A8D1BFAEE787A6650D9F11AA4FDFCA9EA19E52DDC1BCDF281D':
 '9372478DC7999E7C6FB0A4E89CE1A02F49DF8EEE1E4EA99E9C99B7AD449A995C',
 'Frozen G16 original/adapted source was edited');
 const args=preload?['--require',loader,f]:[f];
 const r=cp.spawnSync(process.execPath,args,{
  cwd:root,env:{...process.env,QA1683_CURRENT_SOURCE:source},
  encoding:'utf8',timeout:120000,maxBuffer:16*1024*1024,windowsHide:true
 });
 assert.equal(r.status,1,'Both complete 324-case lanes must remain blocked until all original failures close');
 const output=(r.stdout||'')+'\n'+(r.stderr||'');
 const summary=/REGRESSION RESULTS:\s*(\d+)\/(\d+) passed/.exec(r.stdout||'');
 assert.ok(summary,'Original full G16 suite did not complete');
 assert.equal(Number(summary[2]),324);
 const outcomes=new Map();
 const mark=(kind,name)=>{
  const key=kind+':'+name;
  outcomes.set(key,(outcomes.get(key)||0)+1);
 };
 for(const x of (r.stdout||'').matchAll(/^PASS (.+)$/gm))mark('PASS',x[1]);
 for(const x of (r.stderr||'').matchAll(/^FAIL (.+?) (?:AssertionError\s*\[ERR_ASSERTION\]|TypeError|ReferenceError|SyntaxError|Error):/gm))mark('FAIL',x[1]);
 const pass=Array.from(outcomes).filter(([k])=>k.startsWith('PASS:')).reduce((sum,[k,v])=>sum+v,0);
 const fail=Array.from(outcomes).filter(([k])=>k.startsWith('FAIL:')).reduce((sum,[k,v])=>sum+v,0);
 assert.equal(pass,Number(summary[1]));
 assert.equal(pass+fail,324,'No original test may silently be skipped');
 const markers=[...(r.stdout||'').matchAll(/^QA1685_NARROW_EXACT_SOURCE_OWNER_VM_CONTEXT (.+)$/gm)].map(x=>JSON.parse(x[1]));
 return {lane,preload,outcomes,pass,fail,markers};
}
function decrement(m,key){
 assert.equal(m.get(key),1,'Unexpected duplicate or absent targeted case '+key);
 m.delete(key);
}
const report=[];
for(const [lane,lines] of [['ORIGINAL',[769,5613]],['ADAPTED',[756,5600]]]){
 const old=testCase(lane,false),next=testCase(lane,true);
 assert.equal(old.pass,231);assert.equal(old.fail,93);
 assert.equal(next.pass,233);assert.equal(next.fail,91);
 assert.equal(old.markers.length,0);
 assert.equal(next.markers.length,2,'More or fewer than two original case contexts changed');
 assert.deepEqual(next.markers.map(x=>x.testSourceLine).sort((a,b)=>a-b),lines);
 assert.ok(next.markers.every(x=>x.lane===lane));
 for(const name of changed){
  decrement(old.outcomes,'FAIL:'+name);
  decrement(next.outcomes,'PASS:'+name);
 }
 assert.deepEqual([...old.outcomes].sort((a,b)=>a[0].localeCompare(b[0])),
  [...next.outcomes].sort((a,b)=>a[0].localeCompare(b[0])),
  'One of the other 322 original G16 case outcomes changed');
 report.push({lane,originalPassing:231,originalFailing:93,
  sourceFaithfulContextPassing:233,sourceFaithfulContextFailing:91,
  other322OutcomeIdentitiesUnchanged:true,narrowContextLineNumbers:lines});
}
console.log('QA1685_FULL_ORIGINAL_G16_FROZEN_CONTEXT_PARITY '+JSON.stringify({
 schema:'skipeon-qa1685-324-original-frozen-G16-two-VM-dependency-fixes-with-zero-other-outcome-change-v1',
 sourceSHA256:sourceSHA,originalAssertionsUnchanged:true,
 pairedLanes:2,originalTotalPerLane:324,originalStillUnwaived:186,
 narrowedSourceContextTotalRemainingFailures:182,
 twoOriginalRedCasesReconciledPerLane:true,
 exactOther322CaseOutcomesUnchanged:true,
 twoFailedCaseNames:[...changed],noAuthenticatedSends:true,
 mandatoryFullG16StillFailed:true,release:'BLOCKED',report
}));