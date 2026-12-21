'use strict';
const fs=require('node:fs'),crypto=require('node:crypto'),vm=require('node:vm'),assert=require('node:assert/strict');
const source=fs.readFileSync(process.argv[2]);
const actualSHA=crypto.createHash('sha256').update(source).digest('hex').toUpperCase();
assert.equal(actualSHA,process.argv[3]);
const src=source.toString('utf8');
const start=src.indexOf('async function recoverVanishedInFlightNewChat(state) {');
const finish=src.indexOf('\n}\n',start);
assert(start>0 && finish>start,'ACTUAL_LOST_TAB_SOURCE_NOT_FOUND');
let body=src.slice(start,finish+3);
assert.equal(body.split("if (typeof start !== 'number') return false;").length-1,1);
if(process.argv.includes('--remove-timestamp-guard'))
 body=body.replace("if (typeof start !== 'number') return false;","if (false) return false;");
const results=[];
async function check(name,setup,expected,opts={}){
 let closed=0,commits=0,prepares=0,persists=0,coercions=0,active=true;
 const state={status:'RUNNING',phase:'WAITING',runEpoch:'run',
  tabId:23,targetUrl:'https://chatgpt.com/',queue:['untouched prompt'],
  currentMessage:'untouched prompt',sendAttempt:1,
  responseStartedAt:Date.now()-125000,
  submissionClickLatchedAt:Date.now()-130000,submittedUserTurnCommitted:false,
  submittedUserTurnKey:null};
 const testing={setCoercions:n=>{coercions=n;},
  getCoercions:()=>coercions,stop:()=>{active=false;}};
 setup(state,testing);
 const ctx=vm.createContext({Date,Array,Object,JSON,Number,String,console,
  normalizeChatTargetUrl:x=>typeof x==='string'?x:null,
  normalizeText:x=>typeof x==='string'?x.trim():'',
  recoveryOwnerFence:()=>()=>active,
  independentlyConfirmClosedTab:async tab=>{
    closed++;
    if(opts.changeOwnerDuringClose)state.tabId=24;
    if(opts.stopDuringClose)active=false;
    return tab===23;
  },
  commitNextQueuedOccurrence:async(s,def)=>{
    commits++;
    assert.equal(s,state);
    assert.equal(def.kind,'IN_FLIGHT_NEW_CHAT_TAB_CLOSED');
    assert.equal(def.possibleSubmission,true);
    assert.equal(def.rollover,true);
    return true;
  },
  prepareNextQueuedOccurrence:()=>{prepares++;},
  persistState:async()=>{persists++;return true;}
 });
 vm.runInContext(body,ctx);
 let observed,thrown;
 try{observed=await ctx.recoverVanishedInFlightNewChat(state);}
 catch(e){thrown=String(e);}
 const passed=thrown===undefined && observed===expected &&
   (expected ? (closed===1&&commits===1) : commits===0) &&
   (opts.noCoercion!==true || coercions===0) &&
   (opts.noClose!==true || closed===0) &&
   prepares===0 && persists===0;
 results.push({name,pass:passed,expected,observed,thrown,closed,commits,
  prepares,persists,coercions});
}
(async()=>{
 await check('positive old exact physical WAITING occurrence archives without replay',()=>{},true);
 await check('reject waiting with null timestamp',s=>{s.responseStartedAt=null;},false,{noClose:true});
 await check('reject waiting with missing timestamp',s=>{delete s.responseStartedAt;},false,{noClose:true});
 await check('reject waiting with string timestamp',s=>{s.responseStartedAt='1';},false,{noClose:true});
 await check('reject waiting with malicious valueOf timestamp',(s,x)=>{
   s.responseStartedAt={valueOf(){x.setCoercions(x.getCoercions()+1);return 1;}};
 },false,{noClose:true,noCoercion:true});
 await check('reject waiting with throwing coercion timestamp',s=>{
   s.responseStartedAt={valueOf(){throw Error('NEVER_COERCE_UNTRUSTED_DATE');}};
 },false,{noClose:true});
 await check('reject submitting with object click latch',(s,x)=>{
   s.phase='SUBMITTING';s.submissionClickLatchedAt={valueOf(){x.setCoercions(x.getCoercions()+1);return 1;}};
 },false,{noClose:true,noCoercion:true});
 await check('reject submitting with boolean click latch',s=>{
   s.phase='SUBMITTING';s.submissionClickLatchedAt=true;
 },false,{noClose:true});
 await check('reject recent WAITING timestamp',s=>{s.responseStartedAt=Date.now()-1000;},false,{noClose:true});
 await check('stop during closed tab read denies commit',()=>{},false,{stopDuringClose:true});
 await check('tab owner changed during closed tab read denies commit',()=>{},false,{changeOwnerDuringClose:true});
 const errors=results.filter(x=>!x.pass);
 console.log(JSON.stringify({schema:'skipeon-v1100-v1098-actual-lost-tab-source-timestamp-negative-mutation-v1',
   sourceSHA256:actualSHA,mutant:process.argv.includes('--remove-timestamp-guard'),
   tests:results.length,passed:results.length-errors.length,
   failed:errors,results,originalFixtureModified:false,
   physicalSends:0,releaseAuthority:false}));
 if(errors.length)process.exitCode=2;
})().catch(e=>{console.error(String(e.stack||e));process.exitCode=3;});
