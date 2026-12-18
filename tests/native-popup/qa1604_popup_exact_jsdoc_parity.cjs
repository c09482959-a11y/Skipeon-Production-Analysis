'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),
crypto=require('node:crypto'),vm=require('node:vm');
const root=path.resolve(__dirname,'../..');
const m=require('./qa1604_exact_parameter_contract_manifest.json');
const successor=require('./qa1607_canonical_edit_jsdoc_manifest.json');
const guard=require('./qa1612_source_guard_manifest.json');
const sha=x=>crypto.createHash('sha256').update(x).digest('hex').toUpperCase();
const upstream=require('./qa1617_source_selection_manifest.json');
const latestManifest=require('./qa1625_source_boundary_manifest.json');
const newestGuard=require('./qa1628_source_dense_manifest.json');
const currentDisk=fs.readFileSync(path.join(root,'application/popup.js'),'utf8');
assert.equal(sha(currentDisk),newestGuard.newPopupSHA256);
let currentSource=currentDisk;
for(const {before,after} of [...newestGuard.replacements].reverse()){
 assert.equal(currentSource.split(after).length-1,1,'QA1628 source restoration unique');
 currentSource=currentSource.replace(after,before);
}
assert.equal(sha(currentSource),newestGuard.previousPopupSHA256);
assert.equal(sha(currentSource),latestManifest.newPopupSHA256);
let latestSource=currentSource;
for(const {before,after} of [...latestManifest.replacements].reverse()){
 assert.equal(latestSource.split(after).length-1,1,'latest source delta must occur exactly once');
 latestSource=latestSource.replace(after,before);
}
assert.equal(sha(latestSource),latestManifest.previousPopupSHA256);
assert.equal(sha(latestSource),upstream.newPopupSHA256);
let sourceNow=latestSource;
for(const {before,after} of [...upstream.replacements].reverse()){
 assert.equal(sourceNow.split(after).length-1,1,'new source change must be unique');
 sourceNow=sourceNow.replace(after,before);
}
assert.equal(sha(sourceNow),upstream.previousPopupSHA256);

assert.equal(sha(sourceNow),guard.newPopupSHA256);
assert.equal(sourceNow.split(guard.after).length-1,1,'malformed input guard unique');
const latest=sourceNow.replace(guard.after,guard.before);
assert.equal(sha(latest),guard.priorPopupSHA256);
// The historical QA1604 subject is reconstructed from its later JSDoc-only
// successor before evaluating ANY original QA1604 assertions.
assert.equal(sha(latest),successor.newPopupSHA256);
const latestInsertion=successor.insertion+successor.anchor;
assert.equal(latest.split(latestInsertion).length-1,1,
 'canonical edit type contract appears exactly once');
assert.equal(successor.insertion.replace(/\/\*\*[\s\S]*?\*\//g,'').trim(),'',
 'successor must contain JSDoc alone');
const current=latest.replace(latestInsertion,successor.anchor);
assert.equal(sha(current),successor.priorPopupSHA256,
 'immediate predecessor must restore byte-exact');
assert.equal(sha(current),m.candidatePopupSHA256);
let old=current;
for(const {anchor,inserted} of m.insertions){
 const exact=inserted+anchor;
 assert.equal(old.split(exact).length-1,1,'exact JSDoc insertion must be unique');
 assert.equal(inserted.replace(/\/\*\*[\s\S]*?\*\//g,'').trim(),'','only JSDoc comments allowed');
 old=old.replace(exact,anchor);
}
assert.equal(sha(old),m.previousPopupSHA256,'popup source must restore byte-exact');
new vm.Script(old,{filename:'prior-popup.js'});
new vm.Script(current,{filename:'typed-popup.js'});
console.log('QA1604_POPUP_EXACT_PARITY '+JSON.stringify({
  candidatePopupSHA256:m.candidatePopupSHA256,
  previousPopupSHA256:m.previousPopupSHA256,
  identicalExecutableTokensByConstructiveProof:true,
  exactOriginalRestored:true,addedJSDocBlocks:m.insertions.length,
  physicalSends:0,release:'BLOCKED'
}));
