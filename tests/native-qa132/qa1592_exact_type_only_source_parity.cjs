'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const espree=require('../../quality/node_modules/espree');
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
const tokenize=s=>espree.tokenize(s,{ecmaVersion:'latest',sourceType:'script'}).map(t=>[t.type,t.value]);
const before=tokenize(recovered),after=tokenize(source);
assert.equal(after.length,before.length,'executable token count changed');
for(let i=0;i<after.length;i++)assert.deepEqual(after[i],before[i],'runtime token changed at '+i);
console.log(JSON.stringify({schema:evidence.schema,previousSourceSHA256:evidence.previousBackgroundSHA256,
 candidateSourceSHA256:evidence.candidateBackgroundSHA256,insertions:evidence.insertions.length,
 executableTokens:after.length,exactOriginalRestored:true,allExecutableTokensIdentical:true,
 noPhysicalSends:true,release:'BLOCKED'}));
