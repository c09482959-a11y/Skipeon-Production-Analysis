'use strict';
// QA1656 executable behavior equivalence and source-exact type-only audit.
// Uses the immutable parent tree; no real profile, Send or installed mutation.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const cp=require('node:child_process');
const vm=require('node:vm');
const crypto=require('node:crypto');
const root=path.resolve(__dirname,'../..');
const sourceSHA='70B759C49C31E54A6982C1D25A83C6C975D86C7B2011ED815EC88B688413AC44';
const parentSHA='F279C3022C436CCC6EAC3B14F9E1360EF68A57DA1C06F86B8A58B7EE1FF2E7C4';
const sha=x=>crypto.createHash('sha256').update(x).digest('hex').toUpperCase();
const original=process.argv[2]
  ? fs.readFileSync(process.argv[2],'utf8')
  : cp.execFileSync('git',['show','dac0fbf5765038258293a01d6e7f553b459110cd:application/background.js'],
    {cwd:root,encoding:'utf8',windowsHide:true,maxBuffer:8*1024*1024});
const candidate=fs.readFileSync(path.join(root,'application/background.js'),'utf8');
assert.equal(sha(original),parentSHA,'Immutable QA1655 parent not available');
assert.equal(sha(candidate),sourceSHA,'Candidate exact source mismatch');
const approvedInsertions=[
 ["function normalizeSameOriginNavigationEvidence(value) {",
  "/** @param {string} value @returns {string | null} */\nfunction normalizeSameOriginNavigationEvidence(value) {"],
 ["async function inspectParkedUpdateFenceLocked(d,generation,bindingHash) {",
  "/** @param {number} generation @param {string} bindingHash */\nasync function inspectParkedUpdateFenceLocked(d,generation,bindingHash) {"],
 ["async function withPageReadDeadline(promise, owner, deadlineMs = 20000) {",
  "/** @param {string} owner */\nasync function withPageReadDeadline(promise, owner, deadlineMs = 20000) {"],
 ["async function readAutomationTabWithDeadline(tabId, scope, deadlineMs=8000) {",
  "/** @param {number} tabId @param {string} scope */\nasync function readAutomationTabWithDeadline(tabId, scope, deadlineMs=8000) {"],
 ["async function lightweightTabReadiness(tabId) {",
  "/** @param {number} tabId */\nasync function lightweightTabReadiness(tabId) {"],
 ["async function writeSkipeonDevLogFile(relativePath, body) {",
  "/** @param {string} relativePath @param {string} body */\nasync function writeSkipeonDevLogFile(relativePath, body) {"],
 ["function notifyPopup(action, extra = {}) {",
  "/** @param {string} action */\nfunction notifyPopup(action, extra = {}) {"],
 ["function developmentTurnLogFile(runEpoch, cycle, ordinal, occurrenceId) {",
  "/** @param {string} runEpoch @param {number} cycle @param {number} ordinal @param {string} occurrenceId */\nfunction developmentTurnLogFile(runEpoch, cycle, ordinal, occurrenceId) {"],
 ["function selfRepairSafeNumber(value) {",
  "/** @param {number} value @returns {number} */\nfunction selfRepairSafeNumber(value) {"],
 ["function stableSameOriginNavigationTab(tab, expectedId, route) {",
  "/** @param {number} expectedId @param {string | null} route */\nfunction stableSameOriginNavigationTab(tab, expectedId, route) {"],
 ["function ackPathBackoffMs(rounds) {",
  "/** @param {number} rounds @returns {number} */\nfunction ackPathBackoffMs(rounds) {"],
 ["async function dispatchEvidenceDigest(prompt) {",
  "/** @param {string} prompt */\nasync function dispatchEvidenceDigest(prompt) {"],
 ["function archivedTabSessionProofKey(nonce) {",
  "/** @param {string} nonce */\nfunction archivedTabSessionProofKey(nonce) {"],
 ["function latchedSendNegativeObservationBudgetMs(message) {",
  "/** @param {string} message */\nfunction latchedSendNegativeObservationBudgetMs(message) {"],
 ["function trustedExtensionDocumentSender(sender, pageName) {",
  "/** @param {string} pageName */\nfunction trustedExtensionDocumentSender(sender, pageName) {"],
 ["function developmentLogBody(state, eventItems, kind) {",
  "/** @param {string} kind */\nfunction developmentLogBody(state, eventItems, kind) {"],
 ["    const read=async key=>(await chrome.storage.local.get([key]))[key]??null;",
  "    /** @param {string} key */\n    const read=async key=>(await chrome.storage.local.get([key]))[key]??null;"]
];
let rebuilt=candidate;
for(const [before,after] of approvedInsertions){
 assert.equal(rebuilt.split(after).length-1,1,'Approved type insertion not unique');
 rebuilt=rebuilt.replace(after,before);
}
assert.equal(rebuilt,original,'Executable source drift beyond 17 approved type comments');
function canonicalFunc(body,name){
 const marker='const canonical='+name+'=>';
 const start=body.indexOf(marker);
 assert.ok(start>=0);
 const tail=body.slice(start);
 const end=name==='value'?tail.indexOf(':value;'):tail.indexOf(':v;');
 assert.ok(end>0,'Missing exact canonical expression terminator');
 const statement=tail.slice(0,end+(name==='value'?7:3));
 return vm.runInNewContext(statement+'\ncanonical;');
}
function normalizeFunc(body){
 const start=body.indexOf('function normalizeChatTargetUrl(value) {');
 assert.ok(start>=0);
 const tail=body.slice(start);
 const end=tail.indexOf('\n}\n');
 assert.ok(end>0);
 return vm.runInNewContext('('+tail.slice(0,end+2)+')',{URL});
}
const canonicalOld=[canonicalFunc(original,'value'),canonicalFunc(original,'v')];
const canonicalNew=[canonicalFunc(candidate,'value'),canonicalFunc(candidate,'v')];
const normalOld=normalizeFunc(original),normalNew=normalizeFunc(candidate);
const values=[
 null,undefined,true,false,0,-0,1,-1,42,Number.NaN,Infinity,-Infinity,
 '', 'abc', [],[0,1,2],{}, {z:1,a:2}, {nested:{z:9,a:1},list:[{z:2,a:1}]},
 [{z:3,a:7},{z:5,a:2}], {arr:[],nested:[null,false]},
 {str:'a\nb',unicode:'é'}, {deep:{more:{z:[1,2],a:null}}}
];
for(let i=0;i<150;i++){
 values.push({z:i,a:{y:i*i,x:[{right:i+1,left:i-1},null]},arr:[i,i%2?'a':'b']});
}
let comparisons=0;
for(let mode=0;mode<2;mode++){
 for(const sample of values){
  const expected=canonicalOld[mode](sample);
  const actual=canonicalNew[mode](sample);
  assert.equal(JSON.stringify(actual),JSON.stringify(expected),
    'Canonical serialized result diverged');
  if(actual===null || typeof actual!=='object')
    assert.ok(Object.is(actual,expected),'Canonical primitive diverged');
  comparisons++;
 }
 for(let i=0;i<40;i++){
  const a={z:i,a:{back:i+2,front:i-1}};
  const b={a:{front:i-1,back:i+2},z:i};
  assert.equal(JSON.stringify(canonicalNew[mode](a)),JSON.stringify(canonicalNew[mode](b)),
    'Canonical nested key-order independence');
  comparisons++;
 }
}
const urls=[
 null,undefined,'','http://chatgpt.com/','https://example.com/c/abc',
 'https://chatgpt.com/','https://chatgpt.com/c/real',
 'https://chatgpt.com/c/real?mode=1#top',
 'https://chatgpt.com/settings','https://chatgpt.com/share/123',
 'https://chatgpt.com/uc/aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
 'https://chatgpt.com/uc/invalid','not a url','https://chatgpt.com/gpts',
 new URL('https://chatgpt.com/c/abc')]
for(let i=0;i<70;i++){
 urls.push('https://chatgpt.com/c/test-'+i+'?index='+i+'#frag');
 urls.push('https://example.org/c/test-'+i);
}
for(const v of urls){
 assert.equal(normalNew(v),normalOld(v),'Chat URL normalization changed');
 comparisons++;
}
const mutant=candidate.replace("if (url.origin !== 'https://chatgpt.com') return null;",
 "if (url.origin !== 'https://example.com') return null;");
assert.notEqual(mutant,candidate,'Mutation was not applied');
assert.notEqual(normalizeFunc(mutant)('https://chatgpt.com/c/abc'),
 normalNew('https://chatgpt.com/c/abc'),
 'Wrong-origin authorization mutant must be killed');
assert.ok(comparisons>=530);
console.log('QA1656_TYPE_ONLY_SOURCE_PARITY '+JSON.stringify({
 candidateSourceSHA256:sourceSHA,immutableParentSHA256:parentSHA,
 exact17TypeOnlySourceEdits:true,comparisons,
 wrongOriginAuthorizationMutationKilled:true,installedProductionUntouched:true,
 signedInSends:0,release:'BLOCKED'
}));
