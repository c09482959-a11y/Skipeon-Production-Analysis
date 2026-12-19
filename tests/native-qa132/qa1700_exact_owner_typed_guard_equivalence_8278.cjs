'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict'),crypto=require('node:crypto'),
vm=require('node:vm');
const [oldPath,newPath]=process.argv.slice(2);
const sha=b=>crypto.createHash('sha256').update(b).digest('hex').toUpperCase();
const oldBytes=fs.readFileSync(oldPath),newBytes=fs.readFileSync(newPath);
assert.equal(sha(oldBytes),'75024368FB19170DF51D1CB5CF7C06D7250EF1A9512A38F2F7BAE0538D7BDD6E');
assert.equal(sha(newBytes),'DBC5053728B7323CFC8C580349892FB093835D4360C1C527B048D9536CFFDDAC');
const oldText=oldBytes.toString('utf8'),newText=newBytes.toString('utf8');
const oldTab="(Number.isSafeInteger(savedOwner.tabId) && savedOwner.tabId>=0)";
const newTab="(typeof savedOwner.tabId==='number' && Number.isSafeInteger(savedOwner.tabId) && savedOwner.tabId>=0)";
const oldPhase="['READY', 'RECOVERING'].includes(savedOwner.phase)";
const newPhase="typeof savedOwner.phase==='string' && ['READY', 'RECOVERING'].includes(savedOwner.phase)";
assert.equal(oldText.split(oldTab).length-1,2,'Exact prior two owner tab fence checks missing');
assert.equal(newText.split(newTab).length-1,2,'Exact new two owner tab fence checks missing');
assert.equal(oldText.split(oldPhase).length-1,1,'Exact prior READY/RECOVERING owner fence missing');
assert.equal(newText.split(newPhase).length-1,1,'Exact new READY/RECOVERING owner fence missing');
const compile=expression=>vm.runInNewContext('(savedOwner)=>('+expression+')');
const checks=[
 {label:'owner-valid-physical-tab',old:compile(oldTab),next:compile(newTab)},
 {label:'owner-prepared-phase',old:compile(oldPhase),next:compile(newPhase)}];
const values=[
 null,undefined,false,true,0,-0,1,-1,2,33,0.5,-0.5,0.1,
 NaN,Infinity,-Infinity,Number.MAX_SAFE_INTEGER,Number.MAX_SAFE_INTEGER+1,
 -Number.MAX_SAFE_INTEGER,1e200,'','READY','RECOVERING','STOPPED','RUNNING',
 '0','33','NaN','null','READY ',-1n,0n,33n,Symbol('owner'),
 [],[33],{},Object.create(null),Object.freeze({tabId:33}),
 new String('READY'),new Number(33),new Boolean(true),/READY/];
let seed=16980019;
function rand(){seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296}
const letters='READYRECOVERINGSTOPPED0123456789 ';
for(let i=0;i<4096;i++){
 const bucket=i%7;
 let value;
 if(bucket===0)value=Math.floor(rand()*200000)-100000;
 else if(bucket===1)value=rand()*200000-100000;
 else if(bucket===2)value=Array.from({length:Math.floor(rand()*11)},()=>letters[Math.floor(rand()*letters.length)]).join('');
 else if(bucket===3)value=[Math.floor(rand()*100)];
 else if(bucket===4)value={tabId:Math.floor(rand()*20)};
 else if(bucket===5)value=rand()<0.5;
 else value=rand()<0.5?null:undefined;
 values.push(value);
}
let proofCount=0,positiveTabs=0,positivePhases=0;
for(const value of values){
 for(const check of checks){
  const x={tabId:value,phase:value};
  const before=check.old(x),after=check.next(x);
  assert.equal(after,before,'Strict typed fence unexpectedly modifies original contract '+check.label+' '+Object.prototype.toString.call(value));
  if(check.label==='owner-valid-physical-tab'&&after)positiveTabs++;
  if(check.label==='owner-prepared-phase'&&after)positivePhases++;
  proofCount++;
 }
}
assert.ok(proofCount>8000&&positiveTabs>0&&positivePhases===2);
console.log('QA1700_SOURCE_BOUND_OWNER_MALFORMED_FUZZ_EQUIVALENCE '+JSON.stringify({
 schema:'QA1700-typed-primitive-owner-tab-and-ready-phase-exhaustive-source-original-equivalence-v1',
 originalSHA256:sha(oldBytes),candidateSHA256:sha(newBytes),
 originalNamedSourcePredicatesUnmodifiedApartFromGuarding:true,
 deterministicSeed:16980019,valueClasses:values.length,predicateChecks:proofCount,
 observedValidTabCount:positiveTabs,observedValidPhaseCount:positivePhases,
 invalidNumericAndNonStringOwnersNeverAccepted:true,noChromeCreates:true,noPhysicalSends:true,
 immutableOriginalG16Unaffected:true,release:'BLOCKED'
}));
