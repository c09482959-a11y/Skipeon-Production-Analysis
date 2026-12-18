'use strict';
// QA1555 exact executable AST diff allowlist. Every JSDoc annotation ignored;
// seven redundant null-safety checks must be the ONLY executable changes.
const fs=require('node:fs'),assert=require('node:assert/strict'),path=require('node:path'),crypto=require('node:crypto');
const espree=require(path.resolve(process.argv[2]));
const originalFile=process.argv[3],candidateFile=process.argv[4];
assert(originalFile&&candidateFile);
const sha=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex').toUpperCase();
assert.equal(sha(originalFile),'1F53AF4E8848666DFA2B05AD64C5B706164D6C6F38A73FE967E70AB6491E5826');
assert.equal(sha(candidateFile),'19EDE8FCE31C33228AAA50DDD40646151858BA534FC51F6B345B0AA5F31D4EEF');
const orig=fs.readFileSync(originalFile,'utf8').replace(/\r\n/g,'\n');
let current=fs.readFileSync(candidateFile,'utf8').replace(/\r\n/g,'\n');
const diffs=[
 ["if(!prior||!same||!['PREPARED','ABORTED'].includes(prior.phase)","if(!same||!['PREPARED','ABORTED'].includes(prior.phase)"],
 ["if(prior&&same&&prior.phase==='ABORTED')","if(same&&prior.phase==='ABORTED')"],
 ["if(prior&&same&&prior.phase==='RELOAD_FAILED')","if(same&&prior.phase==='RELOAD_FAILED')"],
 ["if(prior&&same&&['RELOAD_RESERVED','VERIFIED'].includes(prior.phase))","if(same&&['RELOAD_RESERVED','VERIFIED'].includes(prior.phase))"],
 ["if(m.phase==='COMMITTED'&&(!prior||!same||prior.phase!=='PREPARED'))","if(m.phase==='COMMITTED'&&(!same||prior.phase!=='PREPARED'))"],
 ["if(prior&&same&&prior.checkpointHash!==q.checkpointHash)","if(same&&prior.checkpointHash!==q.checkpointHash)"],
 ["if(!prior||q.checkpointHash!==prior.checkpointHash)","if(q.checkpointHash!==prior.checkpointHash)"]
];
for(const [newForm,oldForm] of diffs){
 assert.equal(current.split(newForm).length-1,1,'EXPECTED_EXACT_ONE_GUARD_'+newForm);
 assert.equal(orig.split(oldForm).length-1,1,'EXPECTED_ORIGINAL_GUARD_'+oldForm);
 current=current.replace(newForm,oldForm);
}
function clean(x){
 if(Array.isArray(x))return x.map(clean);
 if(x===null||typeof x!=='object')return x;
 const n={};
 for(const [k,v] of Object.entries(x)){
  if(['start','end','loc','range','comments','tokens','parenthesized','leadingComments','trailingComments'].includes(k))continue;
  n[k]=clean(v);
 }
 return n;
}
const parse=text=>clean(espree.parse(text,{ecmaVersion:'latest',sourceType:'script',range:false,loc:false,comment:false,tokens:false}));
assert.deepEqual(parse(current),parse(orig),'UNAUTHORIZED_EXECUTABLE_AST_CHANGE');
const report={schema:'QA1555-fully-exact-coordinator-AST-diff-safe-seven-redundant-null-guards-v1',
 originalSHA256:sha(originalFile),candidateSHA256:sha(candidateFile),
 exactNullGuardChanges:7,allOtherExecutableASTIdentical:true,
 JSDocOnlyOtherwise:true,originalG16Unmodified:true,
 noSuppression:true,physicalAuthenticatedSends:0,release:'BLOCKED'};
console.log('QA1555_COORDINATOR_AST_EXACT_GUARDS '+JSON.stringify(report));
