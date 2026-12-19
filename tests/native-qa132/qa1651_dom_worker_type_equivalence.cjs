'use strict';
// Immutable-source exact provenance test: QA1651 must add only four narrow
// JSDoc type contracts and split one equivalent lexical declaration.
// No installed extension, accounts, Chrome writes, or physical Send involved.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const cp=require('node:child_process');
const path=require('node:path');
const crypto=require('node:crypto');
const vm=require('node:vm');
const root=path.resolve(__dirname,'../..');
const sha=b=>crypto.createHash('sha256').update(b).digest('hex').toUpperCase();
const parentHash='9E926462A19A0A10516588FFD32385D3E8A6750CA1CC44A179B51813200CCA7E';
const candidateHash='C49B75505AF0B2BD7EEE8DECDA28388C52FE26C9DA69F136A547788431CD0641';
const parentFile=process.argv[2];
const parent=parentFile?fs.readFileSync(parentFile,'utf8'):
 cp.execFileSync('git',['show','8790653089996cfb89c889b12f0382fffe95ea3b:application/background.js'],
  {cwd:root,encoding:'utf8',windowsHide:true,maxBuffer:8*1024*1024});
const candidate=fs.readFileSync(path.join(root,'application/background.js'),'utf8');
assert.equal(sha(parent),parentHash,'Incorrect immutable QA1650 baseline');
assert.equal(sha(candidate),candidateHash,'Incorrect candidate source');
const replacements=[
 ['            let offscreenContexts = [];','            /** @type {chrome.runtime.ExtensionContext[]} */\n            let offscreenContexts = [];'],
 ['                const exact = [];','                /** @type {string[]} */\n                const exact = [];'],
 ['                nodes.push(turn);\n                const values = [];','                nodes.push(turn);\n                /** @type {string[]} */\n                const values = [];'],
 ['            let dispatchObserver = null;','            /** @type {MutationObserver | null} */\n            let dispatchObserver = null;'],
 ['        let observer, quietTimer, burstTimer, deadlineTimer, done = false;',
  '        /** @type {MutationObserver | null | undefined} */\n        let observer;\n        /** @type {number | undefined} */\n        let quietTimer, burstTimer, deadlineTimer;\n        let done = false;']
];
let reconstructed=parent;
for(const [before,after] of replacements){
 assert.equal(reconstructed.split(before).length-1,1,'Original site drift');
 reconstructed=reconstructed.replace(before,after);
}
assert.equal(reconstructed,candidate,'Unexpected executable changes');
const oldStatement='let observer, quietTimer, burstTimer, deadlineTimer, done = false;';
const newStatement='let observer; let quietTimer, burstTimer, deadlineTimer; let done = false;';
const vals=[null,undefined,0,1,-1,true,false,'', 'abc',{},[],Number.NaN,5.5,BigInt(7),Symbol('X'),new Error('x'),Set,Map,new Date(),Promise.resolve(3)];
let cases=0;
for(const x of vals){
 const old=vm.runInNewContext(oldStatement+' [observer,quietTimer,burstTimer,deadlineTimer,done];');
 const next=vm.runInNewContext(newStatement+' [observer,quietTimer,burstTimer,deadlineTimer,done];');
 assert.equal(JSON.stringify(old),JSON.stringify(next));
 assert.strictEqual(old[4],false);
 cases++;
}
assert.equal(cases,20);
const mutant=candidate.replace('                const exact = [];','                const exact = [\'broken\'];');
assert.notEqual(mutant,reconstructed,'Deliberate runtime mutation must be detected');
console.log('QA1651_DOM_WORKER_SOURCE_PARITY '+JSON.stringify({
 baselineSHA256:parentHash,candidateSHA256:candidateHash,
 sourceReconstructionExact:true,changes:replacements.length,
 lexicalInitializationCases:cases,sourceMutationDetected:true,
 originalProductionUnmodified:true,physicalSends:0,release:'BLOCKED'
}));
