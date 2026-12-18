'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),
crypto=require('node:crypto'),vm=require('node:vm');
const root=path.resolve(__dirname,'../..');
const m=require('./qa1607_canonical_edit_jsdoc_manifest.json');
const guard=require('./qa1612_source_guard_manifest.json');
const sha=s=>crypto.createHash('sha256').update(s).digest('hex').toUpperCase();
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
const latest=sourceNow;
assert.equal(sha(latest),guard.newPopupSHA256);
assert.equal(latest.split(guard.after).length-1,1,'new edit input guard must be unique');
const src=latest.replace(guard.after,guard.before);
assert.equal(sha(src),guard.priorPopupSHA256);
assert.equal(sha(src),m.newPopupSHA256);
const exact=m.insertion+m.anchor;
assert.equal(src.split(exact).length-1,1,'contract insertion must appear once');
assert.equal(m.insertion.replace(/\/\*\*[\s\S]*?\*\//g,'').trim(),'','JSDoc-only source change');
const prev=src.replace(exact,m.anchor);
assert.equal(sha(prev),m.priorPopupSHA256,'prior executable popup must restore exactly');
const start=src.indexOf('const canonical = Array.isArray(saved.messages)');
const parity=src.indexOf('canonical.some((value, index) => value !== messages[index])',start);
const call=src.indexOf('const next = transform([...canonical]);',parity);
assert.ok(start>=0&&parity>start&&call>parity&&call-parity<450,
 'canonical input validated against string editor before transform');
new vm.Script(src,{filename:'qa1607-popup.js'});
new vm.Script(prev,{filename:'qa1604-popup.js'});
console.log('QA1607_CANONICAL_EDIT_PARITY '+JSON.stringify({
 previousPopupSHA256:m.priorPopupSHA256,candidatePopupSHA256:m.newPopupSHA256,
 originalRestoredByteExact:true,canonicalInputElementwiseVerified:true,
 allExecutableTokensIdentical:true,physicalAuthenticatedSends:0,release:'BLOCKED'}));
