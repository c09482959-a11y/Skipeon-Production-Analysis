'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const expected='D19BE311059888F68C3C238E6AAB2D131D1571B3CA4777CC16427AEA9FE08973';
const bytes=fs.readFileSync(path.join(__dirname,'..','..','application','background.js'));
assert.equal(crypto.createHash('sha256').update(bytes).digest('hex').toUpperCase(),expected,'STAGED_SOURCE_DRIFT');
const source=bytes.toString('utf8').replace(/\r\n/g,'\n');
const extract=(start)=>{const a=source.indexOf(start);assert.ok(a>0);const b=source.indexOf('\n}',a);assert.ok(b>a);return source.slice(a,b+2);};
const helper=extract('function archivedTabSessionProofKey(nonce) {');
const native=extract('async function rolloverCreatedTabSessionEvidence(intent, tabId) {');
assert.equal((native.match(/Object\.getOwnPropertyDescriptors\(proof\)/g)||[]).length,1);
const nonce='12345678-1234-4123-8123-123456789abc',t=Date.now()-3000;
const intent={runEpoch:'own-field-owner',creationReceiptNonce:nonce,sourceTabId:6,requestedAt:t,newWindowId:3};
const standard={runEpoch:intent.runEpoch,receiptNonce:nonce,sourceTabId:6,requestedAt:t,tabId:77,windowId:3,createdAt:t+1};
const key='skipeon-archived-tab-session-v1::'+nonce;
let getterCalls=0;
const inherited=Object.create({runEpoch:intent.runEpoch});
for(const [name,value] of Object.entries(standard))if(name!=='runEpoch')inherited[name]=value;
const inheritedWithDecoy=Object.assign(Object.create(inherited),{});
inheritedWithDecoy.extraSeventhOwnField=1;
// Six real own fields plus a seventh decoy; pre-fix source trusted inherited runEpoch.
const inheritedWithSeven=Object.assign(Object.create({runEpoch:intent.runEpoch}),Object.fromEntries(
  Object.entries(standard).filter(([name])=>name!=='runEpoch')));inheritedWithSeven.decoy=123;
const accessor={...standard};
Object.defineProperty(accessor,'runEpoch',{enumerable:true,configurable:true,get(){getterCalls++;return intent.runEpoch;}});
const setterOnly={...standard};
Object.defineProperty(setterOnly,'runEpoch',{enumerable:true,configurable:true,set(value){getterCalls++;}});
const nonEnumerable={...standard};
Object.defineProperty(nonEnumerable,'createdAt',{value:t+1,enumerable:false});
const withSymbol={...standard};withSymbol[Symbol('forged extra session property')]=1;
const extraHidden={...standard};Object.defineProperty(extraHidden,'hidden',{value:1,enumerable:false});
const nullPrototype=Object.assign(Object.create(null),standard);
const frozen=Object.freeze({...standard});
async function check(record,fn=native){
 let calls=0;
 const ctx=vm.createContext({chrome:{storage:{session:{get:async sourceKey=>{
    calls++;assert.equal(sourceKey,key);return {[key]:record};
 }}}},Date,Object,Number,Array,Reflect});
 vm.runInContext(helper+fn,ctx);
 const result=await ctx.rolloverCreatedTabSessionEvidence(intent,77);
 assert.equal(calls,1);
 return result;
}
(async()=>{
 const positives=[['ordinary_plain_record',standard],['null_prototype_plain_data',nullPrototype],['frozen_plain_data',frozen]];
 for(const [name,record] of positives) assert.equal(await check(record),true,'VALID_OWN_DATA_RECEIPT_DENIED_'+name);
 const negative=[
  ['inherited_owner_with_seventh_decoy',inheritedWithSeven],
  ['inherited_owner_without_decoy',inherited],
  ['getter_owner',accessor],['setter_only_owner',setterOnly],
  ['non_enumerable_timestamp',nonEnumerable],['extra_symbol',withSymbol],
  ['extra_hidden_non_enumerable',extraHidden]
 ];
 for(const [name,record] of negative) assert.equal(await check(record),false,'UNTRUSTED_RECEIPT_ADOPTED_'+name);
 assert.equal(getterCalls,0,'UNTRUSTED_RECEIPT_ACCESSOR_WAS_INVOKED');
 const mutations=[
  ['inherited_owner_bypass','Object.getOwnPropertyDescriptors(proof)',
   'Object.getOwnPropertyDescriptors({...proof,runEpoch:proof.runEpoch})',inherited],
  ['accessor_execution_bypass','Object.getOwnPropertyDescriptors(proof)',
   'Object.getOwnPropertyDescriptors({...proof,runEpoch:proof.runEpoch})',accessor],
  ['enumerability_bypass',"fields[key].enumerable === true",'true',nonEnumerable],
  ['extra_symbol_bypass','Reflect.ownKeys(fields).length !== keys.length','false',withSymbol]
 ];
 for(const [name,needle,replacement,witness] of mutations){
   assert.equal(native.split(needle).length,2,'CRITICAL_MUTATION_TARGET_NOT_UNIQUE_'+name);
   const result=await check(witness,native.replace(needle,replacement));
   assert.equal(result,true,'EXPECTED_UNSAFE_MUTANT_NOT_EXPOSED_'+name);
 }
 assert.ok(getterCalls>0,'ACCESSOR_UNSAFE_MUTANT_NOT_DETECTED');
 console.log(JSON.stringify({schema:'skipeon-v7p0-own-data-session-receipt-source-exact-v1',
  sourceSHA256:expected,positivePlainReceipts:positives.length,invalidOwnDataReceiptsRejected:negative.length,
  criticalMutantsDetected:mutations.length,readAccessorCallsInRealCandidate:0,
  originalG16AssertionsWaived:0,physicalSends:0,storageWrites:0,createdTabs:0,releaseAuthority:false,allPassed:true}));
})().catch(e=>{console.error(e.stack||String(e));process.exitCode=1});
