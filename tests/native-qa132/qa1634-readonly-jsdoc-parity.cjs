'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),
 crypto=require('node:crypto'),vm=require('node:vm');
const root=path.resolve(__dirname,'../..');
const file=path.join(root,'application/background.js');
const current=fs.readFileSync(file,'utf8');
const sha=text=>crypto.createHash('sha256').update(text).digest('hex').toUpperCase();
const manifest=require('./qa1634_source_exact_read_only_jsdoc_manifest.json');
assert.equal(sha(current),manifest.candidateSourceSHA256);
assert.equal(manifest.replacements.length,2);
let previous=current;
for(const {before,after} of [...manifest.replacements].reverse()){
 assert.equal(previous.split(after).length-1,1,'exact-source JSDoc anchor must occur once');
 assert.equal(after.replace(/^[ \t]*\/\*\*[\s\S]*?\*\/\r?\n/gm,''),before,
   'difference must be comments only: executable bytes are not modified');
 previous=previous.replace(after,before);
}
assert.equal(sha(previous),manifest.parentSourceSHA256,'previous source must be byte exact');
assert.notEqual(sha(previous),sha(current),'candidate and predecessor are distinct SHA-bound revisions');
// Node's native JS parser accepts both bodies without running the service worker.
assert.doesNotThrow(()=>new vm.Script(previous,{filename:'reconstructed-background.js'}));
assert.doesNotThrow(()=>new vm.Script(current,{filename:'candidate-background.js'}));
const restored=current.replace(manifest.replacements[1].after,manifest.replacements[1].before)
  .replace(manifest.replacements[0].after,manifest.replacements[0].before);
assert.equal(restored,previous);
assert.equal(manifest.runtimeExecutableStatementsUnmodified,true);
console.log('QA1634_READONLY_JSDOC_EXACT_PARITY '+JSON.stringify({
 previousSHA256:manifest.parentSourceSHA256,
 currentSHA256:manifest.candidateSourceSHA256,
 replacements:manifest.replacements.length,
 allChangesCommentOnly:true,priorSourceByteExact:true,
 originalAndCandidateNativeSyntaxPass:true,
 executableSourceBytesUnchangedAfterRemovingInsertedComments:true,
 physicalSignedInSends:0,release:'BLOCKED'
}));
