'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const P=require(require('node:path').resolve(process.argv[2]));
const out=process.argv[3];
function fixture(){
 const guard={schema:'ARCHIVE_SOURCE_PRE_SEND_GUARD_V1',runEpoch:'e',sourceMessage:'source',
  sourceTabId:11,sourceUrl:'https://chatgpt.com/c/source',documentId:'original-document',clickLatchedAt:100};
 const state={status:'RUNNING',phase:'READY',runEpoch:'e',cyclesCompleted:0,
  repeatSequence:['source','same','same'],queue:['same','same'],currentMessage:null,
  sendAttempt:0,submissionClickLatchedAt:null,submittedUserTurnCommitted:false,
  submittedUserTurnKey:null,archiveSourceGuard:guard,
  unresolvedSubmissions:[{runEpoch:'e',message:'source',replayAllowed:false,
   possibleSubmission:true,sourceTabId:11,sourceUrlAtSend:guard.sourceUrl,sourceClickIntentAt:100}],
  recentOccurrenceReceipts:[{id:'e/1/1',runEpoch:'e',cycle:1,ordinal:1,kind:'UNRESOLVED'}]};
 const env={stop:false,priorityStop:null,runEpoch:'e',isRunning:true,tabId:21,windowId:2,
  documentId:'new-doc',accountDigest:'acc',sourceAccountDigest:'acc',
  creationNonce:'create',sourceCreationNonce:'prior-create',occurrenceNonce:'occ2',
  previousOccurrenceNonce:'occ1',extensionCreated:true,authenticatedDocument:true,
  url:'https://chatgpt.com/',clickLatched:false,duplicateAttemptExists:false,
  manualStopPending:false,now:5000,stopEpoch:'stopFence1',ownerFingerprint:'fp',
  expectedVersion:1,attemptNonce:'attempt2'};
 const durable={version:1,stop:false,priorityStop:null,runEpoch:'e',
  epoch:'stopFence1',activeOwnerFingerprint:'fp',attempts:{}};
 const owner=P.prepare(state,env);assert(owner);
 return {state,env,durable,owner};
}
let cases=[];
function reserve(name,mutate,expected){
 const f=fixture();mutate(f);
 let accepted=false,error=null;
 try{accepted=Boolean(P.reserveAttempt(f.state,f.env,f.owner,f.durable));}
 catch(e){error=String(e);}
 cases.push({name,expected,accepted,error,pass:!error&&accepted===expected});
}
function terminal(name,mutate,expected){
 const f=fixture(),reserved=P.reserveAttempt(f.state,f.env,f.owner,f.durable);
 assert(reserved,"valid reservation required");
 const p={...f.env,expectedVersion:2,now:8000};
 const o=n=>({runEpoch:'e',occurrenceId:'e/1/2',creationNonce:'create',tabId:21,
  documentId:'new-doc',accountDigest:'acc',occurrenceNonce:'occ2',
  promptDigest:P.hash('same'),url:'https://chatgpt.com/',
  userTurnKey:'turn2',assistantSignature:'assistant2',observedAt:n,
  terminalConfirmed:true,originalSourceStillQuarantined:true});
 let obs=[o(6000),o(7000)];mutate(f,reserved,p,obs);
 let accepted=false,error=null;
 try{accepted=Boolean(P.terminalCredit(f.state,p,f.owner,reserved,obs));}
 catch(e){error=String(e);}
 cases.push({name,expected,accepted,error,pass:!error&&accepted===expected});
}
// QA1147: Historical intent evidence is not optional or repairable by a
// fresh per-occurrence Send intent. Fail closed on schema/identity/time drift.
const historical=(over={})=>({
 schema:'QA1061_PER_OCCURRENCE_ONE_USE_INTENT_V1',
 occurrenceId:'e/1/99',runEpoch:'e',documentId:'historic-doc',
 tabId:55,creationNonce:'old-create',occurrenceNonce:'history-1',
 nonce:'older-attempt',promptDigest:'historic-digest',suffixDigest:'historic-suffix',
 sourceDigest:'historic-source',createdAt:3000,
 possibleSend:true,replayAllowed:false,...over});
reserve('historical attempt schema mismatch blocks a new Send intent',f=>{
 f.durable.attempts.history1=historical({schema:'FORGED_SCHEMA'});
},false);
reserve('historical possible Send false blocks a new Send intent',f=>{
 f.durable.attempts.history1=historical({possibleSend:false});
},false);
reserve('historical replay authorization true blocks a new Send intent',f=>{
 f.durable.attempts.history1=historical({replayAllowed:true});
},false);
reserve('historical invalid negative creation time blocks new Send',f=>{
 f.durable.attempts.history1=historical({createdAt:-3});
},false);
reserve('historical future creation time blocks new Send',f=>{
 f.durable.attempts.history1=historical({createdAt:f.env.now+1000});
},false);
reserve('historical attempt key and owner nonce mismatch blocks new Send',f=>{
 f.durable.attempts.history1=historical({occurrenceNonce:'wrong-key'});
},false);
reserve('historical malformed document id blocks new Send',f=>{
 f.durable.attempts.history1=historical({documentId:0});
},false);
reserve('duplicated historical attempt nonce across two records blocks new Send',f=>{
 f.durable.attempts.history1=historical();
 f.durable.attempts.history2=historical({occurrenceId:'e/1/98',occurrenceNonce:'history-2'});
},false);
reserve('conflicting archived original click with alternate message blocks new Send',f=>{
 f.state.unresolvedSubmissions.push({
  ...f.state.unresolvedSubmissions[0],message:'altered-original'
 });
},false);
reserve('conflicting archived original replay authorization blocks new Send',f=>{
 f.state.unresolvedSubmissions.push({
  ...f.state.unresolvedSubmissions[0],replayAllowed:true
 });
},false);
reserve('unsafe fractional archived original click timestamp blocks new Send',f=>{
 f.state.archiveSourceGuard.clickLatchedAt=100.5;
 f.state.unresolvedSubmissions[0].sourceClickIntentAt=100.5;
},false);
terminal('duplicated historical nonce across foreign receipts blocks credit',(f,d)=>{
 d.attempts.foreignA=historical();
 d.attempts.foreignB=historical({occurrenceId:'e/1/98',occurrenceNonce:'history-2'});
},false);
terminal('historical forged future receipt blocks terminal credit',(f,d)=>{
 d.attempts.history1=historical({createdAt:999999});
},false);
terminal('historical attempt missing physical tab id blocks terminal credit',(f,d)=>{
 d.attempts.history1=historical({tabId:null});
},false);
terminal('historical attempt wrong identity tuple blocks terminal credit',(f,d)=>{
 d.attempts.history1=historical({occurrenceNonce:'wrong-key'});
},false);

const receipt={schema:'QA1150-additional-15-contradictory-history-negative-cases-v1',
 population:cases.length,passing:cases.filter(x=>x.pass).length,
 failing:cases.filter(x=>!x.pass).length,cases,noPhysicalSend:true,noApplicationCodeChanged:true};
fs.writeFileSync(out,JSON.stringify(receipt,null,2)+'\n');
console.log(JSON.stringify({population:receipt.population,passing:receipt.passing,failing:receipt.failing,failedCases:cases.filter(x=>!x.pass).map(x=>x.name)}));
