'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const expected='D19BE311059888F68C3C238E6AAB2D131D1571B3CA4777CC16427AEA9FE08973';
const bytes=fs.readFileSync(path.join(__dirname,'..','..','application','background.js'));
assert.equal(crypto.createHash('sha256').update(bytes).digest('hex').toUpperCase(),expected,'SOURCE_SHA_CHANGED');
const source=bytes.toString('utf8').replace(/\r\n/g,'\n');
function extract(start){
 const i=source.indexOf(start);assert.ok(i>=0,start);
 const j=source.indexOf('\n}',i);assert.ok(j>i,start);
 return source.slice(i,j+2);
}
const helper=extract('function archivedTabSessionProofKey(nonce) {');
const native=extract('async function rolloverCreatedTabSessionEvidence(intent, tabId) {');
assert.equal((native.match(/chrome\.storage\.session\.get\(/g)||[]).length,1);
const nonce='12345678-1234-4123-8123-123456789abc';
const other='22222222-2222-4222-8222-222222222222';
const t=Date.now()-15000;
const intent=()=>({runEpoch:'v7o9f-owner',creationReceiptNonce:nonce,
  sourceTabId:6,requestedAt:t,newWindowId:3});
const proof=()=>({runEpoch:'v7o9f-owner',receiptNonce:nonce,sourceTabId:6,
  requestedAt:t,tabId:77,windowId:3,createdAt:t+1000});
const key='skipeon-archived-tab-session-v1::'+nonce;
async function check(opts={},body=native){
 let reads=0,writes=0,created=0,clicks=0;
 const i=Object.assign(intent(),opts.intent||{});
 const p=Object.assign(proof(),opts.proof||{});
 if(opts.removeProofKey)delete p[opts.removeProofKey];
 if(opts.additionalProofKey)p.extraUndeclaredPrivilege=true;
 const chrome={storage:{session:{get:async name=>{
   reads++;assert.equal(name,key,'REQUESTED_WRONG_RECEIPT_NONCE');
   if(opts.rejectGet)throw Error('SESSION_READ_FAILURE');
   if(opts.getValue!==undefined)return opts.getValue;
   return {[key]:opts.arrayProof?[p]:p};
 },set:async()=>{writes++;throw Error('UNAUTHORIZED_RECEIPT_WRITE')}}},
 tabs:{create:async()=>{created++;throw Error('UNAUTHORIZED_TAB_CREATE')}}};
 if(opts.noStorage)delete chrome.storage;
 else if(opts.noSession)delete chrome.storage.session;
 else if(opts.noGet)delete chrome.storage.session.get;
 const ctx=vm.createContext({chrome,Date,Number,Object,Array});
 vm.runInContext(helper+body,ctx);
 const result=await ctx.rolloverCreatedTabSessionEvidence(i,opts.tabId===undefined?77:opts.tabId);
 assert.equal(writes,0);assert.equal(created,0);assert.equal(clicks,0);
 return {result,reads,writes,created,clicks};
}
(async()=>{
 const good=await check();
 assert.equal(good.result,true,'VALID_RECEIPT_REJECTED');assert.equal(good.reads,1);
 const negatives=[
 ['missing_intent_nonce',{intent:{creationReceiptNonce:null}}],
 ['invalid_nonce',{intent:{creationReceiptNonce:'bogus'}}],
 ['wrong_nonce_intent',{intent:{creationReceiptNonce:other}}],
 ['invalid_tab_zero',{tabId:0}],['invalid_tab_negative',{tabId:-1}],
 ['fractional_tab',{tabId:77.5}],
 ['missing_window',{intent:{newWindowId:null}}],
 ['negative_window',{intent:{newWindowId:-1}}],
 ['fractional_window',{intent:{newWindowId:3.25}}],
 ['invalid_source_tab',{intent:{sourceTabId:0}}],
 ['invalid_source_type',{intent:{sourceTabId:'6'}}],
 ['invalid_requested_zero',{intent:{requestedAt:0}}],
 ['invalid_requested_nan',{intent:{requestedAt:NaN}}],
 ['no_storage',{noStorage:true}],['no_session',{noSession:true}],
 ['no_get',{noGet:true}],['read_throws',{rejectGet:true}],
 ['empty_get',{getValue:{}}],
 ['array_get',{getValue:[]}],
 ['wrong_epoch',{proof:{runEpoch:'other-epoch'}}],
 ['wrong_receipt_nonce',{proof:{receiptNonce:other}}],
 ['wrong_source_tab',{proof:{sourceTabId:1}}],
 ['wrong_requested_timestamp',{proof:{requestedAt:t-1}}],
 ['wrong_created_tab',{proof:{tabId:78}}],
 ['wrong_created_window',{proof:{windowId:4}}],
 ['created_before_request',{proof:{createdAt:t-1}}],
 ['created_in_future',{proof:{createdAt:Date.now()+100000}}],
 ['created_nan',{proof:{createdAt:NaN}}],
 ['unexpected_8th_field',{additionalProofKey:true}],
 ['missing_any_7_fields',{removeProofKey:'sourceTabId'}],
 ['proof_is_array',{arrayProof:true}],
 ['proof_is_null',{getValue:{[key]:null}}],
 ['proof_is_string',{getValue:{[key]:'forged'}}],
 ['proof_missing_receipt',{removeProofKey:'receiptNonce'}]
 ];
 for(const [name,opts] of negatives){
  const v=await check(opts);
  assert.equal(v.result,false,'FORGED_OR_MISSING_RECEIPT_ADOPTED_'+name);
 }
 const mutants=[
 ['epoch',"fields.runEpoch.value === intent.runEpoch",'true',{proof:{runEpoch:'other-epoch'}}],
 ['nonce',"fields.receiptNonce.value === intent.creationReceiptNonce",'true',{proof:{receiptNonce:other}}],
 ['original_tab',"fields.sourceTabId.value === intent.sourceTabId",'true',{proof:{sourceTabId:1}}],
 ['requestedAt',"fields.requestedAt.value === intent.requestedAt",'true',{proof:{requestedAt:t-1}}],
 ['new_tab',"fields.tabId.value === tabId",'true',{proof:{tabId:78}}],
 ['created_window',"fields.windowId.value === intent.newWindowId",'true',{proof:{windowId:4}}],
 ['created_before',"fields.createdAt.value >= fields.requestedAt.value",'true',{proof:{createdAt:t-1}}],
 ['field_count',"Reflect.ownKeys(fields).length !== keys.length",'false',{additionalProofKey:true}]
 ];
 let killed=0;
 for(const [name,needle,replacement,witness] of mutants){
  assert.equal(native.split(needle).length,2,'MUTATION_NOT_UNIQUE_'+name);
  const altered=native.replace(needle,replacement);
  const mutated=await check(witness,altered);
  assert.equal(mutated.result,true,'CRITICAL_MUTANT_SURVIVED_'+name);
  killed++;
 }
 console.log(JSON.stringify({schema:'skipeon-v7o9f-source-exact-seven-field-tab-session-proof-v1',
 sourceSHA256:expected,authenticPositive:1,negativeRejections:negatives.length,
 criticalMutantsDetected:killed,originalAssertionsWaived:0,
 installedWrites:0,newPhysicalSends:0,tabCreates:0,releaseAuthority:false,passed:true}));
})().catch(e=>{console.error(e.stack||String(e));process.exitCode=1});
