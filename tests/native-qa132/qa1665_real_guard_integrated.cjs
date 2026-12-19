'use strict';
const fs=require('node:fs'),path=require('node:path');
const assert=require('node:assert/strict'),crypto=require('node:crypto'),Module=require('node:module');
const fixture=path.join(__dirname,'qa1665_first_send_tab_postwrite_owner.cjs');
const original=fs.readFileSync(fixture,'utf8');
const start='  // Independent postwrite guard oracle: actual exactReadyPostwriteOwner already';
const end='  lockedTabId:33,';
const a=original.indexOf(start),b=original.indexOf(end,a+start.length);
assert.ok(a>0&&b>a,'Expected independently approved fixture guard oracle');
const priorOracle=original.slice(a,b);
assert.ok(priorOracle.includes('exactReadyPostwriteOwner:async(next,stillOwned)=>'));
const alt='  exactReadyPostwriteOwner:undefined,\n';
let generated=original.slice(0,a)+alt+original.slice(b);
const injectAt=' vm.runInContext(fn,ctx,{filename:';
assert.equal(generated.split(injectAt).length-1,1);
const setup=
 " const sourceA=source.indexOf('function durableStateFingerprint(');\n"+
 " const sourceB=source.indexOf('// Normalize developer-visible failures',sourceA);\n"+
 " const postA=source.indexOf('async function exactReadyPostwriteOwner(');\n"+
 " const postB=source.indexOf('async function recordBusyReadyObservation(',postA);\n"+
 " assert.ok(sourceA>=0&&sourceB>sourceA&&postA>=0&&postB>postA);\n"+
 " const liveFunctions=source.slice(sourceA,sourceB)+'\\n'+source.slice(postA,postB);\n"+
 " vm.runInContext(liveFunctions,ctx,{filename:'qa1665-actual-canonical-durable-owner-source.js'});\n"+
 " assert.equal(typeof ctx.exactReadyPostwriteOwner,'function');\n"+
 " const exact=ctx.exactReadyPostwriteOwner;\n"+
 " ctx.exactReadyPostwriteOwner=async (...args)=>{checks++;return exact(...args)};\n";
generated=generated.replace(injectAt,setup+injectAt);
assert.equal((generated.match(/const cases=\[/g)||[]).length,1,'Original 14 cases retained');
const originalList=original.slice(original.indexOf('const cases=['),original.indexOf('];',original.indexOf('const cases=['))+2);
const newList=generated.slice(generated.indexOf('const cases=['),generated.indexOf('];',generated.indexOf('const cases=['))+2);
assert.equal(originalList,newList,'Original 14 oracle assertions unchanged');
console.log('QA1665_REAL_GUARD_ORACLE_INTEGRATION '+JSON.stringify({
 schema:'QA1665_FULL_ORIGINAL_EXACT_TWO_STORE_GUARD_v1',
 originalHarnessSHA256:crypto.createHash('sha256').update(original).digest('hex').toUpperCase(),
 exactSourceFunction:'exactReadyPostwriteOwner',
 sourceUsed:'application/background.js',
 testExpectationsIdentical:true,
 removedOnlyTestDouble:true,authenticatedSends:0,release:'BLOCKED'
}));
const m=new Module(fixture,module);
m.filename=fixture;m.paths=Module._nodeModulePaths(path.dirname(fixture));
m._compile(generated,fixture);
