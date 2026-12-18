'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),
crypto=require('node:crypto'),assert=require('node:assert/strict');
const upstream=require('../qa1617_source_selection_manifest.json');
const latestManifest=require('../qa1625_source_boundary_manifest.json');
const newestGuard=require('../qa1628_source_dense_manifest.json');
const currentDisk=fs.readFileSync(path.resolve(__dirname,'../../../application/popup.js'),'utf8');
let disk=currentDisk;
let latest=disk;
const manifest=require('../qa1612_source_guard_manifest.json');
const sha=x=>crypto.createHash('sha256').update(x).digest('hex').toUpperCase();
assert.equal(sha(currentDisk),newestGuard.newPopupSHA256);
for(const {before,after} of [...newestGuard.replacements].reverse()){
 assert.equal(disk.split(after).length-1,1,'QA1628 source restoration unique');
 disk=disk.replace(after,before);
}
assert.equal(sha(disk),newestGuard.previousPopupSHA256);
latest=disk;
assert.equal(sha(disk),latestManifest.newPopupSHA256);
for(const {before,after} of [...latestManifest.replacements].reverse()){
 assert.equal(latest.split(after).length-1,1,'QA1625 source reconstruction unique');
 latest=latest.replace(after,before);
}
assert.equal(sha(latest),latestManifest.previousPopupSHA256);
assert.equal(sha(latest),upstream.newPopupSHA256);
let source=latest;
for(const {before,after} of [...upstream.replacements].reverse()){
 assert.equal(source.split(after).length-1,1,'valid selection source change unique');
 source=source.replace(after,before);
}
assert.equal(sha(source),upstream.previousPopupSHA256);
assert.equal(sha(source),manifest.newPopupSHA256);
assert.equal(source.split(manifest.after).length-1,1);
const prior=source.replace(manifest.after,manifest.before);
assert.equal(sha(prior),manifest.priorPopupSHA256);
assert.match(manifest.after,/typeof value !== 'string'/);
const start='async function commitEditableMutation(transform) {';
const end='\n    /**\n     * @param {HTMLElement} parent';
function extract(full){
 const a=full.indexOf(start),b=full.indexOf(end,a);
 assert.ok(a>0&&b>a);
 return full.slice(a,b);
}
const actual=extract(source),old=extract(prior);
const scenarios=[
 {name:'valid matching single prompt',stored:['A'],display:['A'],action:'replace',ok:true,calls:1,writes:1},
 {name:'valid matching multi prompt',stored:['A','B'],display:['A','B'],action:'replace',ok:true,calls:1,writes:1},
 {name:'valid empty matching saved editor',stored:[],display:[],action:'replace',ok:true,calls:1,writes:1},
 {name:'malformed numeric input matching editor cache',stored:[7],display:[7],action:'replace',ok:false,calls:0,writes:0},
 {name:'malformed null input matching editor cache',stored:[null],display:[null],action:'replace',ok:false,calls:0,writes:0},
 {name:'malformed Boolean input matching editor cache',stored:[false],display:[false],action:'replace',ok:false,calls:0,writes:0},
 {name:'mixed string and numeric input matching editor cache',stored:['A',12],display:['A',12],action:'replace',ok:false,calls:0,writes:0},
 {name:'stale popup cache differs from durable string',stored:['A'],display:['B'],action:'replace',ok:false,calls:0,writes:0},
 {name:'active isRunning denies edit before transform',stored:['A'],display:['A'],action:'replace',running:true,ok:false,calls:0,writes:0},
 {name:'active canonical RUNNING denies edit before transform',stored:['A'],display:['A'],action:'replace',activeState:true,ok:false,calls:0,writes:0},
 {name:'locked editable UI denies edit before transform',stored:['A'],display:['A'],action:'replace',locked:true,ok:false,calls:0,writes:0},
 {name:'missing canonical Web Lock denies edit',stored:['A'],display:['A'],action:'replace',missingLock:true,ok:false,calls:0,writes:0},
 {name:'denied storage read never invokes transform',stored:['A'],display:['A'],action:'replace',getDenied:true,ok:false,calls:0,writes:0},
 {name:'invalid transform null output has no durable write',stored:['A'],display:['A'],action:'null',ok:false,calls:1,writes:0},
 {name:'invalid transform whitespace output has no durable write',stored:['A'],display:['A'],action:'blank',ok:false,calls:1,writes:0}
];
async function exercise(text,scenario){
 let edited=0,writes=0,reads=0,uiRefresh=0;
 const statusIndicator={textContent:'',style:{}};
 const storage={
  get:async()=>{reads++;if(scenario.getDenied)throw Error('read denied');
   return {isRunning:scenario.running===true,
    automationState:{status:scenario.activeState?'RUNNING':'STOPPED'},
    messages:structuredClone(scenario.stored)};},
  set:async data=>{writes++;assert.ok(Array.isArray(data.messages));
   assert.ok(data.messages.every(x=>typeof x==='string'&&x.trim()));
  }};
 const context={Object,Array,String,Error,
   queueEditorLocked:scenario.locked===true,
   messages:structuredClone(scenario.display),
   statusIndicator,updateMessagesList:()=>{uiRefresh++;},
   refreshVarDropdown:()=>{},
   navigator:{locks:scenario.missingLock?null:{
    request:async(name,options,fn)=>{
     assert.equal(name,'skipeon-canonical-storage-v1');
     assert.equal(options.mode,'exclusive');
     return fn({name});
    }}},
   chrome:{storage:{local:storage}}};
 vm.runInNewContext(text+'\nglobalThis.commit=commitEditableMutation;',context,
  {filename:'qa1612-real-canonical-edit.js'});
 let observedInput=null;
 const ok=await context.commit(data=>{
  edited++;observedInput=Array.from(data);
  if(scenario.action==='null')return null;
  if(scenario.action==='blank')return [' '];
  return ['accepted safe replacement'];
 });
 return {ok,edited,writes,reads,uiRefresh,observedInput,status:statusIndicator.textContent};
}
(async()=>{
 const baseline=await exercise(old,{stored:[7],display:[7],action:'replace'});
 assert.equal(baseline.ok,true,'old type assumption must reproduce');
 assert.equal(baseline.edited,1);
 assert.deepEqual(baseline.observedInput,[7]);
 assert.equal(baseline.writes,1);
 const results=[];
 for(const s of scenarios){
  const result=await exercise(actual,s);
  assert.equal(result.ok,s.ok,'commit result: '+s.name);
  assert.equal(result.edited,s.calls,'transform calls: '+s.name);
  assert.equal(result.writes,s.writes,'durable writes: '+s.name);
  results.push({name:s.name,pass:true,transforms:result.edited,writes:result.writes});
 }
 console.log('QA1612_CORRUPTED_CANONICAL_EDIT '+JSON.stringify({
  sourceSHA256:manifest.newPopupSHA256,priorSHA256:manifest.priorPopupSHA256,
  total:results.length,passing:results.length,failed:0,
  positive:results.filter(x=>x.writes===1).length,
  negative:results.filter(x=>x.writes===0).length,
  historicalMalformedNumberReachedTransform:true,
  candidateMalformedNumberBlockedBeforeTransform:true,
  historicalSourceRestoredByteExact:true,
  physicalAuthenticatedSends:0,cases:results,release:'BLOCKED'
 }));
})().catch(e=>{console.error(e);process.exitCode=1;});
