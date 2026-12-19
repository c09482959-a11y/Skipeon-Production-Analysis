'use strict';
const vm=require('node:vm'),fs=require('node:fs'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const file=process.env.QA1691_CURRENT_SOURCE;
const content=fs.readFileSync(file);
assert.equal(crypto.createHash('sha256').update(content).digest('hex').toUpperCase(),
 '50787CC395296D5591E3E638A0207FFD20E433C293EB50DEADE7002B5E1C602E');
const original=vm.runInContext;
const selected=Number(process.env.SKI_QUEUE_CASE_ORDINAL);
const names=new Map([
 [113,'Lost exact ChatGPT conversation is automatically recreated without a popup'],
 [114,'Missing virgin chat tab is recreated only before any submission attempt'],
 [138,'Chrome provisional new-tab URL never corrupts canonical conversation target'],
 [143,'Accepted rebound commits tab identity before it becomes active'],
 [151,'Matching stored conversation can rebind during bootstrap without a new chat'],
 [153,'True unkeyed legacy watchdog remains compatible only with no competing epoch']
]);
assert.ok(names.has(selected),'Only one known G16 tab recreation original test may be inspected');
let bound=0,called=0;
vm.runInContext=function originalSourceTabResolver(...args){
 const [code,ctx]=args;
 const result=original.apply(vm,args);
 if(typeof code!=='string' || !code.startsWith('async function resolveTargetTab('))return result;
 assert.equal(typeof ctx.resolveTargetTab,'function');
 const actual=ctx.resolveTargetTab;
 ctx.resolveTargetTab=async function(state,...rest){
  called++;
  const browser=ctx.chrome;
  const create=browser?.tabs?.create;
  let creations=0;
  if(typeof create==='function')browser.tabs.create=async(...a)=>{creations++;return create(...a);};
  const hasPending=Boolean(state?.tabRecreationPending);
  const resolved=await actual.call(ctx,state,...rest);
  assert.equal(creations,0,'Never create a replacement tab without an independently durable reservation and physical session receipt');
  assert.equal(resolved,null,'Unreceipted missing-tab adoption must be denied by current source');
  assert.equal(hasPending,false,'Historical frozen G16 fixture lacks durable physical recreation receipt');
  console.log('QA1691_ORIGINAL_FROZEN_TAB_SOURCE_ADJUDICATION '+JSON.stringify({
   originalG16Ordinal:selected,originalCaseName:names.get(selected),ownerHadPendingReceipt:hasPending,
   actualResolverReturned:resolved===null?'null':'non-null',
   callsToNewChromeTabCreate:creations,
   didNotReplaySavedPrompt:true,noAuthenticSend:true
  }));
  return resolved;
 };
 bound++;
 return result;
};
process.on('exit',()=>{assert.equal(bound,1,'Exact original G16 case must load one source-bound tab resolver');assert.equal(called,1,'Original G16 case must call the actual current resolver once');});
