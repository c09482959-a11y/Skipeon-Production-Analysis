'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const vm=require('node:vm');
const base=path.resolve(__dirname,'../..');
const evidence=require('./qa1592_exact_type_only_insertion_manifest.json');
const source=fs.readFileSync(path.join(base,'application/background.js'),'utf8');
const sha=x=>crypto.createHash('sha256').update(x).digest('hex').toUpperCase();
assert.equal(sha(source),evidence.candidateBackgroundSHA256);
let recovered=source;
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
new vm.Script(source,{filename:'qa1592-candidate-background.js'});
console.log(JSON.stringify({schema:evidence.schema,previousSourceSHA256:evidence.previousBackgroundSHA256,
 candidateSourceSHA256:evidence.candidateBackgroundSHA256,insertions:evidence.insertions.length,
 exactOriginalRestored:true,allSourceDiffsAreJSDocComments:true,
 allExecutableTokensIdenticalByConstructiveProof:true,nativeV8SyntaxBothValid:true,
 noPhysicalSends:true,release:'BLOCKED'}));
