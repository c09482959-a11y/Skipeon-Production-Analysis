'use strict';
const fs=require('node:fs'),path=require('node:path'),cp=require('node:child_process'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../..'),bg=path.join(root,'application/background.js');
const hash=x=>crypto.createHash('sha256').update(fs.readFileSync(x)).digest('hex').toUpperCase();
const expectedBG='E301F48F3B5CCCCE6AD618818182767887DA0FE7551DA9FD946A5C9A73AABE28';
assert.equal(hash(bg),expectedBG);
assert.equal(hash(path.join(root,'tests/g16/background.js')),expectedBG,'G16 must run on exact QA1688 code bytes');
const improvements=new Set([
 'Durable pre-click write occurs before any injected send attempt',
 'Durable positive Send acknowledgment commits WAITING before modifying active worker',
 'Unknown phase with latched possible Send stays held without resetting to READY or replay',
 'Unknown phase with pending intent-only evidence preserves unresolved Send without replay'
]);
const originalG16={
 ORIGINAL:'D490113A0BEF31A8D1BFAEE787A6650D9F11AA4FDFCA9EA19E52DDC1BCDF281D',
 ADAPTED:'9372478DC7999E7C6FB0A4E89CE1A02F49DF8EEE1E4EA99E9C99B7AD449A995C'
};
const first=path.join(root,'tests/native-qa132/qa1689_narrow_original_vm_send_owner_preload.cjs');
const second=path.join(root,'tests/native-qa132/qa1689_narrow_unknown_phase_browser_context.cjs');
function getOutcome(stdout,stderr){
 const m=new Map();
 function mark(status,title){const k=status+':'+title;m.set(k,(m.get(k)||0)+1);}
 for(const found of stdout.matchAll(/^PASS (.+?)\r?$/gm))mark('PASS',found[1]);
 for(const found of stderr.matchAll(/^FAIL (.+?) (?:AssertionError\s*\[ERR_ASSERTION\]|TypeError|ReferenceError|SyntaxError|Error):/gm))mark('FAIL',found[1]);
 const summary=/REGRESSION RESULTS:\s*(\d+)\/(\d+) passed/.exec(stdout);
 assert.ok(summary,'324 frozen tests did not complete');
 assert.equal(Number(summary[2]),324,'Frozen tests omitted');
 assert.equal([...m.values()].reduce((a,b)=>a+b,0),324,'Unexpected duplicate/missing G16 test identity');
 assert.equal([...m].filter(([k])=>k.startsWith('PASS:')).reduce((n,[,v])=>n+v,0),Number(summary[1]));
 return {map:m,passed:Number(summary[1])};
}
function run(lane,context){
 const fixture=path.join(root,'tests/g16',lane,'queue_regression_tests.js');
 assert.equal(hash(fixture),originalG16[lane]);
 const env={...process.env,QA1683_CURRENT_SOURCE:bg,QA1689_CANDIDATE_SOURCE:bg};
 delete env.SKI_QUEUE_CASE_ORDINAL;delete env.QA1689_FAULT;
 const args=context?['--require',first,'--require',second,fixture]:[fixture];
 const proc=cp.spawnSync(process.execPath,args,{cwd:root,env,encoding:'utf8',maxBuffer:16*1024*1024,timeout:135000,windowsHide:true});
 assert.equal(proc.status,1,'Full frozen G16 still contains unwaived mandatory failures');
 const stdout=proc.stdout||'',stderr=proc.stderr||'';
 const outcome=getOutcome(stdout,stderr);
 return {outcome,stdout,stderr};
}
function removeOne(m,k){
 assert.equal(m.get(k),1,'Original expected target case must occur exactly once: '+k);
 m.delete(k);
}
const report=[];
for(const [lane,expectedLines] of [['ORIGINAL',[769,5613,6091,7092]],['ADAPTED',[756,5600,6078,7079]]]){
 const frozen=run(lane,false),narrow=run(lane,true);
 assert.equal(frozen.outcome.passed,231);
 assert.equal(narrow.outcome.passed,235);
 const labels=[...narrow.stdout.matchAll(/^QA168(?:5_NARROW_EXACT_SOURCE_OWNER_VM_CONTEXT|9_NARROW_G16_LEGACY_CHROME_OWNER) (.+?)\r?$/gm)]
  .map(x=>JSON.parse(x[1]));
 // Both independent adapters must execute exactly the two permitted cases.
 const markerLines=labels.map(x=>x.testSourceLine??x.originalTestSourceLine).sort((a,b)=>a-b);
 assert.deepEqual(markerLines,expectedLines.slice().sort((a,b)=>a-b),'A VM context outside four exact original test calls was changed');
 const old=new Map(frozen.outcome.map),cur=new Map(narrow.outcome.map);
 for(const name of improvements){removeOne(old,'FAIL:'+name);removeOne(cur,'PASS:'+name);}
 assert.deepEqual([...old].sort((a,b)=>a[0].localeCompare(b[0])),[...cur].sort((a,b)=>a[0].localeCompare(b[0])),
   'One of the other 320 original G16 tests changed');
 report.push({lane,frozenOriginalPassed:231,frozenOriginalFailures:93,
  exactCurrentSourceIsolatedContextPassed:235,remainingIsolatedContextFailures:89,
  originalCasesWhosePreconditionsWereRestored:4,other320OutcomesUnchanged:true});
}
console.log('QA1689_FULL_G16_SOURCE_CONTEXT_PARITY '+JSON.stringify({
 schema:'skipeon-qa1689-324-original-and-adapted-four-legacy-precondition-red-green-without-assertion-edits-v1',
 actualSourceSHA256:expectedBG,originalFrozenTestBytesUnchanged:true,
 exactSourceTrueBrowserOwnerAndSessionStopRequired:true,
 mandatoryUnmodifiedFrozenStillFailsPerLane:93,diagnosticIsolatedContextStillFailsPerLane:89,
 originalCaseOutcomesAlteredOnlyFourPerLane:true,noInstalledProductionMutation:true,
 physicalSends:0,release:'BLOCKED',report
}));