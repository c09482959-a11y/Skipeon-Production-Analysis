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
reserve('control valid durable reservation',()=>{},true);
reserve('missing attempts ledger never becomes empty history',f=>{delete f.durable.attempts;},false);
reserve('null attempts ledger cannot reset one-use history',f=>{f.durable.attempts=null;},false);
reserve('array attempts ledger cannot become appendable object',f=>{f.durable.attempts=[];},false);
reserve('string attempts ledger cannot become appendable object',f=>{f.durable.attempts='';},false);
reserve('unsafe MAX_SAFE_INTEGER version cannot be incremented',f=>{f.durable.version=Number.MAX_SAFE_INTEGER;f.env.expectedVersion=f.durable.version;},false);
reserve('fractional persisted version cannot prove atomic CAS',f=>{f.durable.version=1.5;f.env.expectedVersion=1.5;},false);
terminal('control distinct physical terminal proof',()=>{},true);
terminal('foreign malformed historical intent missing schema invalidates credit',(f,d)=>{d.attempts.foreign={occurrenceId:'e/1/3',runEpoch:'e',nonce:'foreign'};},false);
terminal('foreign historical intent null nonce invalidates credit',(f,d)=>{d.attempts.foreign={schema:'QA1061_PER_OCCURRENCE_ONE_USE_INTENT_V1',occurrenceId:'e/1/3',nonce:null};},false);
terminal('foreign historical attempt malformed creation time invalidates credit',(f,d)=>{d.attempts.foreign={schema:'QA1061_PER_OCCURRENCE_ONE_USE_INTENT_V1',occurrenceId:'e/1/3',nonce:'foreign',createdAt:1.5};},false);
terminal('foreign historical intent replayable true invalidates credit',(f,d)=>{d.attempts.foreign={schema:'QA1061_PER_OCCURRENCE_ONE_USE_INTENT_V1',occurrenceId:'e/1/3',nonce:'foreign',replayAllowed:true};},false);
terminal('unsafe persisted terminal version cannot prove CAS',(f,d,p)=>{d.version=Number.MAX_SAFE_INTEGER;p.expectedVersion=d.version;},false);
const receipt={schema:'QA1119-durable-ledger-nonce-version-negative-test-v1',
 population:cases.length,passing:cases.filter(x=>x.pass).length,
 failing:cases.filter(x=>!x.pass).length,cases,noPhysicalSend:true,noApplicationCodeChanged:true};
fs.writeFileSync(out,JSON.stringify(receipt,null,2)+'\n');
console.log(JSON.stringify({population:receipt.population,passing:receipt.passing,failing:receipt.failing,failedCases:cases.filter(x=>!x.pass).map(x=>x.name)}));
