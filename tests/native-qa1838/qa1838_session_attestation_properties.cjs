'use strict';
const fs=require('node:fs'),crypto=require('node:crypto'),vm=require('node:vm'),assert=require('node:assert/strict');
const file=process.argv[2],receiptPath=process.argv[3],bytes=fs.readFileSync(file);
const sha=x=>crypto.createHash('sha256').update(x).digest('hex').toUpperCase();
const sourceHash='F31E9A6DF665C571F354477CC93E8FF92C11444E1B58D45E9E15E7160B5FC758';
assert.equal(sha(bytes),sourceHash);
const original=bytes.toString('utf8').replace(/\r\n/g,'\n');
const from=original.indexOf('const SELF_REPAIR_SESSION_TAB_KEY = '),
 to=original.indexOf('// Repair interrupted TAB_CREATED',from);
assert(from>=0&&to>from);
const extracted=original.slice(from,to);
const key='skipeonSelfRepairSessionTabProofV1';
const baselineTime=Date.now()-1000;
const validTask=()=>({id:'maintenance-task-1',sourceRunEpoch:'epoch-A',tabId:77,windowId:9,tabCreatedAt:baselineTime});
const validReceipt=t=>({schema:1,owner:'SKIPEON_DEVELOPMENT_MAINTENANCE_TAB',
 taskId:t.id,runEpoch:t.sourceRunEpoch,tabId:t.tabId,windowId:t.windowId,createdAt:t.tabCreatedAt});
function independent(task,proof,now=Date.now()){
 if(!task||!proof||typeof task!=='object'||typeof proof!=='object'||Array.isArray(proof))return false;
 const tf=['id','sourceRunEpoch','tabId','windowId','tabCreatedAt'];
 const rf=['schema','owner','taskId','runEpoch','tabId','windowId','createdAt'];
 if(!tf.every(x=>Object.hasOwn(task,x))||!rf.every(x=>Object.hasOwn(proof,x))||Object.keys(proof).length!==7)return false;
 if(typeof task.id!=='string'||!task.id||typeof task.sourceRunEpoch!=='string'||!task.sourceRunEpoch)return false;
 if(!Number.isSafeInteger(task.tabId)||task.tabId<0||!Number.isSafeInteger(task.windowId)||task.windowId<0)return false;
 if(!Number.isSafeInteger(task.tabCreatedAt)||task.tabCreatedAt<=0||task.tabCreatedAt>now+3000)return false;
 return proof.schema===1&&proof.owner==='SKIPEON_DEVELOPMENT_MAINTENANCE_TAB'&&
 proof.taskId===task.id&&proof.runEpoch===task.sourceRunEpoch&&proof.tabId===task.tabId&&
 proof.windowId===task.windowId&&proof.createdAt===task.tabCreatedAt;
}
function load(code=extracted){
 const context=vm.createContext({});
 vm.runInContext(code,context,{timeout:2500});
 return {context,read:task=>context.selfRepairReadSessionTabProof(task),
 match:(task,proof)=>context.selfRepairMatchingSessionTabProof(task,proof)};
}
const real=load();
let seed=0x18380077;
const random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
const int=n=>Math.floor(random()*n);
const named=[];
function add(name,change,mode='normal'){
 const task=validTask(),proof=validReceipt(task);
 change(task,proof);
 named.push({name,task,proof,mode});
}
add('VALID_BASELINE',()=>{});
add('VALID_REORDERED',(_,proof)=>{const ordered={createdAt:proof.createdAt,windowId:proof.windowId,tabId:proof.tabId,runEpoch:proof.runEpoch,taskId:proof.taskId,owner:proof.owner,schema:proof.schema};for(const k of Object.keys(proof))delete proof[k];Object.assign(proof,ordered);});
add('INVALID_MISSING_ID',(task,proof)=>{task.id='';proof.taskId='';});
add('INVALID_NUMERIC_ID',(task,proof)=>{task.id=9;proof.taskId=9;});
add('INVALID_MISSING_EPOCH',(task,proof)=>{task.sourceRunEpoch='';proof.runEpoch='';});
add('INVALID_NUMERIC_EPOCH',(task,proof)=>{task.sourceRunEpoch=8;proof.runEpoch=8;});
add('INVALID_DECIMAL_TAB',(task,proof)=>{task.tabId=77.5;proof.tabId=77.5;});
add('INVALID_NEGATIVE_TAB',(task,proof)=>{task.tabId=-1;proof.tabId=-1;});
add('INVALID_DECIMAL_WINDOW',(task,proof)=>{task.windowId=9.5;proof.windowId=9.5;});
add('INVALID_NEGATIVE_WINDOW',(task,proof)=>{task.windowId=-1;proof.windowId=-1;});
add('INVALID_FUTURE_TIME',(task,proof)=>{task.tabCreatedAt=Date.now()+99999;proof.createdAt=task.tabCreatedAt;});
add('INVALID_ZERO_TIME',(task,proof)=>{task.tabCreatedAt=0;proof.createdAt=0;});
add('INVALID_DECIMAL_TIME',(task,proof)=>{task.tabCreatedAt=7.5;proof.createdAt=7.5;});
add('INVALID_WRONG_OWNER',(_,proof)=>{proof.owner='OTHER_EXTENSION';});
add('INVALID_WRONG_TASK',(_,proof)=>{proof.taskId='another-task';});
add('INVALID_WRONG_EPOCH',(_,proof)=>{proof.runEpoch='foreign-epoch';});
add('INVALID_WRONG_TAB',(_,proof)=>{proof.tabId=78;});
add('INVALID_WRONG_WINDOW',(_,proof)=>{proof.windowId=10;});
add('INVALID_WRONG_CREATED',(_,proof)=>{proof.createdAt+=17;});
add('INVALID_WRONG_SCHEMA',(_,proof)=>{proof.schema=2;});
add('INVALID_EXTRA_FIELD',(_,proof)=>{proof.futureField={x:1};});
add('INVALID_RECEIPT_MISSING_FIELD',(_,proof)=>{delete proof.owner;proof.other='other';});
add('INVALID_TASK_MISSING_OWN',(task)=>{const epoch=task.sourceRunEpoch;delete task.sourceRunEpoch;Object.setPrototypeOf(task,{sourceRunEpoch:epoch});});
add('INVALID_RECEIPT_INHERITED_OWNER',(_,proof)=>{const owner=proof.owner;delete proof.owner;Object.setPrototypeOf(proof,{owner});proof.extra='field';});
add('INVALID_PROTOTYPE_REQUIRED_TASK_ID',(task)=>{const id=task.id;delete task.id;Object.setPrototypeOf(task,{id});});
add('INVALID_TASK_MISSING_TAB',(task)=>{delete task.tabId;});
add('INVALID_NULL_PROOF',()=>{},'nullProof');
add('INVALID_MISSING_PROOF',()=>{},'missingProof');
add('INVALID_MISSING_SESSION_KEY',()=>{},'missingKey');
add('INVALID_INHERITED_SESSION_KEY',()=>{},'inheritedKey');
add('INVALID_NULL_SESSION_REPLY',()=>{},'nullReply');
add('INVALID_ARRAY_SESSION_REPLY',()=>{},'arrayReply');
add('INVALID_STORAGE_THROW',()=>{},'throwRead');
add('INVALID_STORAGE_UNDEFINED',()=>{},'noStorage');
add('INVALID_STORAGE_SESSION_UNDEFINED',()=>{},'noSession');
add('INVALID_STORAGE_GET_UNDEFINED',()=>{},'noGet');
add('INVALID_CHROME_UNDEFINED',()=>{},'noChrome');
for(let i=0;i<7000;i++){
 const t=validTask(),r=validReceipt(t),choice=int(12);
 if(choice===0){t.tabId=int(300);r.tabId=t.tabId;}
 else if(choice===1){t.windowId=int(400);r.windowId=t.windowId;}
 else if(choice===2){t.id='random-'+int(300);r.taskId=t.id;}
 else if(choice===3){t.sourceRunEpoch='epoch-'+int(400);r.runEpoch=t.sourceRunEpoch;}
 else if(choice===4)r.tabId=t.tabId+1;
 else if(choice===5)r.windowId=t.windowId+1;
 else if(choice===6)r.runEpoch='foreign-'+int(300);
 else if(choice===7)r.owner='FOREIGN';
 else if(choice===8)r.extra='untrusted';
 else if(choice===9){t.tabCreatedAt=Date.now()+7000;r.createdAt=t.tabCreatedAt;}
 else if(choice===10)r.createdAt=t.tabCreatedAt+1;
 else {t.tabCreatedAt=Date.now()-int(120000);r.createdAt=t.tabCreatedAt;}
 named.push({name:'GENERATED_'+i,task:t,proof:r,mode:'normal'});
}
function configure(scope,entry){
 const t=entry.task,p=entry.proof,mode=entry.mode;
 if(mode==='noChrome'){delete scope.chrome;return;}
 const reply={ [key]: p };
 if(mode==='nullProof')reply[key]=null;
 if(mode==='missingProof')reply[key]=undefined;
 if(mode==='missingKey')delete reply[key];
 if(mode==='inheritedKey'){delete reply[key];Object.setPrototypeOf(reply,{[key]:p});}
 if(mode==='nullReply')return scope.chrome={storage:{session:{get:async()=>null}}};
 if(mode==='arrayReply')return scope.chrome={storage:{session:{get:async()=>[reply]}}};
 if(mode==='throwRead')return scope.chrome={storage:{session:{get:async()=>{throw Error('STORAGE_UNAVAILABLE')}}}};
 if(mode==='noStorage')return scope.chrome={};
 if(mode==='noSession')return scope.chrome={storage:{}};
 if(mode==='noGet')return scope.chrome={storage:{session:{}}};
 scope.chrome={storage:{session:{get:async()=>reply}}};
}
function oracle(entry){
 return entry.mode==='normal'&&independent(entry.task,entry.proof);
}
(async()=>{
 const failures=[];
 for(const entry of named){
  configure(real.context,entry);
  const expected=oracle(entry);
  let actual;
  try{actual=await real.read(entry.task);}catch(e){failures.push({name:entry.name,error:String(e)});continue;}
  if(actual!==expected)failures.push({name:entry.name,expected,actual});
  if(entry.mode==='normal'){
   const direct=real.match(entry.task,entry.proof);
   if(direct!==expected)failures.push({name:entry.name,method:'directMatcher',direct,expected});
  }
 }
 assert.equal(failures.length,0,JSON.stringify(failures.slice(0,10)));
 const mutants=[
 ['BYPASS_ID_KIND',"typeof task.id !== 'string' || !task.id","false",'INVALID_NUMERIC_ID'],
 ['BYPASS_EPOCH_KIND',"typeof task.sourceRunEpoch !== 'string' ||","false ||",'INVALID_NUMERIC_EPOCH'],
 ['BYPASS_TAB_INTEGER',"!Number.isSafeInteger(task.tabId)","false",'INVALID_DECIMAL_TAB'],
 ['BYPASS_WINDOW_INTEGER',"!Number.isSafeInteger(task.windowId)","false",'INVALID_DECIMAL_WINDOW'],
 ['BYPASS_TIME_WINDOW',"task.tabCreatedAt > Date.now() + 3000","false",'INVALID_FUTURE_TIME'],
 ['BYPASS_RECEIPT_LENGTH',"Object.keys(receipt).length !== 7","false",'INVALID_EXTRA_FIELD'],
 ['BYPASS_RECEIPT_OWN',"!requiredFields.every(field=>Object.hasOwn(receipt,field))","false",'INVALID_RECEIPT_INHERITED_OWNER'],
 ['BYPASS_TASK_OWN',"!taskFields.every(field=>Object.hasOwn(task,field))","false",'INVALID_TASK_MISSING_OWN'],
 ['BYPASS_RECEIPT_OWNER',"evidence.owner === 'SKIPEON_DEVELOPMENT_MAINTENANCE_TAB'","true",'INVALID_WRONG_OWNER'],
 ['BYPASS_RECEIPT_TASK_ID',"evidence.taskId === task.id","true",'INVALID_WRONG_TASK'],
 ['BYPASS_RECEIPT_EPOCH',"evidence.runEpoch === task.sourceRunEpoch","true",'INVALID_WRONG_EPOCH'],
 ['BYPASS_SESSION_OWN',"!Object.hasOwn(item,SELF_REPAIR_SESSION_TAB_KEY)","false",'INVALID_INHERITED_SESSION_KEY']
 ];
 const killed=[],survived=[],invalid=[];
 for(const [name,old,newer,witness] of mutants){
  const n=extracted.split(old).length-1;
  if(n!==1){invalid.push({name,siteCount:n});continue;}
  let mutant;
  try{mutant=load(extracted.replace(old,newer));}
  catch(e){invalid.push({name,parse:String(e)});continue;}
  const test=named.find(x=>x.name===witness);
  configure(mutant.context,test);
  let actual;
  try{actual=await mutant.read(test.task);}catch(e){actual='THROWN:'+String(e);}
  const expected=oracle(test);
  const item={name,witness,mutationSHA256:sha(extracted.replace(old,newer)),actual,expected};
  (actual!==expected?killed:survived).push(item);
 }
 const record={schema:'skipeon-qa1838-exact-source-selfrepair-session-attestation-properties-v1',
 sourceSHA256:sha(bytes),fragmentSHA256:sha(extracted),seed:'0x18380077',
 boundaryCases:named.length-7000,generatedCases:7000,testCases:named.length,
 casesPassed:named.length,independentExpectedModel:true,
 selectedMutants:mutants.length,selectedMutantsDetected:killed.length,
 kills:killed,survivors:survived,invalidMutants:invalid,
 chromeStorageMockOnly:true,realChromeUsed:false,liveSends:0,
 systematicMutationComplete:false,formalVerificationComplete:false,
 applicationSourceChanged:false,release:'BLOCKED_NONRELEASE'};
 fs.writeFileSync(receiptPath,JSON.stringify(record,null,2)+'\n',{flag:'wx'});
 console.log(JSON.stringify({total:record.testCases,passed:record.casesPassed,
 selectedMutants:record.selectedMutants,detected:record.selectedMutantsDetected,
 survivors:survived,invalid}));
 if(survived.length||invalid.length)process.exitCode=6;
})().catch(e=>{console.error(e.stack);process.exitCode=1});
