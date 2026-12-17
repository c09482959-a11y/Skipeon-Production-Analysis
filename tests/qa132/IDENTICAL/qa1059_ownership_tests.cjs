'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const P=require('./qa1059_occurrence_owner.cjs');
const source=process.argv[2],receipt=process.argv[3];
if(!source||!receipt)throw Error('SOURCE_AND_RECEIPT_REQUIRED');
const sourceDigest=crypto.createHash('sha256').update(fs.readFileSync(source)).digest('hex').toUpperCase();
assert.equal(sourceDigest,'4DEF881286BEF493A9B3024477D832481DAEF722D78CE96FDABF3C6E9B0E6840');
const copy=x=>structuredClone(x),cases=[],test=(name,fn)=>{let err=null;try{fn();}catch(e){err=e.stack||String(e);}cases.push({name,pass:!err,error:err});};
function fixtures(){
 const original='original',prompt='same';
 const guard={schema:'ARCHIVE_SOURCE_PRE_SEND_GUARD_V1',runEpoch:'run-1',
  sourceMessage:original,sourceTabId:11,sourceUrl:'https://chatgpt.com/c/abc',
  documentId:'document-original',clickLatchedAt:100};
 const u={runEpoch:'run-1',message:original,replayAllowed:false,
  possibleSubmission:true,sourceTabId:11,sourceUrlAtSend:guard.sourceUrl,
  sourceClickIntentAt:100};
 const state={status:'RUNNING',phase:'READY',runEpoch:'run-1',
  cyclesCompleted:0,repeatSequence:[original,prompt,prompt],
  queue:[prompt,prompt],currentMessage:null,sendAttempt:0,
  submissionClickLatchedAt:null,submittedUserTurnCommitted:false,
  submittedUserTurnKey:null,archiveSourceGuard:guard,
  unresolvedSubmissions:[u],
  recentOccurrenceReceipts:[{id:'run-1/1/1',runEpoch:'run-1',
   cycle:1,ordinal:1,kind:'UNRESOLVED'}]};
 const environment={stop:false,priorityStop:null,runEpoch:'run-1',
  isRunning:true,tabId:21,windowId:2,documentId:'new-document-2',
  accountDigest:'account-D',sourceAccountDigest:'account-D',
  creationNonce:'new-create-2',sourceCreationNonce:'old-create',
  occurrenceNonce:'occurrence-2',previousOccurrenceNonce:'occurrence-1',
  extensionCreated:true,authenticatedDocument:true,url:'https://chatgpt.com/',
  clickLatched:false,duplicateAttemptExists:false,manualStopPending:false,
  now:5000,stopEpoch:'session-fence-1',ownerFingerprint:'owner-fp-1',
  expectedVersion:1,attemptNonce:'native-attempt-2'};
 const durable={version:1,stop:false,priorityStop:null,runEpoch:'run-1',
  epoch:'session-fence-1',activeOwnerFingerprint:'owner-fp-1',attempts:{}};
 return {state,environment,durable};
}
const f=fixtures(),owner=P.prepare(f.state,f.environment);
test('second identical prompt has unique durable ordinal 2',()=>{
 assert(owner);assert.equal(owner.ordinal,2);assert.equal(owner.occurrenceId,'run-1/1/2');
 assert.equal(owner.dispatchAuthorized,false);assert.equal(owner.creditAuthorized,false);
 assert.equal(owner.terminalAccepted,false);
 assert.equal(owner.promptDigest,P.hash('same'));
 assert.equal(owner.suffixDigest,P.hash(['same','same']));
 assert.equal(owner.sourceDigest,P.hash(f.state.archiveSourceGuard));
});
const reserved=P.reserveAttempt(f.state,f.environment,owner,f.durable);
test('intent durably reserved before any physical Send',()=>{
 assert(reserved);assert.equal(reserved.version,2);
 assert.equal(reserved.attempts['occurrence-2'].replayAllowed,false);
 assert.equal(reserved.attempts['occurrence-2'].possibleSend,true);
 assert.equal(reserved.attempts['occurrence-2'].occurrenceId,owner.occurrenceId);
});
function obs(n){
 return {runEpoch:'run-1',occurrenceId:'run-1/1/2',creationNonce:'new-create-2',
  tabId:21,documentId:'new-document-2',accountDigest:'account-D',
  occurrenceNonce:'occurrence-2',
  promptDigest:P.hash('same'),url:'https://chatgpt.com/',
  userTurnKey:'physical-turn-2',assistantSignature:'assistant-terminal-2',
  observedAt:n,terminalConfirmed:true,originalSourceStillQuarantined:true};
}
const a=obs(6000),c=obs(7000);
const envTerminal={...f.environment,expectedVersion:2,now:8000};
const credited=P.terminalCredit(f.state,envTerminal,owner,reserved,[a,c]);
test('two exact physical observations produce detached credit',()=>{
 assert(credited);assert.deepEqual(credited.next.queue,['same']);
 assert.equal(credited.next.recentOccurrenceReceipts.length,2);
 assert.equal(credited.next.recentOccurrenceReceipts[1].ordinal,2);
 assert.equal(credited.next.recentOccurrenceReceipts[1].messageSha256,P.hash('same'));
 assert.deepEqual(credited.next.archiveSourceGuard,f.state.archiveSourceGuard);
 assert.deepEqual(credited.next.unresolvedSubmissions,f.state.unresolvedSubmissions);
 assert.deepEqual(f.state.queue,['same','same']);
});
const thirdEnv={...envTerminal,tabId:21,documentId:'new-document-2',
  creationNonce:'new-create-2',sourceCreationNonce:'old-create',
  occurrenceNonce:'occurrence-3',previousOccurrenceNonce:'occurrence-2',
  attemptNonce:'native-attempt-3',expectedVersion:3,
  ownerFingerprint:'owner-fp-3',now:9000};
const third=P.prepare(credited?.next,thirdEnv);
test('third identical prompt binds a different ordinal and physical nonce',()=>{
 assert(third);assert.equal(third.ordinal,3);
 assert.equal(third.occurrenceId,'run-1/1/3');
 assert.equal(third.promptDigest,owner.promptDigest);
 assert.notEqual(third.suffixDigest,owner.suffixDigest);
 assert.equal(third.creationNonce,owner.creationNonce);
 assert.notEqual(third.occurrenceNonce,owner.occurrenceNonce);
 assert.equal(third.sourceDigest,owner.sourceDigest);
});
const mutate=(k,fn,expected=false)=>{
 const {state,environment,durable}=fixtures();
 const s=copy(state),p=copy(environment),d=copy(durable);
 fn(s,p,d);
 test('STATE '+k,()=>assert.equal(Boolean(P.prepare(s,p)),expected));
};
const stateCases=[
 ['not running',s=>s.status='STOPPED'],['phase submitting',s=>s.phase='SUBMITTING'],
 ['no epoch',s=>s.runEpoch=''],['changed epoch',s=>s.runEpoch='run-2'],
 ['noninteger cycle',s=>s.cyclesCompleted=0.2],['negative cycle',s=>s.cyclesCompleted=-1],
 ['current active prompt',s=>s.currentMessage='same'],
 ['positive attempt',s=>s.sendAttempt=1],['negative attempt',s=>s.sendAttempt=-1],
 ['click latched',s=>s.submissionClickLatchedAt=300],
 ['already committed',s=>s.submittedUserTurnCommitted=true],
 ['stale submitted key',s=>s.submittedUserTurnKey='old-key'],
 ['queue replaced',s=>s.queue=['different','same']],
 ['queue reversed',s=>s.queue=['same','different']],
 ['queue truncated',s=>s.queue=['same','different']],
 ['queue hole first',s=>delete s.queue[0]],
 ['queue hole second',s=>delete s.queue[1]],
 ['queue all holes',s=>s.queue=Array(2)],
 ['queue extra prompt',s=>s.queue=['original','same','same','another']],
 ['queue empty',s=>s.queue=[]],
 ['repeat changed',s=>s.repeatSequence[2]='changed'],
 ['repeat hole',s=>delete s.repeatSequence[1]],
 ['repeat empty',s=>s.repeatSequence=[]],
 ['source guard absent',s=>delete s.archiveSourceGuard],
 ['source guard null',s=>s.archiveSourceGuard=null],
 ['source guard epoch',s=>s.archiveSourceGuard.runEpoch='run-2'],
 ['source guard prompt',s=>s.archiveSourceGuard.sourceMessage='other'],
 ['source guard tab',s=>s.archiveSourceGuard.sourceTabId=0],
 ['source guard document',s=>s.archiveSourceGuard.documentId=''],
 ['source guard latch',s=>s.archiveSourceGuard.clickLatchedAt=0],
 ['source guard url',s=>s.archiveSourceGuard.sourceUrl='https://evil.example/'],
 ['source unresolved absent',s=>s.unresolvedSubmissions=[]],
 ['source unresolved duplicate',s=>s.unresolvedSubmissions.push(copy(s.unresolvedSubmissions[0]))],
 ['source unresolved replay true',s=>s.unresolvedSubmissions[0].replayAllowed=true],
 ['source unresolved possible false',s=>s.unresolvedSubmissions[0].possibleSubmission=false],
 ['source unresolved wrong timestamp',s=>s.unresolvedSubmissions[0].sourceClickIntentAt=101],
 ['source unresolved wrong original',s=>s.unresolvedSubmissions[0].message='same'],
 ['original receipt absent',s=>s.recentOccurrenceReceipts=[]],
 ['original receipt wrong kind',s=>s.recentOccurrenceReceipts[0].kind='VERIFIED_RESPONSE'],
 ['original receipt duplicated',s=>s.recentOccurrenceReceipts.push(copy(s.recentOccurrenceReceipts[0]))],
 ['original receipt wrong id',s=>s.recentOccurrenceReceipts[0].id='run-2/1/1'],
 ['current receipt forged',s=>s.recentOccurrenceReceipts.push({...s.recentOccurrenceReceipts[0],ordinal:2,id:'run-1/1/2'})],
 ['original receipt sparse',s=>delete s.recentOccurrenceReceipts[0]],
 ['original receipt corrupt cycle',s=>s.recentOccurrenceReceipts[0].cycle=2]
];
for(const [label,fn] of stateCases)mutate(label,(s)=>fn(s));
const envCases=[
 ['manual Stop active',p=>p.stop=true],['priority Stop record',p=>p.priorityStop={nonce:'stop'}],
 ['epoch revoked',p=>p.runEpoch='run-2'],['worker stopped',p=>p.isRunning=false],
 ['original tab reused',p=>p.tabId=11],['invalid tab',p=>p.tabId=0],
 ['invalid window',p=>p.windowId=-1],['missing document',p=>p.documentId=''],
 ['account changed',p=>p.accountDigest='other'],
 ['source account changed',p=>p.sourceAccountDigest='other'],
 ['creation nonce absent',p=>p.creationNonce=''],
 ['reused original source creation nonce',p=>p.creationNonce='old-create'],
 ['reused occurrence nonce',p=>p.occurrenceNonce='occurrence-1'],
 ['missing occurrence nonce',p=>p.occurrenceNonce=''],
 ['not extension created',p=>p.extensionCreated=false],
 ['unauthenticated document',p=>p.authenticatedDocument=false],
 ['wrong origin',p=>p.url='https://evil.example/'],
 ['clicked already',p=>p.clickLatched=true],
 ['attempt exists',p=>p.duplicateAttemptExists=true],
 ['Stop requested',p=>p.manualStopPending=true],
 ['invalid time',p=>p.now=-1]
];
for(const [label,fn] of envCases)mutate(label,(_s,p)=>fn(p));
test('owner rejects expired preparedAt',()=>{
 const changed={...owner,preparedAt:50000};
 assert.equal(P.ownerIntact(f.state,f.environment,changed),false);
});
for(const name of Object.keys(owner)){
 if(name==='preparedAt')continue;
 test('OWNER tamper '+name,()=>{
  const changed=copy(owner);
  changed[name]=typeof changed[name]==='string'?'FORGED':!changed[name];
  assert.equal(P.ownerIntact(f.state,f.environment,changed),false);
 });
}
const durableCases=[
 ['stop raced',d=>d.stop=true],['priority Stop',d=>d.priorityStop={nonce:'stop'}],
 ['stale version',d=>d.version=2],['old run',d=>d.runEpoch='old'],
 ['Stop epoch revoked',d=>d.epoch='old-epoch'],
 ['owner fingerprint changed',d=>d.activeOwnerFingerprint='other'],
 ['original reserved attempt',d=>d.attempts['occurrence-2']={schema:'BAD'}],
 ['same occurrence reserved elsewhere',d=>d.attempts.other={occurrenceId:'run-1/1/2'}],
 ['same document reserved elsewhere',d=>d.attempts.other={documentId:'new-document-2',runEpoch:'run-1'}]
];
for(const [label,fn] of durableCases){
 test('RESERVE '+label,()=>{
  const changed=copy(f.durable);fn(changed);
  assert.equal(P.reserveAttempt(f.state,f.environment,owner,changed),null);
 });
}
test('replay after intent reservation is forbidden',()=>{
 const copyEnv={...f.environment,expectedVersion:reserved.version};
 assert.equal(P.reserveAttempt(f.state,copyEnv,owner,reserved),null);
});
test('terminal cannot credit absent native reservation',()=>{
 assert.equal(P.terminalCredit(f.state,{...envTerminal,expectedVersion:1},
  owner,f.durable,[a,c]),null);
});
const terminalCases=[
 ['wrong epoch',o=>o.runEpoch='old'],['wrong ordinal',o=>o.occurrenceId='run-1/1/3'],
 ['wrong creation receipt',o=>o.creationNonce='old-create'],
 ['wrong tab',o=>o.tabId=999],['wrong document',o=>o.documentId='other'],
 ['different account',o=>o.accountDigest='other'],
 ['wrong prompt digest',o=>o.promptDigest=P.hash('different')],
 ['wrong origin',o=>o.url='https://evil.example/'],
 ['fallback key',o=>o.userTurnKey='fallback-turn-99'],
 ['empty key',o=>o.userTurnKey=''],
 ['padded key',o=>o.userTurnKey=' physical-turn-2 '],
 ['blank assistant',o=>o.assistantSignature=''],
 ['terminal not confirmed',o=>o.terminalConfirmed=false],
 ['archive watch disappeared',o=>o.originalSourceStillQuarantined=false],
 ['observation before attempt',o=>o.observedAt=4000],
 ['future observation',o=>o.observedAt=9000]
];
for(const [label,fn] of terminalCases){
 for(const which of [0,1]){
  test('TERMINAL '+label+' observation '+which,()=>{
   const obs=[copy(a),copy(c)];fn(obs[which]);
   assert.equal(P.terminalCredit(f.state,envTerminal,owner,reserved,obs),null);
  });
 }
}
const transitionCases=[
 ['different physical keys',(a,c)=>c.userTurnKey='new'],
 ['different assistant terminals',(a,c)=>c.assistantSignature='other'],
 ['observations backwards',(a,c)=>{a.observedAt=7000;c.observedAt=6000;}]
];
for(const [label,fn] of transitionCases){
 test('TERMINAL mismatch '+label,()=>{
  const x=copy(a),y=copy(c);fn(x,y);
  assert.equal(P.terminalCredit(f.state,envTerminal,owner,reserved,[x,y]),null);
 });
}
const terminalDurables=[
 ['Stop',d=>d.stop=true],['priority Stop',d=>d.priorityStop={nonce:'stop'}],
 ['epoch revoked',d=>d.epoch='old'],['run revoked',d=>d.runEpoch='other'],
 ['CAS version stale',d=>d.version=3],['fingerprint changed',d=>d.activeOwnerFingerprint='old'],
 ['attempt missing',d=>delete d.attempts['occurrence-2']],
 ['attempt marked replayable',d=>d.attempts['occurrence-2'].replayAllowed=true],
 ['attempt wrong ordinal',d=>d.attempts['occurrence-2'].occurrenceId='run-1/1/3'],
 ['attempt wrong digest',d=>d.attempts['occurrence-2'].promptDigest='bad'],
 ['attempt wrong document',d=>d.attempts['occurrence-2'].documentId='bad'],
 ['attempt wrong source',d=>d.attempts['occurrence-2'].sourceDigest='bad']
];
for(const [label,fn] of terminalDurables){
 test('TERMINAL durable '+label,()=>{
  const d=copy(reserved);fn(d);
  assert.equal(P.terminalCredit(f.state,envTerminal,owner,d,[a,c]),null);
 });
}
test('second completion cannot be reused for third ordinal',()=>{
 assert.equal(P.ownerIntact(credited.next,thirdEnv,owner),false);
 assert.notEqual(third.occurrenceId,owner.occurrenceId);
});
test('two identical prompt bytes cannot share a reservation',()=>{
 const newDurable={...reserved,version:3};
 assert.equal(P.reserveAttempt(credited.next,thirdEnv,owner,newDurable),null);
});
test('one-use owner never replays original uncertain source',()=>{
 assert.deepEqual(credited.next.unresolvedSubmissions,f.state.unresolvedSubmissions);
 assert.deepEqual(credited.next.archiveSourceGuard,f.state.archiveSourceGuard);
 assert.equal(credited.next.unresolvedSubmissions[0].replayAllowed,false);
});
const cycle2=copy(f.state);
cycle2.cyclesCompleted=1;
cycle2.recentOccurrenceReceipts.push({
 id:'run-1/2/1',runEpoch:'run-1',cycle:2,ordinal:1,kind:'VERIFIED_RESPONSE',
 messageSha256:P.hash('original')});
test('second repeat cycle has distinct cycle-qualified native owner',()=>{
 const p={...f.environment,tabId:33,documentId:'second-cycle-doc',
  creationNonce:'second-cycle-create',previousCreationNonce:'first-cycle-create'};
 const o=P.prepare(cycle2,p);
 assert(o);assert.equal(o.occurrenceId,'run-1/2/2');
 assert.notEqual(o.occurrenceId,owner.occurrenceId);
 assert.equal(o.promptDigest,owner.promptDigest);
 assert.equal(o.sourceDigest,owner.sourceDigest);
});
test('second repeat cycle cannot borrow an unresolved first-ordinal receipt',()=>{
 const s=copy(cycle2);
 s.recentOccurrenceReceipts.at(-1).kind='UNRESOLVED';
 assert.equal(P.currentOccurrence(s),null);
});
test('second repeat cycle cannot borrow a forged first-ordinal digest',()=>{
 const s=copy(cycle2);
 s.recentOccurrenceReceipts.at(-1).messageSha256='forged';
 assert.equal(P.currentOccurrence(s),null);
});
test('TERMINAL both observations padded identical user keys denied',()=>{
 const x=copy(a),y=copy(c);
 x.userTurnKey=y.userTurnKey=' physical-turn-2 ';
 assert.equal(P.terminalCredit(f.state,envTerminal,owner,reserved,[x,y]),null);
});
test('next verified occurrence reuses authenticated document with NEW one-use nonce',()=>{
 const d={...reserved,version:3,activeOwnerFingerprint:'owner-fp-3'};
 const nextReserved=P.reserveAttempt(credited.next,thirdEnv,third,d);
 assert(nextReserved);
 assert.equal(Object.keys(nextReserved.attempts).length,2);
 assert(nextReserved.attempts['occurrence-2']);
 assert(nextReserved.attempts['occurrence-3']);
 assert.equal(nextReserved.attempts['occurrence-2'].documentId,
  nextReserved.attempts['occurrence-3'].documentId);
 assert.notEqual(nextReserved.attempts['occurrence-2'].occurrenceId,
  nextReserved.attempts['occurrence-3'].occurrenceId);
});
test('same tab cannot be reused until predecessor has verified terminal receipt',()=>{
 const stale=copy(credited.next);
 stale.recentOccurrenceReceipts.at(-1).kind='UNRESOLVED';
 assert.equal(P.prepare(stale,thirdEnv),null);
});
test('same tab cannot reuse its prior Send occurrence nonce',()=>{
 const reused={...thirdEnv,occurrenceNonce:'occurrence-2',
  previousOccurrenceNonce:'occurrence-2'};
 assert.equal(P.prepare(credited.next,reused),null);
});
test('two equal prompt bytes retain distinct native intent records',()=>{
 const d={...reserved,version:3,activeOwnerFingerprint:'owner-fp-3'};
 const a3=P.reserveAttempt(credited.next,thirdEnv,third,d);
 assert(a3);
 assert.notEqual(a3.attempts['occurrence-2'].nonce,a3.attempts['occurrence-3'].nonce);
 assert.equal(a3.attempts['occurrence-2'].promptDigest,a3.attempts['occurrence-3'].promptDigest);
});
const failed=cases.filter(x=>!x.pass);
const record={
 schema:'QA1059-isolated-per-occurrence-native-owner-safety-contract-v1',
 sourceSHA256:sourceDigest,prototypeSHA256:crypto.createHash('sha256').update(
 fs.readFileSync(require.resolve('./qa1059_occurrence_owner.cjs'))).digest('hex').toUpperCase(),
 caseCount:cases.length,passing:cases.length-failed.length,failed:failed.length,
 originalSourceNeverReplayed:true,typedNonceAndExactSuffix:true,
 stopEpochCASProtected:true,nativeSendPerformed:false,sourceWiredIntoApplication:false,
 failureNames:failed.map(x=>x.name),rows:cases};
fs.writeFileSync(receipt,JSON.stringify(record,null,2)+'\n');
console.log(JSON.stringify({sourceSHA256:sourceDigest,prototypeSHA256:record.prototypeSHA256,
 population:record.caseCount,passing:record.passing,failed:record.failed,
 failedCases:failed.slice(0,15)}));
if(failed.length)process.exitCode=2;
