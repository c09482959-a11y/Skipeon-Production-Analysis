'use strict';
const {stripTypedSendChangesFromHistoricalMutation}=require('./qa_v4_reconstitute_previous_immutable_source.cjs');
const assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),crypto=require('node:crypto');
const [lane]=process.argv.slice(2);
const newPath=require('node:path').resolve('application','background.js');
const {restoreSubmissionBaseline}=require('./qa_submission_baseline_predecessor_reconstruct.cjs');
const {restoreCycleOwnData}=require('./qa_cycle_own_data_predecessor_reconstruct.cjs');
const {restoreRenderedOwnData}=require('./qa_rendered_own_data_predecessor_reconstruct.cjs');
const {restoreSubmissionSnapshot}=require('./qa_submission_snapshot_predecessor_reconstruct.cjs');
assert(['PRIMARY','IDENTICAL'].includes(lane));
const sha=x=>crypto.createHash('sha256').update(x).digest('hex').toUpperCase();
let modern=fs.readFileSync(newPath,'utf8'),old=restoreSubmissionBaseline(restoreSubmissionSnapshot(restoreRenderedOwnData(restoreCycleOwnData(modern))));
old=stripTypedSendChangesFromHistoricalMutation(old);
assert.equal(sha(old),'8E3C9E7A14D63D3DAEDB759A24D72B00D623BC55E9DE97DEB62202C7892E2CF4');
assert.equal(sha(modern),'DC90C9D40DAF782C53F93C2862461893F47D28B5CE479A16F2F933ED1AF1C0D0');
function extract(s,name){
 const a=s.indexOf('function '+name+'(');
 assert(a>=0,name);
 const b=s.indexOf('\n}\n',a)+2;
 assert(b>a,name);
 return s.slice(a,b);
}
const support=['normalizeText','exactRenderedUserTextMatches','attributableRenderedMarkdownUserTurn'];
function context(source,updated){
 const ctx=vm.createContext({Array,Set,Object,Number,Math,Date,console,
   exactSignedInMarkdownLinkRender:()=>false});
 const script=support.map(n=>extract(source,n)).join('\n')+'\n'+

   extract(source,'findSubmissionEvidence');
 vm.runInContext(script,ctx);
 return ctx;
}
const previous=context(old,false),candidate=context(modern,true);
const base=()=>({status:'RUNNING',phase:'SUBMITTING',
 runEpoch:'E',tabId:7,targetUrl:'https://chatgpt.com/c/a',
 acknowledgementReviewHold:false,
 submissionClickLatchedAt:Date.now()-20000,
 queue:['queued'],currentMessage:'queued',sendAttempt:1,
 userCountBefore:1,maxUserTurnOrdinalBefore:1,userTurnKeysBefore:['old']});
const observation=()=>({ok:true,href:'https://chatgpt.com/c/a',
 userCount:2,userTurnKeys:['old','new'],userTurnOrdinals:[1,2],
 userTexts:['old message','queued'],latestUserTurnKey:'new',
 busy:false,composerText:''});
const simplify=x=>x===null?null:JSON.parse(JSON.stringify(x));
const outcomes=[];
function test(name,setup,wantNew,wantPrior,security=false){
 const {state,obs,expand=false}=setup();
 let n,p,priorThrow=false;
 try{n=simplify(candidate.findSubmissionEvidence(state,obs,expand))}
 catch(e){throw Error('candidate threw '+name+': '+e.stack)}
 assert.deepEqual(n,wantNew,'candidate '+name);
 try{p=simplify(previous.findSubmissionEvidence(state,obs,expand))}
 catch(e){priorThrow=true;p='THREW'}
 if(wantPrior!=='ANY')assert.deepEqual(p,wantPrior,'predecessor '+name);
 outcomes.push({name,new:n,old:p,priorThrow,security});
}
const standard=()=>({state:base(),obs:observation()});
const accepted={userTurnKey:'new'};
const unkeyed={userTurnKey:null};
test('valid original keyed one-new-turn acknowledgement',standard,accepted,accepted);
test('valid original baseline frozen array',()=>{
 const p=standard();Object.freeze(p.state.userTurnKeysBefore);return p;
},accepted,accepted);
test('valid two historical keyed baseline',()=>{
 const p=standard();p.state.userTurnKeysBefore=['old1','old2'];
 p.state.userCountBefore=2;p.state.maxUserTurnOrdinalBefore=2;
 p.obs.userCount=3;p.obs.userTurnKeys=['old1','old2','new'];
 p.obs.userTurnOrdinals=[1,2,3];p.obs.userTexts=['one','two','queued'];
 return p;
},accepted,accepted);
test('valid response raw exact-text variant',()=>{
 const p=standard();p.obs.userExactTextVariants=[['old message'],['queued']];return p;
},accepted,accepted);
test('reject contradictory user text raw variant',()=>{
 const p=standard();p.obs.userExactTextVariants=[['old message'],['NOT queued']];return p;
},null,null);
test('reject no matching rendered user turn',()=>{
 const p=standard();p.obs.userTexts[1]='NOT queued';return p;
},null,null);
test('reject reordered physical saved prefix',()=>{
 const p=standard();p.obs.userTurnKeys[0]='different';return p;
},null,null);
test('reject multiple new turns outside single owner',()=>{
 const p=standard();p.obs.userCount=3;p.obs.userTurnKeys=['old','other','new'];
 p.obs.userTexts=['old message','other','queued'];p.obs.userTurnOrdinals=[1,2,3];return p;
},null,null);
test('reject duplicate saved key',()=>{
 const p=standard();p.state.userTurnKeysBefore=['old','old'];
 p.state.userCountBefore=2;return p;
},null,null);
test('reject fallback saved identity',()=>{
 const p=standard();p.state.userTurnKeysBefore=['fallback-turn-1'];return p;
},null,null);
test('reject whitespace-corrupted saved identity',()=>{
 const p=standard();p.state.userTurnKeysBefore=['old '];return p;
},null,null);
test('reject saved non-string identity',()=>{
 const p=standard();p.state.userTurnKeysBefore=[42];return p;
},null,null);
test('reject missing historical owner and new text mismatch',()=>{
 const p=standard();p.state.userTurnKeysBefore=null;p.obs.userTexts[1]='DIFFERENT';return p;
},null,null);
test('legitimate absent legacy baseline remains count-only compatible',()=>{
 const p=standard();p.state.userTurnKeysBefore=null;return p;
},unkeyed,unkeyed);
test('legitimate empty baseline first submission',()=>{
 const p=standard();p.state.userCountBefore=0;
 p.state.userTurnKeysBefore=[];p.obs.userCount=1;p.obs.userTurnKeys=['new'];
 p.obs.userTexts=['queued'];p.obs.userTurnOrdinals=[1];return p;
},unkeyed,unkeyed);
test('reject malformed non-array persisted identity',()=>{
 const p=standard();p.state.userTurnKeysBefore='old';return p;
},null,null);
test('reject hidden sparse stored baseline',()=>{
 const p=standard();p.state.userTurnKeysBefore=new Array(1);return p;
},null,null);
test('getter-backed stored physical identity no longer proves Send',()=>{
 const p=standard();const a=['old'];
 Object.defineProperty(a,'0',{get(){return 'old'},enumerable:true,configurable:true});
 p.state.userTurnKeysBefore=a;return p;
},null,accepted,true);
test('getter-backed stored key throws without invoking getter',()=>{
 const p=standard();const a=['old'];
 Object.defineProperty(a,'0',{get(){throw Error('unsafe key accessor')},configurable:true});
 p.state.userTurnKeysBefore=a;return p;
},null,'THREW',true);
test('Proxy getter hides changed saved physical identity',()=>{
 const p=standard();const a=['DIFFERENT'];
 p.state.userTurnKeysBefore=new Proxy(a,{get(t,k,r){if(k==='0')return 'old';return Reflect.get(t,k,r)}});
 return p;
},null,accepted,true);
test('Proxy getOwnPropertyDescriptor trap fails closed',()=>{
 const p=standard();const a=['old'];
 p.state.userTurnKeysBefore=new Proxy(a,{getOwnPropertyDescriptor(t,k){if(k==='0')throw Error('unsafe');return Reflect.getOwnPropertyDescriptor(t,k)}});
 return p;
},null,'THREW',true);
test('custom baseline iterator throwing cannot influence owner',()=>{
 const p=standard();p.state.userTurnKeysBefore[Symbol.iterator]=()=>{throw Error('iterator used')};
 return p;
},accepted,'THREW',true);
test('custom baseline filter empty bypass cannot demote physical key to count fallback',()=>{
 const p=standard();p.state.userTurnKeysBefore.filter=()=>[];
 return p;
},accepted,unkeyed,true);
test('custom baseline filter throwing cannot cause invocation',()=>{
 const p=standard();p.state.userTurnKeysBefore.filter=()=>{throw Error('filter called')};
 return p;
},accepted,'THREW',true);
test('top-level persisted userTurnKeysBefore getter is rejected',()=>{
 const p=standard();Object.defineProperty(p.state,'userTurnKeysBefore',{get(){return ['old']},configurable:true});
 return p;
},null,accepted,true);
test('top-level persisted userTurnKeysBefore getter throwing does not execute',()=>{
 const p=standard();Object.defineProperty(p.state,'userTurnKeysBefore',{get(){throw Error('state getter')},configurable:true});
 return p;
},null,'THREW',true);
test('two saved keys hidden by forged length cannot create a physical identity',()=>{
 const p=standard();const a=['old','INTRUDER'];
 p.state.userTurnKeysBefore=new Proxy(a,{get(t,k,r){if(k==='length')return 1;
  if(k===Symbol.iterator)return function*(){yield 'old';yield 'INTRUDER'};
  return Reflect.get(t,k,r)}});
 return p;
},null,null,true);
test('own descriptor strings win over spoofed index getter with valid backing identity',()=>{
 const p=standard();const a=['old'];
 p.state.userTurnKeysBefore=new Proxy(a,{get(t,k,r){if(k==='0')return 'INTRUDER';return Reflect.get(t,k,r)}});
 return p;
},accepted,null,true);
assert.equal(outcomes.length,28);
const changed=outcomes.filter(x=>x.security&&JSON.stringify(x.new)!==JSON.stringify(x.old));
assert(changed.length>=9);
console.log(JSON.stringify({lane,total:outcomes.length,passed:outcomes.length,
predecessorSHA256:sha(old),candidateSHA256:sha(modern),
securityBehaviorChanges:changed.length,
physicalSends:0,productionWrites:0,releaseAuthority:false,results:outcomes}));
