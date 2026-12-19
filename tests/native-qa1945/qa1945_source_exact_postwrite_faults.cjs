'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const [path,output]=process.argv.slice(2);
const text=fs.readFileSync(path,'utf8');
const digest=s=>crypto.createHash('sha256').update(s).digest('hex').toUpperCase();
assert.equal(digest(fs.readFileSync(path)),'F31E9A6DF665C571F354477CC93E8FF92C11444E1B58D45E9E15E7160B5FC758');
function section(begin,end){
 assert.equal(text.split(begin).length,begin.startsWith('function sameDurableSerializedOwners')?3:2,'expected source definition count '+begin);
 const a=text.indexOf(begin),b=text.indexOf(end,a+begin.length);
 assert.ok(b>a,'missing end for '+begin);
 return text.slice(a,b);
}
const fingerprint=section('function durableStateFingerprint(', '// Native Chrome storage reorders');
const comparison=section('function sameDurableSerializedOwners(left, right) {', '// Normalize developer-visible failures');
const postwrite=section('async function exactReadyPostwriteOwner(', 'async function recordBusyReadyObservation(');
const prelim=fingerprint+'\n'+comparison;
const state=()=>({status:'RUNNING',runEpoch:'qa1945',phase:'SUBMITTING',tabId:33,
 targetUrl:'https://chatgpt.com/c/verified',queue:['exact queued first','next'],
 sourceSequence:['exact queued first','next'],repeatSequence:['exact queued first','next'],
 currentMessage:'exact queued first',sendAttempt:1,submissionClickLatchedAt:44,
 unresolvedSubmissions:[],newSourceGuard:{epoch:'qa1945',kind:'IN_FLIGHT'}});
const clone=x=>structuredClone(x);
const mutate={stopLocal:x=>{x.automationUserStop=true;},
 missingStop:x=>{delete x.automationUserStop;},
 missingPriority:x=>{delete x.skipeonStopPriorityIntentV1;},
 priority:x=>{x.skipeonStopPriorityIntentV1={nonce:'late-stop'};},
 inactive:x=>{x.isRunning=false;},
 epoch:x=>{x.automationRunEpoch='later-run';},
 savedEpoch:x=>{x.automationState.runEpoch='later-run';},
 head:x=>{x.automationState.queue[0]='different physical prompt';},
 tail:x=>{x.automationState.queue[1]='new prompt tail';},
 receipt:x=>{x.automationState.newSourceGuard.kind='WRONG_OWNER';},
 sessionStop:x=>{x.skipeonStopRecoveryFenceV1={nonce:'manual-stop'};},
 missingSession:x=>{delete x.skipeonStopRecoveryFenceV1;}};
function makeContext(sourcePostwrite){
 const context=vm.createContext({AUTOMATION_STATE_KEY:'automationState',
  AUTOMATION_EPOCH_KEY:'automationRunEpoch',AUTOMATION_STOP_KEY:'automationUserStop'});
 vm.runInContext(prelim+'\n'+sourcePostwrite,context,{timeout:3000});
 return context;
}
const ctx=makeContext(postwrite);
async function scenario(name,options={},selectedContext=ctx){
 let localReads=0,sessionReads=0,owned=true;
 const next=state();
 if(options.next)Object.assign(next,options.next);
 const still=()=>owned;
 const local=()=>{
  const item={isRunning:true,automationUserStop:false,automationRunEpoch:next.runEpoch,
   automationState:clone(next),skipeonStopPriorityIntentV1:null};
  if(options.change==='throwLocal'&&localReads===1)throw Error('storage unavailable');
  if(options.change==='local')mutate[options.field](item);
  if(options.change==='localNth'&&localReads===options.when)mutate[options.field](item);
  if(options.change==='loseOwnerLocalNth'&&localReads===options.when)owned=false;
  return item;
 };
 const session=()=>{
  const item={skipeonStopRecoveryFenceV1:null};
  if(options.change==='throwSession'&&sessionReads===1)throw Error('session unavailable');
  if(options.change==='session')mutate[options.field](item);
  if(options.change==='sessionNth'&&sessionReads===options.when)mutate[options.field](item);
  if(options.change==='loseOwnerSessionNth'&&sessionReads===options.when)owned=false;
  return item;
 };
 if(options.initialOwner===false)owned=false;
 selectedContext.chrome={storage:{
  local:{get:async()=>{localReads++;return local();}},
  session:{get:async()=>{sessionReads++;return session();}}
 }};
 const outcome=await selectedContext.exactReadyPostwriteOwner(next,still);
 return {name,outcome,localReads,sessionReads};
}
const table=[
 ['normal-valid',{},true],
 ['ineligible-stop',{change:'local',field:'stopLocal'},false],
 ['stop-key-absent',{change:'local',field:'missingStop'},false],
 ['priority-missing',{change:'local',field:'missingPriority'},false],
 ['priority-superseded',{change:'local',field:'priority'},false],
 ['inactive',{change:'local',field:'inactive'},false],
 ['epoch-changed',{change:'local',field:'epoch'},false],
 ['saved-run-superseded',{change:'local',field:'savedEpoch'},false],
 ['queue-head-changed',{change:'local',field:'head'},false],
 ['future-tail-changed',{change:'local',field:'tail'},false],
 ['unknown-receipt-changed',{change:'local',field:'receipt'},false],
 ['session-manual-stop',{change:'session',field:'sessionStop'},false],
 ['session-key-missing',{change:'session',field:'missingSession'},false],
 ['first-local-read-failure',{change:'throwLocal'},false],
 ['first-session-read-failure',{change:'throwSession'},false],
 ['manual-stop-second-local',{change:'localNth',field:'stopLocal',when:2},false],
 ['manual-stop-final-local',{change:'localNth',field:'stopLocal',when:3},false],
 ['manual-stop-final-session',{change:'sessionNth',field:'sessionStop',when:3},false],
 ['owner-revoked-second-local',{change:'loseOwnerLocalNth',when:2},false],
 ['owner-revoked-third-session',{change:'loseOwnerSessionNth',when:3},false],
 ['owner-not-current-before-read',{initialOwner:false},false],
 ['not-running',{next:{status:'STOPPED'}},false],
 ['blank-epoch',{next:{runEpoch:''}},false],
 ['malformed-epoch',{next:{runEpoch:' qa1945 '}},false],
 ['not-owner-object',{next:{runEpoch:null}},false]
];
async function run(){
 let tested=0;
 const samples=[];
 for(const [name,options,expected] of table){
  const r=await scenario(name,options);
  assert.equal(r.outcome,expected,'INDEPENDENT_POSTWRITE_SAFETY '+name);
  if(expected)assert.equal(r.localReads,3);
  samples.push({...r,expected});
  tested++;
 }
 const selectedMutants=[
  ['remove-running-check','control.isRunning===true &&','true &&',{change:'local',field:'inactive'},false],
  ['remove-stop-check','control[AUTOMATION_STOP_KEY]===false &&','true &&',{change:'local',field:'stopLocal'},false],
  ['remove-priority-check','control.skipeonStopPriorityIntentV1===null &&','true &&',{change:'local',field:'priority'},false],
  ['remove-epoch-check','control[AUTOMATION_EPOCH_KEY]===next.runEpoch &&','true &&',{change:'local',field:'epoch'},false],
  ['remove-session-stop-check','record.skipeonStopRecoveryFenceV1===null &&','true &&',{change:'session',field:'sessionStop'},false],
  ['ignore-persisted-queue','durableStateFingerprint(control[AUTOMATION_STATE_KEY],true),','durableStateFingerprint(next,true),',{change:'local',field:'head'},false],
  ['skip-final-session-stop',"return validSession(await chrome.storage.session.get(\r\n                'skipeonStopRecoveryFenceV1'));","return true;",{change:'sessionNth',field:'sessionStop',when:3},false]
 ];
 let killed=0,selectedSkipped=0;
 const mutants=[];
 for(const [name,from,to,options,expected] of selectedMutants){
  assert.equal(postwrite.split(from).length,2,'NONUNIQUE_MUTANT_POINT '+name);
  const mutated=postwrite.replace(from,to);
  const mutationCtx=makeContext(mutated);
  const test=await scenario(name,options,mutationCtx);
  if(test.outcome!==expected)killed++;
  else selectedSkipped++;
  mutants.push({name,observed:test.outcome,expected,killed:test.outcome!==expected});
 }
 // Seeded randomized fail-closed injection: each case independently declares
 // a field and which check observes the fault (never a Send).
 let seed=0x1945017a;
 const rand=()=>{seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5;return seed>>>0;};
 const family=['stopLocal','priority','inactive','epoch','savedEpoch','head','tail','receipt'];
 const randomCases=2400;
 for(let i=0;i<randomCases;i++){
  const field=family[rand()%family.length],when=rand()%3+1;
  const value=await scenario('generated-'+i,{change:'localNth',field,when});
  assert.equal(value.outcome,false,'GENERATED_STOP_OR_OWNER_CORRUPTION_'+i);
 }
 const receipt={schema:'skipeon-QA1945-source-exact-postwrite-stop-epoch-queue-receipt-fault-v1',
  sourceSHA256:digest(fs.readFileSync(path)),slicesSHA256:[digest(fingerprint),digest(comparison),digest(postwrite)],
  utc:new Date().toISOString(),targetedChecks:tested,targetedPassed:tested,
  randomGeneratedCases:randomCases,randomSeed:'0x1945017a',
  selectedMutants:killed+selectedSkipped,selectedMutantsKilled:killed,
  selectedMutantsMissed:selectedSkipped,selectedMutationDetails:mutants,
  samples,physicalSends:0,userChromeUsed:false,installedSourceUnchanged:true,
  note:'Source-exact unmodified postwrite verifier tested in isolated VM, not a substitute for frozen G16 or signed-in integration.',
  release:'BLOCKED_NONRELEASE'};
 fs.writeFileSync(output,JSON.stringify(receipt,null,2)+'\n',{flag:'wx'});
 console.log(JSON.stringify({targetedPassed:tested,randomCases,selectedMutantsKilled:killed,selectedMutantsMissed:selectedSkipped,receipt:output}));
}
run().catch(e=>{console.error(e.stack);process.exitCode=1});