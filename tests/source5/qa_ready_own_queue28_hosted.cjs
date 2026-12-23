'use strict';
const {stripTypedSendChangesFromHistoricalMutation}=require('./qa_v4_reconstitute_previous_immutable_source.cjs');
const fs=require('node:fs'),vm=require('node:vm'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const [lane]=process.argv.slice(2);
const newPath=require('node:path').resolve('application','background.js');
const {restoreReadyFence}=require('./qa_ready_predecessor_reconstruct.cjs');
const {restoreCanonicalLength}=require('./qa_canonical_length_predecessor_reconstruct.cjs');
const {restorePostwriteOwner}=require('./qa_postwrite_predecessor_reconstruct.cjs');
const {restoreReadyDigest}=require('./qa_ready_digest_predecessor_reconstruct.cjs');
const {restoreQA132Ledger}=require('./qa_ledger_predecessor_reconstruct.cjs');
const {restoreQA132Suffix}=require('./qa_suffix_predecessor_reconstruct.cjs');
const {restoreUpdateFence}=require('./qa_update_fence_predecessor_reconstruct.cjs');
const {restoreSubmissionBaseline}=require('./qa_submission_baseline_predecessor_reconstruct.cjs');
const {restoreCycleOwnData}=require('./qa_cycle_own_data_predecessor_reconstruct.cjs');
const {restoreRenderedOwnData}=require('./qa_rendered_own_data_predecessor_reconstruct.cjs');
const {restoreSubmissionSnapshot}=require('./qa_submission_snapshot_predecessor_reconstruct.cjs');
const sha=s=>crypto.createHash('sha256').update(s).digest('hex').toUpperCase();
let modern=fs.readFileSync(newPath,'utf8'),old=restoreReadyFence(restoreCanonicalLength(restorePostwriteOwner(restoreReadyDigest(restoreQA132Ledger(restoreQA132Suffix(restoreUpdateFence(restoreSubmissionBaseline(restoreSubmissionSnapshot(restoreRenderedOwnData(restoreCycleOwnData(modern)))))))))));
old=stripTypedSendChangesFromHistoricalMutation(old);
assert.equal(sha(old),'D29855AA2207C060EBEA0B4F5AD00D2D664098DFE693F9ADF99951C084BBD7FB');
assert.equal(sha(modern),'DC90C9D40DAF782C53F93C2862461893F47D28B5CE479A16F2F933ED1AF1C0D0');
assert(['PRIMARY','IDENTICAL'].includes(lane));
const isolate=(source,prefix)=>{
 const a=source.indexOf(prefix),b=source.indexOf('\n}\n',a)+2;
 assert(a>=0&&b>a,prefix);return source.slice(a,b);
};
const previous=isolate(old,'function readyObservationOwner(');
const candidate=isolate(modern,'function readyObservationOwner(');
const comparator=isolate(modern,'function sameCanonicalPromptArray(');
const cases=[];
function data(){return {runEpoch:'E',tabId:33,targetUrl:'https://chatgpt.com/c/a',
 queue:['one','two','three'],phase:'READY',status:'RUNNING',sendAttempt:0,
 readyBusyStableSince:null,readyWaitStartedAt:null,conversationRollover:null};}
function launch(code,state,canonical=()=>()=>true,opts={}){
 const ctx=vm.createContext({
   isRunning:true,controllerGeneration:3,recoveryOwnerFence:canonical,
   rolloverSafeReady:()=>true,
   Date,Object,Array,Boolean,Number,String,
   ...opts
 });
 vm.runInContext(comparator+'\n'+code,ctx);
 return ctx.readyObservationOwner(state);
}
async function trial(name,fn){await fn();cases.push(name);}
(async()=>{
 await trial('predecessor normal READY permits stable queue',()=>assert.equal(launch(previous,data())(),true));
 await trial('candidate normal READY permits stable queue',()=>assert.equal(launch(candidate,data())(),true));
 await trial('candidate empty queue retains old baseline',()=>{const s=data();s.queue=[];assert.equal(launch(candidate,s)(),true)});
 await trial('candidate later queue tail change loses local owner',()=>{const s=data(),q=launch(candidate,s);s.queue[2]='changed';assert.equal(q(),false)});
 await trial('candidate later queue head change loses local owner',()=>{const s=data(),q=launch(candidate,s);s.queue[0]='changed';assert.equal(q(),false)});
 await trial('candidate equal-content queue replacement denied locally',()=>{const s=data(),q=launch(candidate,s);s.queue=['one','two','three'];assert.equal(q(),false)});
 await trial('candidate queue reordering denied',()=>{const s=data(),q=launch(candidate,s);[s.queue[1],s.queue[2]]=[s.queue[2],s.queue[1]];assert.equal(q(),false)});
 await trial('candidate phase and stable clock unchanged baseline',()=>{const s=data(),q=launch(candidate,s);assert.equal(q(),true);s.readyWaitStartedAt=7;assert.equal(q(),false)});
 await trial('candidate epoch change denied',()=>{const s=data(),q=launch(candidate,s);s.runEpoch='E2';assert.equal(q(),false)});
 await trial('candidate generation change denied',()=>{const s=data(),ctx={};const q=launch(candidate,s,()=>()=>true,ctx);s.tabId=34;assert.equal(q(),false)});
 await trial('candidate READY send attempt becomes positive denied',()=>{const s=data(),q=launch(candidate,s);s.sendAttempt=1;assert.equal(q(),false)});
 await trial('candidate rollover state denied',()=>{const s=data(),q=launch(candidate,s);s.conversationRollover={pending:true};assert.equal(q(),false)});
 await trial('candidate canonical owner Stop takes priority',()=>{const s=data(),q=launch(candidate,s,()=>()=>false);assert.equal(q(),false)});
 await trial('candidate own accessor on tail never executed',()=>{const s=data();let hits=0;Object.defineProperty(s.queue,1,{get(){hits++;return 'two'},configurable:true});const q=launch(candidate,s);assert.equal(hits,0);assert.equal(q(),false);assert.equal(hits,0)});
 await trial('predecessor tail accessor executed at capture -- mutant',()=>{const s=data();let hits=0;Object.defineProperty(s.queue,1,{get(){hits++;return 'two'},configurable:true});launch(previous,s);assert(hits>=1)});
 await trial('candidate own head accessor never executed',()=>{const s=data();let hits=0;Object.defineProperty(s.queue,0,{get(){hits++;return 'one'},configurable:true});const q=launch(candidate,s);assert.equal(q(),false);assert.equal(hits,0)});
 await trial('predecessor head getter executed -- mutant',()=>{const s=data();let hits=0;Object.defineProperty(s.queue,0,{get(){hits++;return 'one'},configurable:true});launch(previous,s);assert(hits>=1)});
 await trial('candidate throwing queue tail getter denied without triggering',()=>{const s=data();Object.defineProperty(s.queue,1,{get(){throw Error('unsafe getter')},configurable:true});assert.equal(launch(candidate,s)(),false)});
 await trial('candidate sparse queue denied without skipping hole',()=>{const s=data();delete s.queue[1];assert.equal(launch(candidate,s)(),false)});
 await trial('candidate non-string queue element denied',()=>{const s=data();s.queue[1]=null;assert.equal(launch(candidate,s)(),false)});
 await trial('candidate throwing descriptor proxy denied',()=>{const s=data();s.queue=new Proxy(s.queue,{getOwnPropertyDescriptor(){throw Error('trap')}});assert.equal(launch(candidate,s)(),false)});
 await trial('candidate custom iterator never called',()=>{const s=data();let n=0;s.queue[Symbol.iterator]=()=>{n++;throw Error('custom iterator')};assert.equal(launch(candidate,s)(),true);assert.equal(n,0)});
 await trial('candidate custom species never called',()=>{const s=data();let n=0;s.queue.constructor={get [Symbol.species](){n++;throw Error('custom species')}};assert.equal(launch(candidate,s)(),true);assert.equal(n,0)});
 await trial('predecessor custom species executed -- mutant',()=>{const s=data();let n=0;s.queue.constructor={get [Symbol.species](){n++;throw Error('custom species')}};assert.throws(()=>launch(previous,s),/custom species/);assert.equal(n,1)});
 await trial('candidate oversized queue bounded fail closed',()=>{const s=data();s.queue=Array(10001).fill('x');assert.equal(launch(candidate,s)(),false)});
 await trial('candidate accessor inserted after snapshot fails without invoking it',()=>{const s=data(),q=launch(candidate,s);let n=0;Object.defineProperty(s.queue,2,{get(){n++;return 'three'},configurable:true});assert.equal(q(),false);assert.equal(n,0)});
 await trial('candidate deleted tail after snapshot fails',()=>{const s=data(),q=launch(candidate,s);delete s.queue[2];assert.equal(q(),false)});
 await trial('candidate avoids canonical fence call on invalid queue',()=>{const s=data();let n=0;Object.defineProperty(s.queue,0,{get(){throw Error('not inspected')},configurable:true});const q=launch(candidate,s,()=>{n++;throw Error('canonical owner should not run')});assert.equal(n,0);assert.equal(q(),false)});
 assert.equal(cases.length,28);
 console.log(JSON.stringify({lane,total:cases.length,pass:cases.length,predecessorSHA256:sha(old),
 candidateSHA256:sha(modern),realSends:0,sourceNotInstalled:true,mutantsReproduced:3,cases}));
})().catch(e=>{console.error(e.stack||e);process.exitCode=1;});
