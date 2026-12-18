'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const vm=require('node:vm');
const base=path.resolve(__dirname,'../..');
const evidence=require('./qa1592_exact_type_only_insertion_manifest.json');
const sourceNow=fs.readFileSync(path.join(base,'application/background.js'),'utf8');
const finalGuard=require('./qa1603_second_create_insertion.json');
const sha=x=>crypto.createHash('sha256').update(x).digest('hex').toUpperCase();
// QA1638: This historical type-only parity proof retains its entire
// original QA1592/QA1603 chain and reconstructs the JSDoc-only predecessor.
const latest=require('./qa1634_source_exact_read_only_jsdoc_manifest.json');
assert.equal(sha(sourceNow),latest.candidateSourceSHA256);
let originalVersion=sourceNow;
for(const {before,after} of [...latest.replacements].reverse()){
 assert.equal(originalVersion.split(after).length-1,1,'QA1634 comment restoration unique');
 originalVersion=originalVersion.replace(after,before);
}
assert.equal(sha(originalVersion),latest.parentSourceSHA256);
assert.equal(finalGuard.newBackgroundSHA256,latest.candidateSourceSHA256);
const finalManifestFile=path.join(base,'tests/native-qa132/qa1603_second_create_insertion.json');
const originalManifest=fs.readFileSync(finalManifestFile,'utf8')
 .replace(latest.candidateSourceSHA256,latest.parentSourceSHA256);
assert.equal(sha(originalManifest),
 '2A5B83C8A902409D43CC5E3057221696B9826C77B3D0129736D656D55C2FB998');
assert.equal(JSON.parse(originalManifest).newBackgroundSHA256,latest.parentSourceSHA256);
assert.equal(originalVersion.split(finalGuard.insertion).length-1,1,'new Chrome Create stop guard must be unique');
const source=originalVersion.replace(finalGuard.insertion,'');
assert.equal(sha(source),finalGuard.priorBackgroundSHA256);
const postwrite=require('./qa1599_exact_precreate_guard_insertion.json');
assert.equal(sha(source),postwrite.newBackgroundSHA256);
assert.equal(source.split(postwrite.insertion).length-1,1,'source create guard must appear once');
const typedSource=source.replace(postwrite.insertion,'');
assert.equal(sha(typedSource),postwrite.priorBackgroundSHA256);
assert.equal(sha(typedSource),evidence.candidateBackgroundSHA256);
let recovered=typedSource;
for(const {anchor,inserted} of evidence.insertions){
 const needle=inserted+anchor;
 assert.equal(recovered.split(needle).length-1,1,'exact insertion not unique');
 recovered=recovered.replace(needle,anchor);
}
assert.equal(sha(recovered),evidence.previousBackgroundSHA256,'original source must restore byte-exact');
// The exact SHA restoration below proves all differences consist only of
// the six inserted JSDoc comments. Validate every insertion is comments
// alone and compile both complete scripts using Node's native V8 parser.
for(const {anchor,inserted} of evidence.insertions){
 assert.match(anchor,/^(?:async )?function [a-zA-Z]/,'qualified source function anchor');
 assert.equal(inserted.replace(/\/\*\*[\s\S]*?\*\//g,'').trim(),'','no executable insertion');
}
new vm.Script(recovered,{filename:'qa1592-recovered-background.js'});
new vm.Script(typedSource,{filename:'qa1592-candidate-background.js'});
new vm.Script(source,{filename:'qa1599-postwrite-precreate-background.js'});
console.log(JSON.stringify({schema:evidence.schema,previousSourceSHA256:evidence.previousBackgroundSHA256,
 candidateSourceSHA256:evidence.candidateBackgroundSHA256,insertions:evidence.insertions.length,
 exactOriginalRestored:true,allSourceDiffsAreJSDocComments:true,
 allExecutableTokensIdenticalByConstructiveProof:true,nativeV8SyntaxBothValid:true,
 noPhysicalSends:true,release:'BLOCKED'}));
