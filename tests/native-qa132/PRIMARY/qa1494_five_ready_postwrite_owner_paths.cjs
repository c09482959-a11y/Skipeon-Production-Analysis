'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict'),vm=require('node:vm'),crypto=require('node:crypto');
const src=process.argv[2],out=process.argv[3];
const bytes=fs.readFileSync(src),source=bytes.toString('utf8');
const sourceSHA256=crypto.createHash('sha256').update(bytes).digest('hex').toUpperCase();
function extract(start,end){
 const a=source.indexOf(start),b=source.indexOf(end,a+start.length);
 assert(a>=0&&b>a,'source marker missing');
 return source.slice(a,b);
}
const helper=extract('async function exactReadyPostwriteOwner(next, stillOwned) {',
 '\n}\n\nasync function recordBusyReadyObservation')+'\n}';
const begin=source.indexOf('async function waitForSafeSubmissionWindow(state)');
const ending=source.indexOf('async function establishSubmissionBaseline(',begin);
assert(begin>0&&ending>begin);
const ready=source.slice(begin,ending);
const assign=/Object\.assign\(state,\s*(next|acceptedWindow|clearedWindow)\);/g;
const tails=[];
let m;
while((m=assign.exec(ready))!==null){
 const variable=m[1];
 const marker='if (!stillReadyOwner() || !await persistState('+variable+', true)';
 const at=ready.lastIndexOf(marker,m.index);
 if(at<0||m.index-at>700)continue;
 const tail=ready.slice(at,m.index+m[0].length);
 const line=source.slice(0,begin+m.index).split('\n').length;
 if(!tail.includes("status !== 'RUNNING') return null"))continue;
 assert(tail.includes("status !== 'RUNNING') return null"));
 tails.push({variable,tail,sourceLine:source.slice(0,begin+m.index).split('\n').length});
}
assert.equal(tails.length,5,'exactly five eligible legacy READY bypasses expected');
const cases=[];
async function run(tail,ordinal,name,approved,opts={}){
 const state={status:'RUNNING',phase:'READY',runEpoch:'qa1494-owner',tabId:84,
  targetUrl:'https://chatgpt.com/c/ready',queue:['untouched pending','original tail'],sendAttempt:0};
 const original=JSON.stringify(state);
 const local={automationState:structuredClone(state),automationRunEpoch:state.runEpoch,
  automationUserStop:false,skipeonStopPriorityIntentV1:null};
 const session={skipeonStopRecoveryFenceV1:null};
 if(opts.noPriority)delete local.skipeonStopPriorityIntentV1;
 if(opts.noSession)delete session.skipeonStopRecoveryFenceV1;
 let persistence=0,localReads=0,sessionReads=0;
 const ctx={Object,JSON,Boolean,state,ordinal,stillReadyOwner:()=>true,
  AUTOMATION_STATE_KEY:'automationState',AUTOMATION_EPOCH_KEY:'automationRunEpoch',
  AUTOMATION_STOP_KEY:'automationUserStop',
  durableStateFingerprint:(s,r)=>JSON.stringify([Boolean(r),s]),
  sameDurableSerializedOwners:(a,b)=>a===b,
  persistState:async next=>{
   persistence++;
   local.automationState=structuredClone(next);
   if(opts.afterPersist)opts.afterPersist(local,session);
   return true;
  },
  chrome:{storage:{
   local:{get:async keys=>{
    localReads++;
    const result=Object.fromEntries(keys.filter(k=>Object.hasOwn(local,k))
     .map(k=>[k,structuredClone(local[k])]));
    if(opts.afterLocalRead)opts.afterLocalRead(local,session,localReads);
    return result;
   }},
   session:{get:async key=>{
    sessionReads++;
    const result=Object.fromEntries([key].filter(k=>Object.hasOwn(session,k))
     .map(k=>[k,structuredClone(session[k])]));
    if(opts.afterSessionRead)opts.afterSessionRead(local,session,sessionReads);
    return result;
   }}
  }}
 };
 if(opts.noSessionAPI)delete ctx.chrome.storage.session;
 try{
  const program=helper+'\nglobalThis.apply=async()=>{const '+tail.variable+
    "={...state,recoveryReason:'QUALIFIED_'+String(ordinal),readyStableSince:221};\n"+
    tail.tail+"\nreturn true;};";
  vm.runInNewContext(program,ctx);
  const response=await ctx.apply();
  if(approved){
   assert.equal(response,true,'unchanged owner should still admit original state');
   assert.equal(state.recoveryReason,'QUALIFIED_'+String(ordinal));
   assert.equal(state.readyStableSince,221);
  }else{
   assert.equal(response,null,'Stop/replaced owner must refuse in-memory READY adoption');
   assert.equal(JSON.stringify(state),original,'rejected owner cannot adopt stale READY memory');
  }
  assert.equal(persistence,1,'only one original durable write attempt');
  cases.push({pathOrdinal:ordinal,sourceLine:tail.sourceLine,caseName:name,passed:true,
   localReads,sessionReads,persistence});
 }catch(e){
  cases.push({pathOrdinal:ordinal,sourceLine:tail.sourceLine,caseName:name,passed:false,
   error:String(e).slice(0,360),localReads,sessionReads,persistence});
 }
}
(async()=>{
 for(let n=0;n<tails.length;n++){
  const t=tails[n],id=n+1;
  await run(t,id,'unchanged owner may publish READY window',true);
  await run(t,id,'Manual Stop during durable write denies READY adoption',false,{afterPersist:l=>l.automationUserStop=true});
  await run(t,id,'priority Stop during durable write denies READY adoption',false,{afterPersist:l=>l.skipeonStopPriorityIntentV1={nonce:'priority'}});
  await run(t,id,'emergency session Stop during write denies READY adoption',false,{afterPersist:(l,s)=>s.skipeonStopRecoveryFenceV1={nonce:'session'}});
  await run(t,id,'successor epoch during write denies READY adoption',false,{afterPersist:l=>l.automationRunEpoch='successor'});
  await run(t,id,'replaced queued tail during write denies READY adoption',false,{afterPersist:l=>l.automationState.queue[1]='alien'});
  await run(t,id,'missing priority tombstone denies READY adoption',false,{noPriority:true});
  await run(t,id,'missing emergency session tombstone denies READY adoption',false,{noSession:true});
  await run(t,id,'unavailable session API denies READY adoption',false,{noSessionAPI:true});
  await run(t,id,'late session Stop after final local owner snapshot denies READY adoption',false,
   {afterLocalRead:(l,s,count)=>{if(count===3)s.skipeonStopRecoveryFenceV1={nonce:'late-stop'}}});
 }
 const passing=cases.filter(x=>x.passed).length,failing=cases.length-passing;
 const report={schema:'QA1494-five-READY-adoptions-exact-source-50-negative-positive-cases-v1',
 sourceSHA256,paths:tails.map(x=>({variable:x.variable,sourceLine:x.sourceLine})),
 passing,failing,total:cases.length,cases,physicalSends:0,terminalCredits:0};
 fs.writeFileSync(out,JSON.stringify(report,null,2)+'\n');
 console.log('RESULT',passing,'/',cases.length,'PASS');
 for(const x of cases)if(!x.passed)console.log('RED',x.pathOrdinal,x.caseName,x.error.slice(0,170));
 if(failing)process.exitCode=1;
})().catch(e=>{console.error(e);process.exitCode=2});
