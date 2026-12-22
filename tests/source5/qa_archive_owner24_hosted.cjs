'use strict';
const fs=require('fs'),vm=require('vm'),crypto=require('crypto'),assert=require('node:assert/strict');
const [lane]=process.argv.slice(2);
const sourceFile=require('node:path').resolve('application','background.js');
assert(['PRIMARY','IDENTICAL'].includes(lane));
const sha=x=>crypto.createHash('sha256').update(x).digest('hex').toUpperCase();
const src=fs.readFileSync(sourceFile,'utf8');
function exactReplace(s,oldVal,newVal) {
 assert.equal(s.split(oldVal).length,2,'MUTANT_MARKER_MISMATCH');
 return s.replace(oldVal,newVal);
}
const weakJson=exactReplace(
 exactReplace(src,
  'archivedEvidenceSnapshot=archiveOwnerSnapshot(unresolvedRef),',
  'archivedEvidenceSnapshot=JSON.stringify(unresolvedRef),'),
 'archiveOwnerSnapshot(state.unresolvedSubmissions)===archivedEvidenceSnapshot&&',
 'JSON.stringify(state.unresolvedSubmissions)===archivedEvidenceSnapshot&&');
const old=exactReplace(weakJson,
 'unresolvedItems=ownArchiveShallowSnapshot(unresolvedRef),',
 'unresolvedItems=Array.isArray(unresolvedRef)?unresolvedRef.slice():unresolvedRef,');
const unsafeGetterOnly=exactReplace(src,
 'unresolvedItems=ownArchiveShallowSnapshot(unresolvedRef),',
 'unresolvedItems=Array.isArray(unresolvedRef)?unresolvedRef.slice():unresolvedRef,');
assert.equal(sha(src),'3B55BAFB1F757B2076123FDF295730DFCA66C2F8486EFDCFBD6C0E60B7C839A1');
assert.notEqual(sha(old),sha(src));
function setup(text){
 const a=text.indexOf('function sameCanonicalPromptArray(');
 const b=text.indexOf('async function commitPreparedSubmissionIntent(',a);
 assert(a>=0&&b>a);
 const c=vm.createContext({isRunning:true,controllerGeneration:1});
 vm.runInContext(text.slice(a,b),c);
 return c;
}
const safe=setup(src),weak=setup(old),unsafeGetter=setup(unsafeGetterOnly);
function state(){
 return {status:'RUNNING',phase:'READY',runEpoch:'owner-epoch',
  tabId:33,targetUrl:'https://chatgpt.com/c/source',queue:['never sent'],
  sendAttempt:0,currentMessage:null,repeatSequence:['never sent'],
  sourceSequence:['never sent'],unresolvedSubmissions:[{kind:'UNRESOLVED',
  message:'ORIGINAL',possibleSubmission:true,replayAllowed:false,
  recovery:{attempts:1,notes:['source','retained']}}]};
}
const cases=[];
function check(name,cb){cb();cases.push(name);}
check('ordinary source ledger initially admits identical in-memory owner',()=>{
 const s=state(),f=safe.recoveryOwnerFence(s);assert.equal(f(),true);
});
check('own ledger message mutation revokes exact owner',()=>{
 const s=state(),f=safe.recoveryOwnerFence(s);
 assert.equal(f(),true);
 s.unresolvedSubmissions[0].message='MUTATED';
 assert.equal(f(),false);
});
check('nested proof count mutation revokes exact owner',()=>{
 const s=state(),f=safe.recoveryOwnerFence(s);
 s.unresolvedSubmissions[0].recovery.attempts=2;
 assert.equal(f(),false);
});
check('nested proof array tail edit revokes exact owner',()=>{
 const s=state(),f=safe.recoveryOwnerFence(s);
 s.unresolvedSubmissions[0].recovery.notes[1]='other';
 assert.equal(f(),false);
});
check('new unresolved entry cannot inherit owner authority',()=>{
 const s=state(),f=safe.recoveryOwnerFence(s);
 s.unresolvedSubmissions.push({kind:'UNRESOLVED',message:'new'});
 assert.equal(f(),false);
});
check('removed unresolved entry cannot retain owner authority',()=>{
 const s=state(),f=safe.recoveryOwnerFence(s);
 s.unresolvedSubmissions.pop();assert.equal(f(),false);
});
check('replaced unresolved entry revokes reference ownership',()=>{
 const s=state(),f=safe.recoveryOwnerFence(s);
 s.unresolvedSubmissions[0]={...s.unresolvedSubmissions[0]};
 assert.equal(f(),false);
});
check('mutated original queue tail revokes owner',()=>{
 const s=state();s.queue.push('other');
 const f=safe.recoveryOwnerFence(s);
 s.queue[1]='changed';assert.equal(f(),false);
});
check('manual stop status revokes owner',()=>{
 const s=state(),f=safe.recoveryOwnerFence(s);s.status='STOPPED';assert.equal(f(),false);
});
check('different controller generation revokes owner',()=>{
 const s=state(),f=safe.recoveryOwnerFence(s);
 safe.controllerGeneration=2;assert.equal(f(),false);safe.controllerGeneration=1;
});
check('custom toJSON hiding changed message cannot confer initial ownership',()=>{
 const s=state();
 s.unresolvedSubmissions[0].toJSON=()=>({kind:'UNRESOLVED',message:'MASK'});
 const protectedFence=safe.recoveryOwnerFence(s);
 assert.equal(protectedFence(),false);
 const previousFence=weak.recoveryOwnerFence(s);
 assert.equal(previousFence(),true);
 s.unresolvedSubmissions[0].message='MUTATED';
 assert.equal(previousFence(),true);
 assert.equal(protectedFence(),false);
});
check('custom toJSON on ledger array fails closed',()=>{
 const s=state();
 s.unresolvedSubmissions.toJSON=()=>[];
 assert.equal(safe.recoveryOwnerFence(s)(),false);
 assert.equal(weak.recoveryOwnerFence(s)(),true);
});
check('own nested getter rejected without invocation',()=>{
 const s=state();let called=0;
 Object.defineProperty(s.unresolvedSubmissions[0].recovery,'attempts',{
 configurable:true,enumerable:true,get(){called++;return 1}
 });
 assert.equal(safe.recoveryOwnerFence(s)(),false);
 assert.equal(called,0);
});
check('own nonenumerable custom serializer rejected',()=>{
 const s=state();
 Object.defineProperty(s.unresolvedSubmissions[0],'toJSON',{value:()=>({kind:'UNRESOLVED'}),
 configurable:true,enumerable:false});
 assert.equal(safe.recoveryOwnerFence(s)(),false);
});
check('custom iterator on archived history rejected',()=>{
 const s=state();
 s.unresolvedSubmissions[Symbol.iterator]=function*(){yield {message:'FORGED'}};
 assert.equal(safe.recoveryOwnerFence(s)(),false);
});
check('extra shadow array field prevents owner spoof',()=>{
 const s=state();
 s.unresolvedSubmissions.proof='not-an-occurrence';
 assert.equal(safe.recoveryOwnerFence(s)(),false);
});
check('sparse archived ledger prevents owner admission',()=>{
 const s=state();s.unresolvedSubmissions.length=2;
 assert.equal(safe.recoveryOwnerFence(s)(),false);
});
check('nested sparse archive notes prevents owner admission',()=>{
 const s=state();s.unresolvedSubmissions[0].recovery.notes.length=3;
 assert.equal(safe.recoveryOwnerFence(s)(),false);
});
check('nested cyclic archive object prevents owner admission',()=>{
 const s=state();s.unresolvedSubmissions[0].recovery.self=s.unresolvedSubmissions[0];
 assert.equal(safe.recoveryOwnerFence(s)(),false);
});
check('nested unsupported function cannot be serialized into owner',()=>{
 const s=state();s.unresolvedSubmissions[0].recovery.callable=()=>{};
 assert.equal(safe.recoveryOwnerFence(s)(),false);
});
check('ledger with a legitimate second record is admitted unchanged',()=>{
 const s=state();s.unresolvedSubmissions.push({kind:'UNRESOLVED',message:'OTHER',replayAllowed:false});
 assert.equal(safe.recoveryOwnerFence(s)(),true);
});
check('nonenumerable own primitive metadata follows JSON ownership semantics',()=>{
 const s=state();Object.defineProperty(s.unresolvedSubmissions[0],'meta',{value:'ignored',enumerable:false});
 const f=safe.recoveryOwnerFence(s);
 assert.equal(f(),true);
 s.unresolvedSubmissions[0].message='changed';assert.equal(f(),false);
});
check('same nested object reused twice safely mirrors JSON value',()=>{
 const s=state();
 const proof={case:'same'};
 s.unresolvedSubmissions[0].one=proof;s.unresolvedSubmissions[0].two=proof;
 const f=safe.recoveryOwnerFence(s);assert.equal(f(),true);
 proof.case='different';assert.equal(f(),false);
});
check('array accessor cannot silently supply fake message',()=>{
 const s=state();let called=0;
 Object.defineProperty(s.unresolvedSubmissions,0,{
 configurable:true,enumerable:true,get(){called++;return {kind:'UNRESOLVED'}}
 });
 assert.equal(safe.recoveryOwnerFence(s)(),false);
 assert.equal(called,0);
});
const bad=state();
bad.unresolvedSubmissions[0].toJSON=()=>({kind:'UNRESOLVED',message:'MASK'});
const before=weak.recoveryOwnerFence(bad);
const after=safe.recoveryOwnerFence(bad);
assert.equal(before(),true);assert.equal(after(),false);
bad.unresolvedSubmissions[0].message='MUTATED';
assert.equal(before(),true);assert.equal(after(),false);
const getterCase=state();let invoked=0;
Object.defineProperty(getterCase.unresolvedSubmissions,0,{
 configurable:true,enumerable:true,get(){invoked++;return {kind:'UNRESOLVED'}}
});
assert.equal(safe.recoveryOwnerFence(getterCase)(),false);
assert.equal(invoked,0,'safe source must never invoke an archive getter');
assert.equal(unsafeGetter.recoveryOwnerFence(getterCase)(),false);
assert.ok(invoked>0,'getter-invoking unsafe mutant must be detected');
assert.equal(cases.length,24);
console.log(JSON.stringify({lane,passed:cases.length,cases,unsafeMutationsDetected:2,
candidateSHA256:sha(src),unsafeMutantSHA256:sha(old),unsafeGetterSHA256:sha(unsafeGetterOnly),
physicalSends:0,installedWrites:0,releaseAuthority:false}));
