'use strict';
const {stripTypedSendChangesFromHistoricalMutation}=require('./qa_v4_reconstitute_previous_immutable_source.cjs');
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),crypto=require('node:crypto');
const [lane]=process.argv.slice(2);
const newPath=require('node:path').resolve('application','background.js');
const {restoreSubmissionSnapshot}=require('./qa_submission_snapshot_predecessor_reconstruct.cjs');
const {restoreCycleOwnData}=require('./qa_cycle_own_data_predecessor_reconstruct.cjs');
const {restoreRenderedOwnData}=require('./qa_rendered_own_data_predecessor_reconstruct.cjs');
assert(['PRIMARY','IDENTICAL'].includes(lane));
const sha=x=>crypto.createHash('sha256').update(x).digest('hex').toUpperCase();
let updated=fs.readFileSync(newPath,'utf8'),older=restoreSubmissionSnapshot(restoreRenderedOwnData(restoreCycleOwnData(updated)));
older=stripTypedSendChangesFromHistoricalMutation(older);
assert.equal(sha(older),'1A1499148C8417A904A806D1FBECF97639E0EAB6620BE718D71165A20A3FA069');
assert.equal(sha(updated),'DC90C9D40DAF782C53F93C2862461893F47D28B5CE479A16F2F933ED1AF1C0D0');
function extract(src,name) {
 const i=src.indexOf('function '+name+'(');assert(i>=0,name);
 const e=src.indexOf('\n}\n',i)+2;assert(e>i,name);
 return src.slice(i,e);
}
function context(src){
 const ctx=vm.createContext({Array,Set,Object,Number,Math,Date,console,
 exactSignedInMarkdownLinkRender:()=>false});
 const js=['normalizeText','exactRenderedUserTextMatches','attributableRenderedMarkdownUserTurn',
 'findSubmissionEvidence'].map(n=>extract(src,n)).join('\n');
 vm.runInContext(js,ctx);return ctx;
}
const before=context(older),after=context(updated);
const state=()=>({status:'RUNNING',phase:'SUBMITTING',runEpoch:'owned',
  tabId:7,targetUrl:'https://chatgpt.com/c/owned',
  currentMessage:'queued',queue:['queued'],sendAttempt:1,
  submissionClickLatchedAt:Date.now()-3000,
  userCountBefore:1,userTurnKeysBefore:['native-before'],
  maxUserTurnOrdinalBefore:1});
const snapshot=()=>({ok:true,href:'https://chatgpt.com/c/owned',
 userCount:2,userTurnKeys:['native-before','native-after'],userTurnOrdinals:[1,2],
 userTexts:['earlier','queued'],latestUserTurnKey:'native-after',
 busy:false,composerText:''});
const norm=x=>x===null?null:JSON.parse(JSON.stringify(x));
const outcomes=[];
function test(name,setup,expectedNew,expectedOld='ANY',security=false){
 const {st,obs}=setup();
 let next,past,oldError=false;
 try{next=norm(after.findSubmissionEvidence(st,obs));}
 catch(e){throw Error('new source threw '+name+': '+e.stack)}
 assert.deepEqual(next,expectedNew,'new '+name);
 try{past=norm(before.findSubmissionEvidence(st,obs));}
 catch(e){oldError=true;past='THREW'}
 if(expectedOld!=='ANY')assert.deepEqual(past,expectedOld,'old '+name);
 outcomes.push({name,previous:past,new:next,oldError,security});
}
const base=()=>({st:state(),obs:snapshot()});
const accepted={userTurnKey:'native-after'};
test('valid native owned keyed user turn',base,accepted,accepted);
test('valid stored two-key prefix with single new user turn',()=>{
 const x=base();x.st.userTurnKeysBefore=['prior1','prior2'];x.st.userCountBefore=2;
 x.st.maxUserTurnOrdinalBefore=2;
 x.obs.userCount=3;x.obs.userTurnKeys=['prior1','prior2','native-after'];
 x.obs.userTurnOrdinals=[1,2,3];x.obs.userTexts=['one','two','queued'];return x;
},accepted,accepted);
test('valid native raw text evidence',()=>{
 const x=base();x.obs.userExactTextVariants=[['earlier'],['queued']];return x;
},accepted,accepted);
test('valid frozen source observer fields',()=>{
 const x=base();Object.freeze(x.obs.userTurnKeys);Object.freeze(x.obs.userTexts);return x;
},accepted,accepted);
test('valid null ordinal legacy identity',()=>{
 const x=base();x.st.maxUserTurnOrdinalBefore=null;x.obs.userTurnOrdinals=[null,null];return x;
},accepted,accepted);
test('valid keyed-to-unkeyed append only with ordered original baseline',()=>{
 const x=base();x.obs.userTurnKeys[1]=null;return x;
},{userTurnKey:null},{userTurnKey:null});
test('valid no-baseline legacy count-only if exact appended text',()=>{
 const x=base();x.st.userTurnKeysBefore=[];x.st.userCountBefore=1;
 x.obs.userTurnKeys=[null,null];return x;
},{userTurnKey:null},{userTurnKey:null});
test('reject wrong exact new user text',()=>{
 const x=base();x.obs.userTexts[1]='unrelated';return x;
},null,null);
test('reject extra same-chat user turn after baseline',()=>{
 const x=base();x.obs.userTurnKeys.push('later');
 x.obs.userTexts.push('manual');x.obs.userCount=3;
 x.obs.userTurnOrdinals.push(3);return x;
},null,null);
test('reject changed baseline keyed identity',()=>{
 const x=base();x.obs.userTurnKeys[0]='different';return x;
},null,null);
test('reject contradictory raw exact variants',()=>{
 const x=base();x.obs.userExactTextVariants=[['earlier'],['different bytes']];return x;
},null,null);
test('reject missing current user text',()=>{
 const x=base();x.obs.userTexts.pop();return x;
},null,null);
test('getter-backed snapshot.userTexts cannot prove physical Send',()=>{
 const x=base();Object.defineProperty(x.obs,'userTexts',{get(){return ['earlier','queued']}});
 return x;
},null,accepted,true);
test('getter-backed snapshot.userTurnKeys cannot prove physical Send',()=>{
 const x=base();Object.defineProperty(x.obs,'userTurnKeys',{get(){return ['native-before','native-after']}});
 return x;
},null,accepted,true);
test('getter-backed snapshot.userCount cannot prove physical Send',()=>{
 const x=base();Object.defineProperty(x.obs,'userCount',{get(){return 2}});
 return x;
},null,accepted,true);
test('getter-backed snapshot.ok cannot authorize identity',()=>{
 const x=base();Object.defineProperty(x.obs,'ok',{get(){return true}});
 return x;
},null,accepted,true);
test('snapshot userTexts accessor may throw but cannot throw from candidate',()=>{
 const x=base();Object.defineProperty(x.obs,'userTexts',{get(){throw Error('untrusted DOM getter')}});
 return x;
},null,'THREW',true);
test('snapshot proxy ownKeys trap fails closed without calling old observer getters',()=>{
 const x=base();x.obs=new Proxy(x.obs,{ownKeys(){throw Error('untrusted own keys')}});
 return x;
},null,accepted,true);
test('snapshot Proxy GET spoofed target user text denied',()=>{
 const x=base();x.obs.userTexts=['earlier','unrelated'];
 x.obs=new Proxy(x.obs,{get(t,k,r){
  if(k==='userTexts')return ['earlier','queued'];
  return Reflect.get(t,k,r);
 }});return x;
},null,accepted,true);
test('snapshot Proxy GET spoofed baseline key denied',()=>{
 const x=base();x.obs.userTurnKeys=['wrong','native-after'];
 x.obs=new Proxy(x.obs,{get(t,k,r){
  if(k==='userTurnKeys')return ['native-before','native-after'];
  return Reflect.get(t,k,r);
 }});return x;
},null,accepted,true);
test('snapshot userTurnKeys indexed getter cannot pretend native baseline',()=>{
 const x=base();const a=['wrong','native-after'];
 Object.defineProperty(a,0,{get(){return 'native-before'},configurable:true});
 x.obs.userTurnKeys=a;return x;
},null,accepted,true);
test('snapshot userTexts indexed getter cannot pretend exact user text',()=>{
 const x=base();const a=['earlier','wrong'];
 Object.defineProperty(a,1,{get(){return 'queued'},configurable:true});
 x.obs.userTexts=a;return x;
},null,accepted,true);
test('snapshot userTurnKeys custom .every returning true cannot override baseline',()=>{
 const x=base();x.obs.userTurnKeys=['wrong','native-after'];
 x.obs.userTurnKeys.every=()=>true;
 return x;
},null,null,true);
test('snapshot userTexts custom .some throwing cannot affect own extraction',()=>{
 const x=base();x.obs.userExactTextVariants=[['earlier'],['queued']];
 x.obs.userExactTextVariants[1].some=()=>{throw Error('custom some');};
 return x;
},accepted,'THREW',true);
test('snapshot nested raw variant custom .some falsely returns matched',()=>{
 const x=base();x.obs.userExactTextVariants=[['earlier'],['wrong']];
 x.obs.userExactTextVariants[1].some=()=>true;
 return x;
},null,accepted,true);
test('snapshot nested raw variant accessor cannot pretend matching',()=>{
 const x=base();const a=['wrong'];Object.defineProperty(a,0,{get(){return 'queued'}});
 x.obs.userExactTextVariants=[['earlier'],a];
 return x;
},null,accepted,true);
test('snapshot sparse indexed userText cannot count as exact physical user turn',()=>{
 const x=base();delete x.obs.userTexts[1];return x;
},null,null,true);
test('snapshot sparse keys must not prove physical append',()=>{
 const x=base();delete x.obs.userTurnKeys[0];return x;
},null,null,true);
test('inherited userTurns cannot prove physical identity',()=>{
 const x=base();const proto={userTurnKeys:['native-before','native-after']};
 delete x.obs.userTurnKeys;Object.setPrototypeOf(x.obs,proto);
 return x;
},null,accepted,true);
test('bounded observer array length rejects implausible 10001 slots',()=>{
 const x=base();x.obs.userTurnKeys.length=10001;return x;
},null,null,true);
assert.equal(outcomes.length,30);
const count=outcomes.filter(x=>x.security&&JSON.stringify(x.previous)!==JSON.stringify(x.new)).length;
assert(count>=11);
console.log(JSON.stringify({lane,cases:outcomes.length,passed:outcomes.length,
 predecessorSHA256:sha(older),candidateSHA256:sha(updated),
 predecessorSecurityBehaviorDifferences:count,sourceWrites:0,
 physicalSends:0,releaseAuthority:false,outcomes}));
