'use strict';
const {stripTypedSendChangesFromHistoricalMutation}=require('./qa_v4_reconstitute_previous_immutable_source.cjs');
const assert=require('node:assert/strict'),vm=require('node:vm'),
 fs=require('node:fs'),crypto=require('node:crypto');
const [lane]=process.argv.slice(2);
const candidatePath=require('node:path').resolve('application','background.js');
const {restoreUpdateFence}=require('./qa_update_fence_predecessor_reconstruct.cjs');
const {restoreSubmissionBaseline}=require('./qa_submission_baseline_predecessor_reconstruct.cjs');
const {restoreCycleOwnData}=require('./qa_cycle_own_data_predecessor_reconstruct.cjs');
const {restoreRenderedOwnData}=require('./qa_rendered_own_data_predecessor_reconstruct.cjs');
const {restoreSubmissionSnapshot}=require('./qa_submission_snapshot_predecessor_reconstruct.cjs');
assert(['PRIMARY','IDENTICAL'].includes(lane));
const hash=t=>crypto.createHash('sha256').update(t).digest('hex').toUpperCase();
const candidate=fs.readFileSync(candidatePath,'utf8');
let prior=restoreUpdateFence(restoreSubmissionBaseline(restoreSubmissionSnapshot(restoreRenderedOwnData(restoreCycleOwnData(candidate)))));
prior=stripTypedSendChangesFromHistoricalMutation(prior);
assert.equal(hash(prior),'297D90D2E28C173E13087405533494A75686301B1E3908B1FC1AB191EBCF2D7C');
assert.equal(hash(candidate),'DC90C9D40DAF782C53F93C2862461893F47D28B5CE479A16F2F933ED1AF1C0D0');
function sourceFunction(s,name) {
 const a=s.indexOf('function '+name+'(');
 assert(a>=0,name);const b=s.indexOf('\n}\n',a)+2;
 assert(b>a,name);return s.slice(a,b);
}
const old=vm.createContext({Array,Object,Number,Math});
const updated=vm.createContext({Array,Object,Number,Math});
vm.runInContext(sourceFunction(prior,'updateFenceSafeBoundary'),old);
vm.runInContext(['updateFenceOwnQueue','updateFenceOwnSafeLedger','updateFenceSafeBoundary'].map(n=>sourceFunction(candidate,n)).join('\n'),updated);
const base=()=>({queue:['pending'],unresolvedSubmissions:[],runEpoch:'E',
 status:'RUNNING',phase:'READY',currentMessage:null,sendAttempt:0});
const control=()=>({automationUserStop:false,automationRunEpoch:'E',isRunning:true});
const row=(stage='PREPARED',epoch='E',attempt=1)=>({runEpoch:epoch,attempt,stage});
const clone=(obj)=>{const s=base();Object.assign(s,obj);return s};
const outcomes=[];
function test(name,setup,expectedNew,expectedPrior,security=false) {
 let a,b;try {({s:a,c:b}=setup());}
 catch(e) {throw Error('setup '+name+': '+e.stack);}
 let actualNew,actualOld,oldThrown=false;
 try{actualNew=updated.updateFenceSafeBoundary(a,b);}
 catch(e){throw Error('candidate threw during '+name+': '+e.stack);}
 if(expectedNew===true||expectedNew===false)assert.equal(actualNew,expectedNew,'candidate '+name);
 try{actualOld=old.updateFenceSafeBoundary(a,b);}
 catch(e){oldThrown=true;actualOld=String(e);}
 if(expectedPrior==='throws')assert.equal(oldThrown,true,'prior must throw '+name);
 if(expectedPrior===true||expectedPrior===false)assert.equal(actualOld,expectedPrior,'prior '+name);
 outcomes.push({name,updated:actualNew,prior:oldThrown?'THREW':actualOld,security});
}
const withState=(mut={})=>({s:clone(mut),c:control()});
const sub=(mut={})=>withState({phase:'SUBMITTING',currentMessage:'pending',sendAttempt:1,...mut});
test('real READY with empty queue debt',()=>withState(),true,true);
test('real READY with proven safe unresolved record',()=>withState({unresolvedSubmissions:[{possibleSubmission:false}]}),true,true);
test('real STOPPED empty queue and no debt',()=>({s:clone({status:'STOPPED',queue:[]}),c:{isRunning:false}}),true,true);
test('real CANCELLED empty queue and no debt',()=>({s:clone({status:'CANCELLED',queue:[]}),c:{isRunning:false}}),true,true);
test('real COMPLETED empty queue and no debt',()=>({s:clone({status:'COMPLETED',queue:[]}),c:{isRunning:false}}),true,true);
test('real SUBMITTING before any Send intent',()=>sub(),true,true);
test('real SUBMITTING has no Send pipeline history',()=>sub({sendPipelineHistory:[]}),true,true);
test('real SUBMITTING prepared-only matching record',()=>sub({sendPipelineHistory:[row('PREPARED')]}),true,true);
test('real SUBMITTING prior-attempt click record',()=>sub({sendPipelineHistory:[row('CLICK_INVOKED','E',0)]}),true,true);
test('real SUBMITTING other-epoch click record',()=>sub({sendPipelineHistory:[row('CLICK_INVOKED','OTHER',1)]}),true,true);
test('real SUBMITTING safe ledger multiple entries',()=>sub({unresolvedSubmissions:[{possibleSubmission:false}],sendPipelineHistory:[row('PREPARED'),row('CLICK_INVOKED','OTHER',1)]}),true,true);
test('Stop latch blocks update',()=>withState(),true,true); // baseline for Stop override below
test('durable Stop blocks RUNNING',()=>({s:base(),c:{...control(),automationUserStop:true}}),false,false);
test('owner epoch mismatch blocks RUNNING',()=>({s:base(),c:{...control(),automationRunEpoch:'OTHER'}}),false,false);
test('READY with nonzero sendAttempt blocked',()=>withState({sendAttempt:1}),false,false);
test('READY with currentMessage blocked',()=>withState({currentMessage:'pending'}),false,false);
test('SUBMITTING with wrong currentMessage blocked',()=>sub({currentMessage:'OTHER'}),false,false);
test('SUBMITTING with negative attempt blocked',()=>sub({sendAttempt:-1}),false,false);
test('SUBMITTING with dispatch uncertainty blocked',()=>sub({lastAttemptOutcome:{kind:'UNKNOWN_INJECTION_RESULT'}}),false,false);
test('review latch blocks',()=>withState({acknowledgementReviewHold:true}),false,false);
test('physical click latch blocks',()=>withState({submissionClickLatchedAt:123}),false,false);
test('visible unresolved possible Send blocks',()=>withState({unresolvedSubmissions:[{possibleSubmission:true}]}),false,false);
test('unresolved legacy row without possibleSubmission blocks',()=>withState({unresolvedSubmissions:[{}]}),false,false);
test('empty queue blocks RUNNING',()=>withState({queue:[]}),false,false);
test('malicious unresolved custom .some hides possible Send',()=>{
 const s=base();s.unresolvedSubmissions=[{possibleSubmission:true}];s.unresolvedSubmissions.some=()=>false;return {s,c:control()};
},false,true,true);
test('malicious unresolved sparse array skips hole',()=>{
 const s=base();s.unresolvedSubmissions=new Array(2);s.unresolvedSubmissions[0]={possibleSubmission:false};return {s,c:control()};
},false,true,true);
test('malicious unresolved getter falsely clears possible Send',()=>{
 const s=base();let hits=0;
 const r={};Object.defineProperty(r,'possibleSubmission',{enumerable:true,get(){hits++;return false}});
 s.unresolvedSubmissions=[r];return {s,c:control()};
},false,true,true);
test('malicious unresolved array length proxy returns zero',()=>{
 const s=base(),a=[{possibleSubmission:true}];
 s.unresolvedSubmissions=new Proxy(a,{get(t,k,r){if(k==='length')return 0;return Reflect.get(t,k,r)}});
 return {s,c:control()};
},false,true,true);
test('malicious unresolved array custom .some throws but patch never calls it',()=>{
 const s=base();s.unresolvedSubmissions=[{possibleSubmission:false}];
 s.unresolvedSubmissions.some=()=>{throw Error('custom some used')};
 return {s,c:control()};
},true,'throws',true);
test('malicious unresolved proxy descriptor trap fails closed',()=>{
 const s=base(),a=[{possibleSubmission:false}];
 s.unresolvedSubmissions=new Proxy(a,{getOwnPropertyDescriptor(t,k){if(k==='0')throw Error('owner trap');return Reflect.getOwnPropertyDescriptor(t,k)}});
 return {s,c:control()};
},false,true,true);
test('malicious unresolved array inherited index cannot prove safe',()=>{
 const s=base(),a=[{possibleSubmission:false}];delete a[0];
 Object.setPrototypeOf(a,Object.assign(Object.create(Array.prototype),{0:{possibleSubmission:false}}));
 s.unresolvedSubmissions=a;return {s,c:control()};
},false,true,true);
test('pipeline actual matching INTENT_COMMITTED denied',()=>sub({sendPipelineHistory:[row('INTENT_COMMITTED')]}),false,false);
test('pipeline actual matching CLICK_INVOKED denied',()=>sub({sendPipelineHistory:[row('CLICK_INVOKED')]}),false,false);
test('pipeline actual matching USER_TURN_ACCEPTED denied',()=>sub({sendPipelineHistory:[row('USER_TURN_ACCEPTED')]}),false,false);
test('pipeline actual matching CLICK_OUTCOME_UNCERTAIN denied',()=>sub({sendPipelineHistory:[row('CLICK_OUTCOME_UNCERTAIN')]}),false,false);
test('malicious pipeline custom .some hides committed Send',()=>{
 const {s,c}=sub({sendPipelineHistory:[row('INTENT_COMMITTED')]});
 s.sendPipelineHistory.some=()=>false;return {s,c};
},false,true,true);
test('malicious pipeline sparse array skips committed Send',()=>{
 const a=[row('INTENT_COMMITTED')];a.length=2;delete a[0];
 return sub({sendPipelineHistory:a});
},false,true,true);
test('malicious pipeline custom .some throws but patch does not call it',()=>{
 const {s,c}=sub({sendPipelineHistory:[row('PREPARED')]});
 s.sendPipelineHistory.some=()=>{throw Error('pipeline some accessed')};
 return {s,c};
},true,'throws',true);
test('malicious pipeline record stage getter claims PREPARED',()=>{
 const r=row('INTENT_COMMITTED');Object.defineProperty(r,'stage',{get(){return 'PREPARED'},enumerable:true});
 return sub({sendPipelineHistory:[r]});
},false,true,true);
test('malicious pipeline proxy descriptor fails closed',()=>{
 const r=new Proxy(row('PREPARED'),{getOwnPropertyDescriptor(t,k){if(k==='stage')throw Error('trap');return Reflect.getOwnPropertyDescriptor(t,k)}});
 return sub({sendPipelineHistory:[r]});
},false,true,true);
test('malicious pipeline length getter spoofs empty array',()=>{
 const a=[row('INTENT_COMMITTED')];return sub({sendPipelineHistory:new Proxy(a,{get(t,k,r){if(k==='length')return 0;return Reflect.get(t,k,r)}})});
},false,true,true);
test('pipeline missing stage cannot authorize update',()=>sub({sendPipelineHistory:[{runEpoch:'E',attempt:1}]}),false,true,true);
test('pipeline nonarray cannot authorize update',()=>sub({sendPipelineHistory:{length:0}}),false,true,true);
test('STOPPED with matching prior uncertain pipeline is not safe for update',()=>{
 const s=clone({status:'STOPPED',queue:[],sendAttempt:1,sendPipelineHistory:[row('CLICK_INVOKED')]});
 return {s,c:{isRunning:false}};
},false,true,true);
test('queue index proxy cannot make wrong prompt look identical',()=>{
 const a=['NOT_PENDING'],s=clone({phase:'SUBMITTING',currentMessage:'pending',sendAttempt:1});
 s.queue=new Proxy(a,{get(t,k,r){if(k==='0')return 'pending';return Reflect.get(t,k,r)}});
 return {s,c:control()};
},false,true,true);
test('queue own index getter cannot grant Send-safe update',()=>{
 const a=['NOT_PENDING'];Object.defineProperty(a,'0',{get(){return 'pending'},configurable:true});
 return sub({queue:a});
},false,true,true);
test('queue length proxy denying real nonempty queue still matches real content',()=>{
 const a=['pending'];return sub({queue:new Proxy(a,{get(t,k,r){if(k==='length')return 0;return Reflect.get(t,k,r)}})});
},true,false,true);
test('queue length descriptor throwing fails closed',()=>{
 const a=['pending'];return sub({queue:new Proxy(a,{getOwnPropertyDescriptor(t,k){if(k==='length')throw Error('no owner');return Reflect.getOwnPropertyDescriptor(t,k)}})});
},false,true,true);
test('top-level queue own getter cannot grant update',()=>{
 const s=base();Object.defineProperty(s,'queue',{get(){return ['pending']},enumerable:true});
 return {s,c:control()};
},false,true,true);
test('top-level unresolved ledger getter cannot grant update',()=>{
 const s=base();Object.defineProperty(s,'unresolvedSubmissions',{get(){return []},enumerable:true});
 return {s,c:control()};
},false,true,true);
test('custom queue iterator is ignored by own snapshot',()=>{
 const a=['pending'];a[Symbol.iterator]=()=>{throw Error('unsafe iterator')};
 return sub({queue:a});
},true,true);
test('unsafe empty unresolved ledger getter is refused',()=>{
 const s=base();let attempts=0;Object.defineProperty(s,'unresolvedSubmissions',{get(){attempts++;return []}});
 return {s,c:control()};
},false,true,true);
assert.equal(outcomes.length,52);
const mutants=outcomes.filter(x=>x.security && x.prior!==x.updated);
assert(mutants.length>=15);
console.log(JSON.stringify({lane,total:outcomes.length,passed:outcomes.length,
 predecessorSHA256:hash(prior),candidateSHA256:hash(candidate),
 priorUnsafeCasesDiffering:mutants.length,productionWrites:0,
 physicalSends:0,releaseAuthority:false,cases:outcomes}));
