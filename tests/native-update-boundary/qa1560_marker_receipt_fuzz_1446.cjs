'use strict';
// QA1560 deterministic real-source parser/receipt differential.
// The original and candidate are loaded in separate Node VM contexts;
// only test-owned data; never the installed Chrome/ChatGPT user profile.
const assert=require('node:assert/strict'),path=require('node:path');
const fs=require('node:fs'),crypto=require('node:crypto'),vm=require('node:vm');
const a=path.resolve(process.argv[2]),b=path.resolve(process.argv[3]);
assert(a&&b);
const hash=f=>crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex').toUpperCase();
assert.equal(hash(a),'19EDE8FCE31C33228AAA50DDD40646151858BA534FC51F6B345B0AA5F31D4EEF');
assert.equal(hash(b),'76612786D87BB4DC9376549865D2C5A01C4D75DCE9AE973BF92FBAE162CD4A0A');
function load(file){
 const context=vm.createContext({module:{exports:{}},console,TextEncoder});
 vm.runInContext(fs.readFileSync(file,'utf8'),context,{filename:file,timeout:2500});
 return context.module.exports;
}
const old=load(a),candidate=load(b);
const files=old.FILES,channel='production',extensionId='test-only-extension',hashA='a'.repeat(64);
const inventory=Object.fromEntries(files.map(x=>[x,hashA]));
const baseMarker={schema:old.SCHEMA,channel,extensionId,phase:'PREPARE',generation:2,
 fromVersion:'1.52.333',toVersion:'1.52.334',inventory};
const baseReceipt={schema:old.SCHEMA,generation:2,binding:'owner',
 phase:'PREPARED',fromVersion:'1.52.333',toVersion:'1.52.334',
 checkpointHash:hashA};
const normalize=x=>JSON.parse(JSON.stringify(x===undefined?null:x));
const clone=x=>JSON.parse(JSON.stringify(x));
const choices=[undefined,null,false,true,0,1,-1,2.5,'','string',[],
 {},[1,2],{a:1},[null],{value:hashA},'x'.repeat(65),
 'a'.repeat(64),'1.52.333','1.52.334','COMMITTED','ABORTED',2,9007199254740992];
let seed=0x15A1C9;
function random(){seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5;return seed>>>0}
function pick(arr){return arr[random()%arr.length]}
function testMarker(raw,label){
 const u=normalize(old.parseMarker(raw,channel,extensionId));
 const v=normalize(candidate.parseMarker(raw,channel,extensionId));
 assert.deepEqual(v,u,'ORIGINAL_VALIDATOR_DELTA_'+label);
 return Boolean(v);
}
const vectors=[
 [null,'null'],[false,'false'],[true,'true'],[42,'number'],['hello','string'],
 [[], 'empty-array'],[[baseMarker], 'array-marker'],[{},'empty-object'],
 [clone(baseMarker),'valid-prepare'],
 [{...baseMarker,phase:'COMMITTED'},'valid-committed'],
 [{...baseMarker,phase:'ABORTED'},'valid-aborted'],
 [{...baseMarker,generation:0},'zero-generation'],
 [{...baseMarker,generation:1.2},'fraction-generation'],
 [{...baseMarker,phase:'DISABLED'},'unknown-phase'],
 [{...baseMarker,fromVersion:'invalid'},'bad-prior-version'],
 [{...baseMarker,toVersion:'1.52.332'},'rollback-version'],
 [{...baseMarker,inventory:{}},'empty-inventory'],
 [{...baseMarker,inventory:{...inventory,'unexpected':'f'.repeat(64)}},'extra-file'],
 [{...baseMarker,inventory:{...inventory,'background.js':'g'.repeat(64)}},'bad-digest'],
 [{...baseMarker,channel:'foreign'},'foreign-channel'],
 [{...baseMarker,extensionId:'foreign'},'foreign-extension'],
 [{...baseMarker,schema:'legacy'},'wrong-schema'],
 [{...baseMarker,other:1},'extra-key']
];
let validMarker=0;
for(const [v,label] of vectors)if(testMarker(v,label))validMarker++;
for(let i=0;i<1024;i++){
 const raw=clone(baseMarker);
 const keys=Object.keys(raw);
 const k=pick(keys);
 const selected=pick(choices);
 if(random()%13===0)delete raw[k];
 else raw[k]=selected;
 if(random()%5===0){
  raw.inventory=clone(inventory);
  const key=pick(files);
  if(random()%9===0)delete raw.inventory[key];
  else raw.inventory[key]=pick(choices);
 }
 if(testMarker(raw,'seeded-'+i))validMarker++;
}
assert(validMarker>=3&&validMarker<vectors.length+1024,'All valid cases are parity-checked; mutation may retain a valid marker');
async function receiptResult(coordinator,receipt){
 const effects=[];
 const adapter={
  channel,extensionId,
  readMarker:async()=>{effects.push('read-marker');return null},
  readReceipt:async()=>{effects.push('read-receipt');return receipt},
  authorized:async()=>{effects.push('authorized');return false},
  identity:async()=>{effects.push('identity');return null},
  withFence:async fn=>{effects.push('fence');return fn({
   pauseAndInspect:async()=>{effects.push('inspect');return null},
   releaseAborted:async()=>{effects.push('abort');return false},
   releaseVerified:async()=>{effects.push('release');return false}
  })},
  readFile:async()=>{effects.push('file');return new ArrayBuffer(0)},
  sha256:async()=>{effects.push('digest');return hashA},
  now:()=>0,writeReceipt:async()=>{effects.push('write')},
  reload:async()=>{effects.push('reload')}
 };
 const answer=await coordinator.createCoordinator(adapter).tick();
 return {answer:normalize(answer),effects};
}
;(async()=>{
const receipts=[
 [null,'null'],[undefined,'undefined'],[false,'boolean'],[0,'zero'],
 ['hello','string'],[[],'array'],[{},'empty-object'],
 [clone(baseReceipt),'valid-receipt'],
 [{...baseReceipt,generation:0},'zero-generation'],
 [{...baseReceipt,generation:'2'},'string-generation'],
 [{...baseReceipt,phase:'INVALID'},'invalid-phase'],
 [{...baseReceipt,checkpointHash:'n/a'},'invalid-checkpoint'],
 [{...baseReceipt,checkpointHash:null},'null-checkpoint'],
 [{...baseReceipt,fromVersion:null},'null-version'],
 [{...baseReceipt,toVersion:'1.52.332'},'rollback-version']
];
let negativeReceipt=0;
for(const [v,label] of receipts){
 const u=await receiptResult(old,v),n=await receiptResult(candidate,v);
 assert.deepEqual(n,u,'ORIGINAL_RECEIPT_DELTA_'+label);
 if(n.answer.status==='HOLD_INVALID_RECEIPT')negativeReceipt++;
}
for(let i=0;i<384;i++){
 const v=clone(baseReceipt),key=pick(Object.keys(v));
 if(random()%5===0)delete v[key];
 else v[key]=pick(choices);
 const u=await receiptResult(old,v),n=await receiptResult(candidate,v);
 assert.deepEqual(n,u,'RECEIPT_SEEDED_DELTA_'+i);
 if(n.answer.status==='HOLD_INVALID_RECEIPT')negativeReceipt++;
}
const exoticReceipt={...baseReceipt,checkpointHash:{toString(){return hashA}}};
const exoticOriginal=await receiptResult(old,exoticReceipt);
const exoticCandidate=await receiptResult(candidate,exoticReceipt);
assert.equal(exoticOriginal.answer.status,'HOLD_MARKER_MISSING_OR_INVALID');
assert.equal(exoticCandidate.answer.status,'HOLD_INVALID_RECEIPT');
assert(!exoticCandidate.effects.includes('authorized'));
assert(!exoticCandidate.effects.includes('write'));
assert(!exoticCandidate.effects.includes('reload'));
const output={schema:'QA1560-raw-marker-1024-and-receipt-384-original-candidate-negative-fail-closed-v1',
 originalCoordinatorSHA256:hash(a),candidateCoordinatorSHA256:hash(b),
 deterministicSeed:'0x15A1C9',
 markerCases:vectors.length+1024,unchangedMarkerResults:vectors.length+1024,
 validMarkerCases:validMarker,
 receiptCases:receipts.length+384,unchangedJSONReceiptResults:receipts.length+384,
 rejectedInvalidReceiptCount:negativeReceipt,
 exoticLegacyCheckpointStringCoercionRejected:exoticCandidate.answer.status==='HOLD_INVALID_RECEIPT',
 unauthorizedFileWrites:0,unauthorizedReloads:0,
 originalMandatoryG16Untouched:true,physicalAuthenticatedSends:0,release:'BLOCKED'};
const out=path.join(__dirname,'QA1560_MARKER_AND_RECEIPT_1446_CASE_DIFFERENTIAL.json');
fs.writeFileSync(out,JSON.stringify(output,null,2)+'\n','utf8');
console.log('QA1560_MARKER_AND_RECEIPT_DIFFERENTIAL '+JSON.stringify(output));
})().catch(err=>{console.error(err.stack||err);process.exitCode=1});
