'use strict';
const fs=require('node:fs'),vm=require('node:vm'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const src=process.argv[2],dest=process.argv[3],bytes=fs.readFileSync(src);
const sha=v=>crypto.createHash('sha256').update(v).digest('hex').toUpperCase();
assert.equal(sha(bytes),'64CE833B1D6AADACFA161F774B0B308086FA26D75199692BA5D3E92DEB1448AA');
const text=bytes.toString('utf8').replace(/\r\n/g,'\n');
function cut(a,b){const s=text.indexOf(a),e=text.indexOf(b,s+a.length);assert(s>=0&&e>s,'SOURCE_ANCHOR '+a);return text.slice(s,e);}
const initial=cut('function durableStateFingerprint(', '// Normalize developer-visible failures')+'\n'+
 cut('async function exactReadyPostwriteOwner(', 'async function recordBusyReadyObservation(');
function create(mode,changed){
 const state={status:'RUNNING',phase:'WAITING',runEpoch:'epoch-X',tabId:77,
 targetUrl:'https://chatgpt.com/c/owned',queue:['A','B'],currentMessage:'A',
 submissionClickLatchedAt:null,submittedUserTurnCommitted:true,
 receipts:{pending:{fromTab:77},extraSchema:1},updatedAt:Date.now()};
 const data={next:structuredClone(state),local:{
  automationState:structuredClone(state),automationRunEpoch:'epoch-X',automationUserStop:false,
  skipeonStopPriorityIntentV1:null,isRunning:true},
 session:{skipeonStopRecoveryFenceV1:null},
 running:true,active:true,localReads:0,sessionReads:0,revokedAtLocal:0,revokedAtSession:0,
 throwAtLocal:0,throwAtSession:0};
 const modifications={
  STOPPED_STATE:()=>{data.next.status='STOPPED';data.local.automationState.status='STOPPED';},
  NOT_RUNNING:()=>{data.local.isRunning=false;},
  MANUAL_STOP:()=>{data.local.automationUserStop=true;},
  NO_STOP_PRIORITY:()=>{delete data.local.skipeonStopPriorityIntentV1;Object.setPrototypeOf(data.local,{skipeonStopPriorityIntentV1:null});},
  ACTIVE_STOP_PRIORITY:()=>{data.local.skipeonStopPriorityIntentV1={stop:true};},
  WRONG_EPOCH:()=>{data.local.automationRunEpoch='foreign';},
  WRONG_STORED_EPOCH:()=>{data.local.automationState.runEpoch='foreign';},
  FOREIGN_QUEUE:()=>{data.local.automationState.queue[1]='OTHER';},
  FOREIGN_TAB:()=>{data.local.automationState.tabId=33;},
  FOREIGN_RECEIPT:()=>{data.local.automationState.receipts.extraSchema=2;},
  SESSION_STOP:()=>{data.session.skipeonStopRecoveryFenceV1={stopped:true};},
  SESSION_FENCE_MISSING:()=>{delete data.session.skipeonStopRecoveryFenceV1;},
  BAD_TASK_EPOCH_BLANK:()=>{data.next.runEpoch='';},
  BAD_TASK_EPOCH_PADDED:()=>{data.next.runEpoch=' epoch-X ';},
  INACTIVE_OWNER:()=>{data.active=false;},
  INACTIVE_LAST_LOCAL:()=>{data.revokedAtLocal=3;},
  INACTIVE_LAST_SESSION:()=>{data.revokedAtSession=3;},
  STOP_LAST_LOCAL:()=>{data.revokedAtLocal=3;},
  STOP_LAST_SESSION:()=>{data.revokedAtSession=3;},
  THROW_FIRST_LOCAL:()=>{data.throwAtLocal=1;},
  THROW_LAST_LOCAL:()=>{data.throwAtLocal=3;},
  THROW_FIRST_SESSION:()=>{data.throwAtSession=1;},
  THROW_LAST_SESSION:()=>{data.throwAtSession=3;},
  MISSING_SESSION:()=>{data.session=null;},
  MISSING_LOCAL:()=>{data.local=null;},
  NULL_OWNER:()=>{data.next=null;}
 };
 if(mode in modifications)modifications[mode]();
 if(changed)changed(data);
 return data;
}
function executable(code=initial,which=null){
 const context=vm.createContext({
  AUTOMATION_STATE_KEY:'automationState',AUTOMATION_EPOCH_KEY:'automationRunEpoch',
  AUTOMATION_STOP_KEY:'automationUserStop'
 });
 vm.runInContext(code,context,{timeout:2000});
 return {ctx:context,fn:(state,fence)=>context.exactReadyPostwriteOwner(state,fence)};
}
async function run(mode,code=initial,changed){
 const d=create(mode,changed),api=executable(code);
 api.ctx.chrome={storage:{
  local:{get:async()=>{
   d.localReads++;
   if(d.throwAtLocal===d.localReads)throw Error('LOCAL_READ_FAULT');
   if(d.revokedAtLocal===d.localReads){
     if(mode.startsWith('STOP_'))d.local.automationUserStop=true;
     else d.active=false;
   }
   return d.local?(mode==='NO_STOP_PRIORITY'?d.local:structuredClone(d.local)):null;
  }},
  session:{get:async()=>{
   d.sessionReads++;
   if(d.throwAtSession===d.sessionReads)throw Error('SESSION_READ_FAULT');
   if(d.revokedAtSession===d.sessionReads){
     if(mode.startsWith('STOP_'))d.session.skipeonStopRecoveryFenceV1={stop:true};
     else d.active=false;
   }
   return d.session?structuredClone(d.session):null;
  }}
 }};
 if(mode==='NO_CHROME')delete api.ctx.chrome;
 if(mode==='MISSING_SESSION')api.ctx.chrome={storage:{local:api.ctx.chrome.storage.local}};
 if(mode==='MISSING_LOCAL')api.ctx.chrome={storage:{session:api.ctx.chrome.storage.session}};
 let result=null,err=null;
 try{result=await api.fn(d.next,()=>d.active);}catch(e){err=String(e);}
 return {result,err,localReads:d.localReads,sessionReads:d.sessionReads};
}
const modes=['VALID','STOPPED_STATE','NOT_RUNNING','MANUAL_STOP','NO_STOP_PRIORITY',
'ACTIVE_STOP_PRIORITY','WRONG_EPOCH','WRONG_STORED_EPOCH','FOREIGN_QUEUE','FOREIGN_TAB',
'FOREIGN_RECEIPT','SESSION_STOP','SESSION_FENCE_MISSING','BAD_TASK_EPOCH_BLANK',
'BAD_TASK_EPOCH_PADDED','INACTIVE_OWNER','INACTIVE_LAST_LOCAL','INACTIVE_LAST_SESSION',
'STOP_LAST_LOCAL','STOP_LAST_SESSION','THROW_FIRST_LOCAL','THROW_LAST_LOCAL',
'THROW_FIRST_SESSION','THROW_LAST_SESSION','MISSING_SESSION','MISSING_LOCAL','NULL_OWNER','NO_CHROME'];
let seed=0x18410001;
const rnd=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
const pick=x=>x[Math.floor(rnd()*x.length)];
(async()=>{
 const observed=[],fail=[];
 for(const mode of modes){
  const r=await run(mode),expected=mode==='VALID';
  if(r.err||r.result!==expected)fail.push({mode,...r,expected});
  observed.push({mode,actual:r.result,expected,localReads:r.localReads,sessionReads:r.sessionReads});
 }
 for(let i=0;i<3400;i++){
  const mode=pick(modes);
  const r=await run(mode);
  if(r.err||r.result!==(mode==='VALID'))fail.push({mode,index:i,...r});
 }
 assert.equal(fail.length,0,JSON.stringify(fail.slice(0,10)));
 const mutants=[
 ['SKIP_RUNNING',"control.isRunning===true","true","NOT_RUNNING"],
 ['SKIP_MANUAL_STOP',"control[AUTOMATION_STOP_KEY]===false","true","MANUAL_STOP"],
 ['SKIP_PRIORITY_OWN',"Object.hasOwn(control,'skipeonStopPriorityIntentV1')","true","NO_STOP_PRIORITY"],
 ['SKIP_PRIORITY_CLEAR',"control.skipeonStopPriorityIntentV1===null","true","ACTIVE_STOP_PRIORITY"],
 ['SKIP_STORED_EPOCH',"control[AUTOMATION_EPOCH_KEY]===next.runEpoch","true","WRONG_EPOCH"],
 ['SKIP_FULL_OWNER_COMPARE',"sameDurableSerializedOwners(\n                durableStateFingerprint(control[AUTOMATION_STATE_KEY],true),\n                durableStateFingerprint(next,true))","true","FOREIGN_QUEUE"],
 ['SKIP_SESSION_STOP',"record.skipeonStopRecoveryFenceV1===null","true","SESSION_STOP"],
 ['SKIP_STATE_RUNNING',"next.status !== 'RUNNING'","false","STOPPED_STATE"]
 ];
 const killed=[],survived=[],invalid=[];
 for(const [name,from,to,witness] of mutants){
  const count=initial.split(from).length-1;
  if(count!==1){invalid.push({name,count});continue;}
  const altered=initial.replace(from,to);
  let r;try{r=await run(witness,altered);}catch(e){invalid.push({name,error:String(e)});continue;}
  const item={name,witness,mutationSHA256:sha(altered),actual:r.result,err:r.err};
  (r.result!==false || r.err?killed:survived).push(item);
 }
 const record={schema:'qa1841-source-exact-positive-postwrite-stop-owner-property-mutation-v1',
 sourceSHA256:sha(bytes),sourceFragmentSHA256:sha(initial),seed:'0x18410001',
 positiveAndFaultModes:modes.length,randomizedModes:3400,testCases:modes.length+3400,
 casesPassed:modes.length+3400,selectedMutants:mutants.length,killed:killed.length,
 killedMutants:killed,unresolved:survived,invalidMutants:invalid,
 observed,sourceEdited:false,realChromeUsed:false,noSendCapability:true,
 frozenG16Credit:0,release:'BLOCKED_NONRELEASE'};
 fs.writeFileSync(dest,JSON.stringify(record,null,2)+'\n',{flag:'wx'});
 console.log(JSON.stringify({cases:record.testCases,passed:record.casesPassed,
 mutations:record.selectedMutants,killed:record.killed,survivors:survived,invalid}));
 if(survived.length||invalid.length)process.exitCode=5;
})().catch(e=>{console.error(e.stack);process.exitCode=1;});
