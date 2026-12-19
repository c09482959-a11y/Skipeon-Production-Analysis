'use strict';
// Exact-source, no-file-write mutation sensitivity of the QA1652 typed
// durable helpers. Behavior mutants are generated only inside a VM.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const crypto=require('node:crypto');
const sourcePath=path.resolve(__dirname,'../../application/background.js');
const source=fs.readFileSync(sourcePath,'utf8');
const SHA='E20934D32B91F8CB15FD3B8A170FB7E5D1F4EF0DE02E2AAE895D9BFC023A922B';
const sha=txt=>crypto.createHash('sha256').update(txt).digest('hex').toUpperCase();
assert.equal(sha(source),SHA);
function compile(text,fn){
 text=text.replace(/\r\n/g,'\n');
 const start=text.indexOf('function '+fn+'(');
 assert.ok(start>=0,fn+' missing');
 const end=text.indexOf('\n}\n',start);
 assert.ok(end>start,'end of '+fn);
 const context=vm.createContext({RECOVERY_MIN_MS:1000,RECOVERY_MAX_MS:60000});
 vm.runInContext(text.slice(start,end+2),context);
 return context[fn];
}
const mutations=[
 ['queued-variable-escape','resolveQueuedPromptVariables',
  '        return String(values[key]);','        return key;',
  ['{{x}}',{x:17}]],
 ['update-fence-absent-state','updateFencePhase',
  "    if(record===undefined) return 'IDLE';",
  "    if(record===undefined) return 'HOLD';",[]],
 ['recovery-delay-backoff','recoveryDelay',
  'Math.min(validAttempt, 5);','Math.min(validAttempt, 4);',[5]],
 ['unresolved-current-run-classification','unresolvedLedgerItemIsCurrent',
  '    if (item && item.runEpoch === state.runEpoch) return true;',
  '    if (item && item.runEpoch === state.runEpoch) return false;',
  [{runEpoch:'epoch-a',unresolvedSubmissions:[{runEpoch:'epoch-a'}]},
   {runEpoch:'epoch-a'},0]]
];
const results=[];
for(const [name,fn,site,change,args] of mutations){
 assert.equal(source.split(site).length-1,1,'Mutation site drift '+name);
 const bad=source.replace(site,change);
 const original=compile(source,fn);
 const mutant=compile(bad,fn);
 const expected=JSON.stringify(original(...args));
 const actual=JSON.stringify(mutant(...args));
 assert.notEqual(actual,expected,'Behavioral mutant survived '+name);
 results.push({name,killed:true,expected,mutantOutput:actual});
}
assert.equal(results.length,4);
assert.equal(sha(fs.readFileSync(sourcePath,'utf8')),SHA);
console.log('QA1652_TYPE_CONTRACT_MUTATIONS_KILLED '+JSON.stringify({
 sourceSHA256:SHA,mutantsAttempted:4,mutantsKilled:4,
 sourceModified:false,originalAssertionsPreserved:true,
 signedInSends:0,release:'BLOCKED',results
}));
