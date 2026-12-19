'use strict';
const assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs');
const crypto=require('node:crypto'),vm=require('node:vm');
const root=path.resolve(__dirname,'../..');
const source=fs.readFileSync(path.join(root,'application/background.js'),'utf8');
const sha=x=>crypto.createHash('sha256').update(x).digest('hex').toUpperCase();
const baseline='30E98410DA57A487612FDA8CD34D24F0835C55FC3703595585F70FAE2597F6DD';
assert.equal(sha(source),process.env.QA1662_EXPECTED_SHA||baseline);
function part(a,b){
 const start=source.indexOf(a),end=source.indexOf(b,start+a.length);
 assert.ok(start>=0&&end>start,'Exact owner source extraction unavailable');
 return source.slice(start,end);
}
const helpers=part('function durableStateFingerprint(', '// Normalize developer-visible failures');
const owner=part('const reviewOwnerKeys=[','if (!ownsHeldReview(await chrome.storage.local.get(reviewOwnerKeys)))');
assert.ok(owner.includes('const ownsHeldReview=control=>{'));
const state=()=>({
 status:'RUNNING',phase:'SUBMITTING',runEpoch:'e1662',queue:['prompt'],
 currentMessage:'prompt',targetUrl:'https://chatgpt.com/c/a',
 tabId:41,acknowledgementReviewHold:true,sendAttempt:1
});
function create(opts={}){
 const s=state();
 let control={
  automationState:structuredClone(s),
  automationUserStop:false,automationRunEpoch:s.runEpoch,
  skipeonStopPriorityIntentV1:null,isRunning:true
 };
 if(opts.patch)Object.assign(control,opts.patch);
 if(opts.delete)delete control[opts.delete];
 const ctx=vm.createContext({
  state:s,control,isRunning:opts.volatileRunning!==false,
  ownedGeneration:opts.ownedGeneration??null,
  controllerGeneration:opts.controllerGeneration??1,
  AUTOMATION_STATE_KEY:'automationState',
  AUTOMATION_STOP_KEY:'automationUserStop',
  AUTOMATION_EPOCH_KEY:'automationRunEpoch',
  Boolean,Object,JSON,Number,Array
 });
 vm.runInContext(helpers+'\n'+owner,ctx,{filename:'qa1662-worker-actual-owned-review-source.js'});
 return {
  allow:()=>vm.runInContext('ownsHeldReview(control)',ctx),
  readsRunningKey:()=>vm.runInContext('reviewOwnerKeys.includes("isRunning")',ctx)
 };
}
const tests=[
 ['valid active review',{},true],
 ['durable running false',{patch:{isRunning:false}},false],
 ['durable running missing',{delete:'isRunning'},false],
 ['local Stop true',{patch:{automationUserStop:true}},false],
 ['missing Stop marker',{delete:'skipeonStopPriorityIntentV1'},false],
 ['priority Stop present',{patch:{skipeonStopPriorityIntentV1:'STOP'}},false],
 ['stale run epoch',{patch:{automationRunEpoch:'old'}},false],
 ['canonical state queue changed',{patch:{automationState:{...state(),queue:['changed']}}},false],
 ['volatile controller stopped',{volatileRunning:false},false],
 ['owned generation replaced',{ownedGeneration:2,controllerGeneration:3},false]
];
const failures=[],passes=[];
for(const [name,opts,expected] of tests){
 const x=create(opts),got=x.allow();
 if(got===expected)passes.push(name);else failures.push({name,expected,got});
}
const result={schema:'QA1662_HELD_WORKER_EXACT_SOURCE_OWNER_MV3_v1',
  sourceSHA256:sha(source),cases:tests.length,passes:passes.length,
  failures,durableRunningReadKeyIncluded:create().readsRunningKey(),
  physicalSends:0,release:'BLOCKED'};
console.log('QA1662_EXACT_HELD_WORKER_OWNER_MATRIX '+JSON.stringify(result));
assert.equal(failures.length,0,'Held worker can run under revoked durable running state');
assert.equal(result.durableRunningReadKeyIncluded,true);
