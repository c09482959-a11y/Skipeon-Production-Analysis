'use strict';
// QA1526 real application-source extracted post-persist acknowledgment race proof.
// All storage objects are controlled test fixtures, NEVER user Chrome or real Sends.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),vm=require('node:vm'),crypto=require('node:crypto');
const HERE=__dirname;
const srcFile=path.resolve(HERE,'..','..','application','background.js');
const raw=fs.readFileSync(srcFile);
const sha=buf=>crypto.createHash('sha256').update(buf).digest('hex').toUpperCase();
const code=raw.toString('utf8');
const part=(a,b)=>{
 const i=code.indexOf(a),j=code.indexOf(b,i+a.length);
 assert(i>=0&&j>i,'missing/overlapping source markers '+a+' '+b);
 return code.slice(i,j);
};
const fingerprint=part('function durableStateFingerprint(', '// Normalize developer-visible failures');
const postWrite=part('async function exactReadyPostwriteOwner(', 'async function recordBusyReadyObservation(');
const acknowledge=part('async function commitSubmissionAcknowledgment(', '// Text insertion evidence is separate from Send intent');
const shaExpected=process.env.QA1526_SOURCE_SHA;
if(shaExpected)assert.equal(sha(raw),shaExpected,'wrong exact source');
assert.equal(fingerprint.includes('function sameDurableSerializedOwners'),true);
assert.equal(postWrite.includes('async function exactReadyPostwriteOwner'),true);
assert.equal(acknowledge.includes('async function commitSubmissionAcknowledgment'),true);
const clone=x=>structuredClone(x);
const all=[];
async function trial(name,change,expected,mutatingReadAt=0) {
 const parent={
  status:'RUNNING',phase:'SUBMITTING',currentMessage:'test-owned',
  queue:['test-owned','independent-tail'],runEpoch:'owned-epoch-1',
  tabId:12,targetUrl:'https://chatgpt.com/c/test-owned',sendAttempt:1,
  submissionClickLatchedAt:Date.now()-1000,
  userTurnKeysBefore:['prior-user-1'],
  submittedUserTurnCommitted:false,submittedUserTurnKey:null,
  sourceSequence:['test-owned','independent-tail'],
  repeatSequence:['test-owned','independent-tail']
 };
 const f={state:parent,stored:null,stop:false,epoch:parent.runEpoch,priority:null,session:null,
  omitPriority:false,omitSession:false,persistAccepted:name!=='durable storage ACK write rejection',localReads:0,sessionReads:0,
  committed:false,hadClick:false,persistCount:0};
 const witness={
  Date,Boolean,Number,Array,Object,JSON,Set,
  AUTOMATION_STOP_KEY:'automationUserStop',AUTOMATION_EPOCH_KEY:'automationRunEpoch',
  AUTOMATION_STATE_KEY:'automationState',
  recoveryOwnerFence:s=>()=>s.status==='RUNNING'&&s.runEpoch==='owned-epoch-1',
  persistState:async (next,running,queueAdvance)=>{
   assert.equal(running,true);
   assert.equal(queueAdvance,true);
   f.persistCount++;
   if(!f.persistAccepted)return false;
   f.stored=clone(next);f.committed=true;
   if(change)change(f);
   return true;
  },
  chrome:{storage:{
   local:{get:async()=>{
    f.localReads++;
    if(mutatingReadAt===f.localReads && change)change(f);
    const r={
     automationUserStop:f.stop,automationRunEpoch:f.epoch,
     automationState:clone(f.stored)
    };
    if(!f.omitPriority)r.skipeonStopPriorityIntentV1=f.priority;
    return r;
   }},
   session:{get:async()=>{
    f.sessionReads++;
    if(f.omitSession)return {};
    return {skipeonStopRecoveryFenceV1:f.session};
   }}
  }},
  notifyPopup:()=>{throw Error('Unexpected unrelated popup mutation');}
 };
 const ctx=vm.createContext(witness);
 vm.runInContext(fingerprint+'\n'+postWrite+'\n'+acknowledge+
   '\nthis.testAck = commitSubmissionAcknowledgment;',ctx);
 const before=clone(parent);
 let result;
 try {
  result=await ctx.testAck(parent,{submitted:true,userTurnKey:'new-2',userCount:2,busy:false});
 }catch(error){
  // Fail closed is safe but a thrown error must be investigated, not counted as a pass.
  throw new Error(name+' threw unexpectedly '+error.stack);
 }
 const match=result===expected;
 const same=JSON.stringify(parent)===JSON.stringify(before);
 const refusedWithoutReplay= name==='durable storage ACK write rejection'
   ? parent.phase!=='WAITING' : same;
 const detail={name,expected,actual:result,
  unexpectedPublication:!expected&&parent.phase==='WAITING',
  passed:match&&(!expected?refusedWithoutReplay:true),
  phase:parent.phase,durableStop:f.stop,prioritySet:!!f.priority,sessionStopSet:!!f.session,
  durablePostwriteReads:f.localReads,commits:f.persistCount,physicalSends:0};
 all.push(detail);
 return detail;
}
async function main(){
 const tests=[
  ['valid exact owner positive',null,true],
  ['durable local Stop after accepted ACK',f=>{f.stop=true;},false],
  ['priority Stop after accepted ACK',f=>{f.priority={stop:true};},false],
  ['emergency session Stop after accepted ACK',f=>{f.session={stop:true};},false],
  ['fresh epoch took over after accepted ACK',f=>{f.epoch='owned-epoch-2';f.stored.runEpoch='owned-epoch-2';},false],
  ['queue tail changed in canonical storage',f=>{f.stored.queue[1]='rival-tail';},false],
  ['canonical current prompt changed',f=>{f.stored.currentMessage='rival-current';},false],
  ['missing local Stop priority tombstone',f=>{f.omitPriority=true;},false],
  ['missing emergency session Stop tombstone',f=>{f.omitSession=true;},false],
  ['durable storage ACK write rejection',null,false]
 ];
 for(const [name,change,expected] of tests) await trial(name,change,expected);
 const bad=all.filter(x=>!x.passed);
 const summary={schema:'QA1526-exact-source-ack-cross-context-postwrite-stop-race-proof-v1',
 utc:new Date().toISOString(),candidateSourceSHA256:sha(raw),
 total:all.length,passed:all.length-bad.length,failed:bad.length,
 dangerousUnexpectedPublications:all.filter(x=>x.unexpectedPublication).length,
 sourceTarget:'commitSubmissionAcknowledgment post persistState -> Object.assign',
 exactReadyPostwriteOwnerSourceExtracted:true,
 storageEnvironment:'isolated controlled Chrome local/session emulation; NOT actual browser',
 physicalSends:0,userChromeTouched:false,sourceModified:false,
 release:'BLOCKED',tests:all};
 fs.writeFileSync(path.join(HERE,process.env.QA1526_RECEIPT||'QA1526_ACK_CROSSCONTEXT_RACE_PROOF.json'),JSON.stringify(summary,null,2)+'\n');
 console.log('QA1526_ACK_OWNER_RACE',JSON.stringify({source:sha(raw),passed:summary.passed,total:summary.total,dangerousUnexpectedPublications:summary.dangerousUnexpectedPublications,errors:bad.map(x=>x.name)}));
 if(process.env.QA1526_EXPECT_ALL_GREEN==='1'&&bad.length)process.exitCode=1;
}
main().catch(e=>{console.error(e.stack);process.exitCode=2;});
