'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const crypto=require('node:crypto'),Module=require('node:module');
const file=path.join(__dirname,'qa1666_watchdog_tab_reconciliation_faults.cjs');
const original=fs.readFileSync(file,'utf8');
const start='  exactReadyPostwriteOwner:async(next,stillOwner)=>{';
const end='  chrome:{storage:{';
const a=original.indexOf(start),b=original.indexOf(end,a+start.length);
assert.ok(a>0&&b>a,'Independent guard test double must exist exactly once');
const mock=original.slice(a,b);
assert.ok(mock.includes('proofs++;'));
const replacement='  exactReadyPostwriteOwner:undefined,\n';
let generated=original.slice(0,a)+replacement+original.slice(b);
const marker=" vm.runInContext(exact,ctx,{filename:'qa1666-real-watchdog-source.js'});";
assert.equal(generated.split(marker).length-1,1);
const injected=[
 " const fnA=source.indexOf('function durableStateFingerprint(');",
 " const fnB=source.indexOf('// Normalize developer-visible failures',fnA);",
 " const postA=source.indexOf('async function exactReadyPostwriteOwner(');",
 " const postB=source.indexOf('async function recordBusyReadyObservation(',postA);",
 " assert.ok(fnA>=0&&fnB>fnA&&postA>=0&&postB>postA);",
 " vm.runInContext(source.slice(fnA,fnB)+'\\n'+source.slice(postA,postB),ctx,",
 "  {filename:'qa1666-original-real-two-store-guard-source.js'});",
 " const guard=ctx.exactReadyPostwriteOwner;",
 " assert.equal(typeof guard,'function');",
 " ctx.exactReadyPostwriteOwner=async(...args)=>{proofs++;return guard(...args)};"
].join('\n')+'\n';
generated=generated.replace(marker,injected+marker);
const begin=original.indexOf('const cases=['),finish=original.indexOf('];',begin)+2;
assert.ok(begin>=0&&finish>begin);
const b2=generated.indexOf('const cases=['),f2=generated.indexOf('];',b2)+2;
assert.equal(original.slice(begin,finish),generated.slice(b2,f2),'All 20 original expected outcomes must remain unchanged');
console.log('QA1666_REAL_DURABLE_GUARD_SOURCE_INTEGRATION '+JSON.stringify({
 schema:'QA1666_ORIGINAL_TWO_STORE_STOP_GUARD_IN_WATCHDOG_v1',
 originalTestSHA256:crypto.createHash('sha256').update(original).digest('hex').toUpperCase(),
 realGuardFunctions:['durableStateFingerprint','sameDurableSerializedOwners','exactReadyPostwriteOwner'],
 scenarios:20,originalAssertionsUnchanged:true,controlledTestStore:true,
 realSignedInChromeSends:0,release:'BLOCKED'
}));
const m=new Module(file,module);m.filename=file;m.paths=Module._nodeModulePaths(path.dirname(file));m._compile(generated,file);
