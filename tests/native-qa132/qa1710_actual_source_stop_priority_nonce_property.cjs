'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const AsyncFunction=Object.getPrototypeOf(async function(){}).constructor;
const [oldFile,newFile]=process.argv.slice(2);
const sha=s=>crypto.createHash('sha256').update(s).digest('hex').toUpperCase();
const parent=fs.readFileSync(oldFile),candidate=fs.readFileSync(newFile);
assert.equal(sha(parent),'50787CC395296D5591E3E638A0207FFD20E433C293EB50DEADE7002B5E1C602E');
assert.equal(sha(candidate),'37D65BE2ED4DFB179C2D44685408736559D9974650EB68AB264BA1482B6B32A7');
const preStart="        const priority=await chrome.storage.local.get(";
const preEnd="    };\n    await requireResolvedStopBeforeStart();";
const postStart="                const priorityBefore=await chrome.storage.local.get(";
const postEnd="                const key='skipeonStopRecoveryFenceV1';";
const markers=[
 undefined,null,false,true,'','test',0,1,-1,1.3,
 [],[1],{},Object.create(null),
 {schema:'skipeon-stop-priority-intent-v1',recordedAt:1000,nonce:'expected'},
 {schema:'skipeon-stop-priority-intent-v1',recordedAt:1000,nonce:'new'},
 {schema:'skipeon-stop-priority-intent-v1',recordedAt:1000,nonce:''},
 {schema:'skipeon-stop-priority-intent-v1',recordedAt:1.5,nonce:'expected'},
 {schema:'skipeon-stop-priority-intent-v1',recordedAt:1000,nonce:42},
 {schema:'skipeon-stop-priority-intent-v1',recordedAt:1000,nonce:null},
 {schema:'skipeon-stop-priority-intent-v1',recordedAt:1000,nonce:true},
 {schema:'skipeon-stop-priority-intent-v1',recordedAt:1000,nonce:['expected']},
 {schema:'invalid',recordedAt:1000,nonce:'expected'},
 {recordedAt:1000,nonce:'expected'},
 {schema:'skipeon-stop-priority-intent-v1',nonce:'expected'},
 {schema:'skipeon-stop-priority-intent-v1',recordedAt:Number.MAX_SAFE_INTEGER,nonce:'expected'}
];
let seed=17081710;
function random(){seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;}
const strings=['expected','new','',null,true,false,0,1,20,[],['expected'],{},undefined];
for(let i=0;i<4096;i++){
 const k=i%11;
 let item;
 if(k===0)item=undefined;
 else if(k===1)item=null;
 else if(k===2)item=Object.create(null);
 else if(k===3)item=[];
 else if(k===4)item={};
 else if(k===5)item=String(Math.floor(random()*1000));
 else if(k===6)item=Math.floor(random()*1000);
 else {
  item={schema:random()<0.7?'skipeon-stop-priority-intent-v1':'unexpected',
   recordedAt:random()<0.75?Math.floor(random()*100000):Number.NaN,
   nonce:strings[Math.floor(random()*strings.length)]};
  if(random()<0.15)delete item.schema;
  if(random()<0.15)delete item.recordedAt;
  if(random()<0.15)delete item.nonce;
 }
 markers.push(item);
}
function block(text,start,end){
 const a=text.indexOf(start),b=text.indexOf(end,a);
 assert.ok(a>0&&b>a,'Exact source-bound Stop priority admission block absent');
 return text.slice(a,b);
}
function compile(source){
 const s=source.toString('utf8');
 const pre=block(s,preStart,preEnd),post=block(s,postStart,postEnd);
 const preFunction=new AsyncFunction('chrome','preflightPriorityEstablished','preflightPriorityNonce',
  'stopAdmissionCancellation',pre+'\nreturn {admitted:true,nonce:preflightPriorityNonce};');
 const postFunction=new AsyncFunction('chrome','preflightPriorityNonce','stopRequestRevision','startStopRevision',
  'stopAdmissionCancellation',post+'\nreturn {admitted:true};');
 return {preFunction,postFunction};
}
const before=compile(parent),after=compile(candidate);
let checks=0,denials=0,success=0;
const modePairs=[
 {name:'preflight-fresh',mode:'pre',pre:false,nonce:null},
 {name:'preflight-original-nonce',mode:'pre',pre:true,nonce:'expected'},
 {name:'preflight-unknown-nonce',mode:'pre',pre:true,nonce:null},
 {name:'post-preflight-valid',mode:'post',nonce:'expected',rev:10,startRev:10},
 {name:'post-stop-revision-changed',mode:'post',nonce:'expected',rev:11,startRev:10},
 {name:'post-null-preflight',mode:'post',nonce:null,rev:10,startRev:10}
];
async function invoke(fn,entry,marker){
 let reads=0,writes=0;
 const chrome={storage:{local:{
  get:async(key)=>{reads++;assert.equal(key,'skipeonStopPriorityIntentV1');
  return {skipeonStopPriorityIntentV1:marker};},
  set:async()=>{writes++;throw Error('Unapproved persistence in read-only proof');}
 }}};
 const cancellation=reason=>Object.assign(new Error(reason),{name:'StopAdmissionCancellation'});
 try{
  const result=entry.mode==='pre'
   ? await fn.preFunction(chrome,entry.pre,entry.nonce,cancellation)
   : await fn.postFunction(chrome,entry.nonce,entry.rev,entry.startRev,cancellation);
  assert.equal(reads,1);assert.equal(writes,0);
  return {admitted:true,nonce:result.nonce??null};
 }catch(error){
  assert.equal(reads,1);assert.equal(writes,0);
  return {admitted:false,error:String(error.message),name:String(error.name)};
 }
}
(async()=>{
 for(const marker of markers){
  for(const entry of modePairs){
   const prior=await invoke(before,entry,marker),current=await invoke(after,entry,marker);
   assert.deepEqual(current,prior,'Stop priority record behavior changed in '+entry.name+' marker class '+Object.prototype.toString.call(marker));
   if(current.admitted)success++;else denials++;
   checks++;
  }
 }
 assert.equal(checks,markers.length*modePairs.length);
 console.log('QA1710_EXACT_SOURCE_STOP_PRIORITY_NEGATIVE_PROPERTY '+JSON.stringify({
  schema:'QA1710-original-vs-typed-Stop-priority-admission-source-bound-fuzz-v1',
  oldSHA256:sha(parent),candidateSHA256:sha(candidate),
  randomSeed:17081710,valueClasses:markers.length,modes:modePairs.length,
  totalDifferentialChecks:checks,denials,successfulReadAdmissions:success,
  noExtraWrites:true,noSendAuthority:true,originalStopPriorityFailureSemanticsUnchanged:true,
  originalG16NotWaived:true,release:'BLOCKED'
 }));
})().catch(error=>{console.error(error);process.exitCode=1;});
