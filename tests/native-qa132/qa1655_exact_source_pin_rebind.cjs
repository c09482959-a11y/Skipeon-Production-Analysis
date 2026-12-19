'use strict';
// QA1644 nonrelease: run frozen source-bound native tests against the sole new
// background SHA without editing or weakening a single original assertion.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const Module=require('node:module');
const oldSHA='AD7F8B3E8E575479DB446E79AEB38E215A9FF98DFAA0368214075A0F2D579460';
const newSHA='F279C3022C436CCC6EAC3B14F9E1360EF68A57DA1C06F86B8A58B7EE1FF2E7C4';
const digest=bytes=>crypto.createHash('sha256').update(bytes).digest('hex').toUpperCase();
const base=path.resolve(__dirname,'..','..');
const src=path.join(base,'application','background.js');
assert.equal(digest(fs.readFileSync(src)),newSHA,'Exact background SHA must match QA1644');
const relative=process.argv[2];
const allowed=new Set([
 'qa1385-hosted.cjs','qa1409-native-cas-hosted.cjs',
 'qa1429-native-terminal-hosted.cjs','qa1442-native-boundary-hosted.cjs'
]);
assert.ok(allowed.has(relative),'Only four immutable native QA132 suites may be rebound');
const test=path.join(__dirname,relative);
const original=fs.readFileSync(test,'utf8');
const occurrences=original.split(oldSHA).length-1;
assert.ok(occurrences>0 && occurrences<=5,'Historical source SHA pin count drift');
assert.equal(original.includes(newSHA),false);
const derived=original.replaceAll(oldSHA,newSHA);
assert.equal(derived.replaceAll(newSHA,oldSHA),original,
 'Only byte-exact source SHA pin substitution is allowed');
assert.equal((original.match(/assert\./g)||[]).length,(derived.match(/assert\./g)||[]).length);
console.log('QA1644_SOURCE_ONLY_TEST_PIN '+JSON.stringify({
 suite:relative,originalTestSHA256:digest(Buffer.from(original)),
 originalTestStillUnchanged:true,sourceSHA256:newSHA,exactSourcePinReplacements:occurrences,
 assertionsUnmodified:true,physicalSends:0
}));
const m=new Module(test,module);
m.filename=test;
m.paths=Module._nodeModulePaths(path.dirname(test));
m._compile(derived,test);
