'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path'),crypto=require('node:crypto');
const src=fs.readFileSync(path.resolve(__dirname,'../../application/popup.js'),'utf8');
assert.equal(crypto.createHash('sha256').update(src).digest('hex').toUpperCase(),'E460F52A40CBAD580222711D67D03B565C8F24A80B2394E6F717F6107D41DE39');
const start=src.indexOf('    function displayToggle(button, enabled, prefix) {');
const end=src.indexOf('    async function refreshDiagnosticPublisher(',start);
assert.ok(start>0 && end>start);
const body=src.slice(start,end);
assert.ok(body.includes('Object.hasOwn(statusLabels, repairPhase)'));
assert.ok(!body.includes('statusLabels[selfRepairTask.phase]'));
const kinds=['PREPARED','TAB_CREATE_RESERVED','TAB_CREATED','PRE_SEND_RECOVERY_EXHAUSTED','SEND_RESERVED','PROMPT_ACKNOWLEDGED','SEND_OUTCOME_UNCERTAIN'];
function validate(phase,enabled){
 const button=()=>({setAttribute(){},textContent:''});
 const context={
  repeatContinuously:true,autoGenerateNames:true,detailedDiagnostics:false,
  selfRemediationEnabled:enabled,selfRepairTask:phase===null?null:{phase},
  runModeToggle:button(),autoNamesToggle:button(),diagnosticToggle:button(),
  selfRepairToggle:button(),selfRepairStatus:{textContent:''},
  manualNameInput:{style:{display:''}},Object};
 vm.createContext(context);
 const run=vm.runInContext(body+'\nrefreshOptions',context);
 run();
 return context.selfRepairStatus.textContent;
}
let valid=0,invalid=0;
for(const phase of kinds){const label=validate(phase,true);assert.ok(!label.includes('Automatic repair ready'));valid++;}
for(const phase of ['constructor','toString','__proto__','valueOf','prototype','unknown','',0,false,{},[],null]){
 const label=validate(phase,true);
 assert.equal(label,'Automatic repair ready; normal queue is separate.',String(phase));invalid++;
}
assert.equal(validate('PREPARED',false),'Automatic repair requests disabled.');
console.log(JSON.stringify({schema:'qa1586-popup-self-repair-status-allowlist-v1',positive:valid,negative:invalid,disabled:1,total:valid+invalid+1,sourceExact:true,authSends:0}));
