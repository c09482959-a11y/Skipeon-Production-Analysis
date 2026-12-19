'use strict';
// Full-file, immutable-parent source equivalence for QA1650 worker typing.
// The only behavioral expression change is a redundant typeof-number guard.
// This test never reads the installed Chrome profile and cannot send a prompt.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const cp=require('node:child_process');
const path=require('node:path');
const crypto=require('node:crypto');
const root=path.resolve(__dirname,'../..');
const sourcePath=path.join(root,'application/background.js');
const sha=data=>crypto.createHash('sha256').update(data).digest('hex').toUpperCase();
const originalHash='05A366014F40B5F60AFB2849CACE5A9A7BD1F118F17D9E4B31D15A1377357159';
const candidateHash='9E926462A19A0A10516588FFD32385D3E8A6750CA1CC44A179B51813200CCA7E';
const previousFile=process.argv[2];
const original=previousFile?fs.readFileSync(previousFile,'utf8'):
 cp.execFileSync('git',['show','49924ebce23c085201bb2c04a687a27a88fa16ed:application/background.js'],
  {cwd:root,encoding:'utf8',windowsHide:true,maxBuffer:8*1024*1024});
const candidate=fs.readFileSync(sourcePath,'utf8');
assert.equal(sha(original),originalHash);
assert.equal(sha(candidate),candidateHash);
const edits=[
 ['let lockedTabId = null;','/** @type {number | null} */\nlet lockedTabId = null;'],
 ['let executionPromise = null;','/** @type {Promise<void> | null} */\nlet executionPromise = null;'],
 ['let lastStateFingerprint = null;','/** @type {string | null} */\nlet lastStateFingerprint = null;'],
 ['let productionUpdatePending=null;','/** @type {Promise<string> | null} */\nlet productionUpdatePending=null;'],
 ['function sameDurableSerializedOwners(left, right) {',
  '/** @param {unknown} left @param {unknown} right @returns {boolean} */\nfunction sameDurableSerializedOwners(left, right) {'],
 ['function classifyDevelopmentRecoveryIssue(reason) {',
  '/** @param {unknown} reason @returns {string} */\nfunction classifyDevelopmentRecoveryIssue(reason) {'],
 ['let offscreenCreating = null;','/** @type {Promise<void> | null} */\nlet offscreenCreating = null;'],
 ['    let preflightPriorityNonce=null;','    /** @type {string | null} */\n    let preflightPriorityNonce=null;'],
 ['let liveDiagnosticPending=null,liveDiagnosticDirty=false;',
  '/** @type {Promise<unknown> | null} */\nlet liveDiagnosticPending=null;\nlet liveDiagnosticDirty=false;'],
 ['memoryTabBound:Number.isSafeInteger(lockedTabId)&&lockedTabId>=0,',
  "memoryTabBound:typeof lockedTabId==='number'&&\n                Number.isSafeInteger(lockedTabId)&&lockedTabId>=0,"]
];
let rebuilt=candidate.replace(/\r\n/g,'\n');
for(let i=edits.length-1;i>=0;i--){
 const [before,after]=edits[i];
 assert.equal(rebuilt.split(after).length-1,1,'Source delta drift '+i);
 rebuilt=rebuilt.replace(after,before);
}
assert.equal(rebuilt,original.replace(/\r\n/g,'\n'),
 'QA1650 may not modify anything other than nine JSDoc type contracts and one safe null guard');
const testValues=[
 null,undefined,false,true,-1,0,1,2,1.25,Number.NaN,
 Number.POSITIVE_INFINITY,Number.NEGATIVE_INFINITY,
 '', '0', '17', [],{},[3],1n,Symbol('scope')
];
for(const value of testValues){
 const old=Number.isSafeInteger(value)&&value>=0;
 const next=typeof value==='number'&&Number.isSafeInteger(value)&&value>=0;
 assert.equal(old,next,'Read-only memoryTabBound must be equivalent');
}
const mutant=value=>typeof value==='number'&&value>=0;
assert.notEqual(mutant(1.5),Number.isSafeInteger(1.5)&&1.5>=0,
 'Behavior mutation must be observable');
assert.equal(sha(fs.readFileSync(sourcePath)),candidateHash);
console.log('QA1650_WORKER_RUNTIME_PARITY '+JSON.stringify({
 sourceQA1649SHA256:originalHash,sourceQA1650SHA256:candidateHash,
 typesAdded:9,guardEquivalenceCases:testValues.length,
 originalRuntimeSourceReconstructedExactly:true,
 guardMutationKilled:true,signedInSends:0,release:'BLOCKED'
}));
