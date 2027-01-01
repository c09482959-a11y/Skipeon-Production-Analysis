'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const bytes=fs.readFileSync(process.argv[2]);
const src=bytes.toString('utf8').replace(/\r\n/g,'\n');
const start=src.indexOf('async function commitSubmissionAcknowledgment(');
const end=src.indexOf('\n}',start);
assert.ok(start>0&&end>start);
const native=src.slice(start,end+2);
let getterCalls=0;
const key='fresh-user-turn';
function plain(){return {submitted:true,userTurnKey:key,userCount:2,busy:false}}
const cases=[
 ['plain',()=>plain(),true],
 ['frozen',()=>Object.freeze(plain()),true],
 ['null_prototype',()=>Object.assign(Object.create(null),plain()),true],
 ['old_turn',()=>({...plain(),userTurnKey:'old-user-turn'}),false],
 ['missing_key',()=>({submitted:true}),false],
 ['inherited_submitted',()=>Object.assign(Object.create({submitted:true}),{userTurnKey:key}),false],
 ['inherited_key',()=>Object.assign(Object.create({userTurnKey:key}),{submitted:true}),false],
 ['submitted_getter',()=>Object.defineProperty({userTurnKey:key},'submitted',{get(){getterCalls++;return true}}),false],
 ['key_getter',()=>Object.defineProperty({submitted:true},'userTurnKey',{get(){getterCalls++;return key}}),false],
 ['descriptor_throw',()=>new Proxy(plain(),{getOwnPropertyDescriptor(){throw Error('invalid evidence')}}),false],
 ['false_submitted',()=>({...plain(),submitted:false}),false],
 ['fallback_key',()=>({...plain(),userTurnKey:'fallback-turn-1'}),false]
];
async function check(make,text=native){
 let writes=0;
 const state={status:'RUNNING',phase:'SUBMITTING',runEpoch:'owner',tabId:7,targetUrl:'https://chatgpt.com/c/test',queue:['synthetic prompt'],currentMessage:'synthetic prompt',sendAttempt:1,submissionClickLatchedAt:Date.now()-1000,userTurnKeysBefore:['old-user-turn'],submittedUserTurnCommitted:false,submittedUserTurnKey:null};
 const ctx=vm.createContext({Date,Number,Array,Object,Set,Boolean,recoveryOwnerFence:()=>()=>true,exactReadyPostwriteOwner:async()=>true,persistState:async()=>{writes++;return true},appendSendPipelineStages:()=>{},recordDevelopmentTurnEvent:()=>{}});
 vm.runInContext(text,ctx);
 let accepted=false,error=null;
 try {accepted=await ctx.commitSubmissionAcknowledgment(state,make())}catch(e){error=String(e)}
 return {accepted,writes,error,phase:state.phase,acceptedKey:state.submittedUserTurnKey};
}
(async()=>{
 const results=[];
 for(const [name,make,expected] of cases){const r=await check(make);results.push({name,expected,...r,pass:r.accepted===expected&&r.writes===(expected?1:0)&&!r.error&&r.acceptedKey===(expected?key:null)})}
 const passed=results.filter(r=>r.pass).length;
 console.log(JSON.stringify({sha256:crypto.createHash('sha256').update(bytes).digest('hex').toUpperCase(),passed,total:results.length,getterCalls,results}));
 if(passed!==results.length||getterCalls!==0)process.exitCode=1;
})().catch(e=>{console.error(e);process.exitCode=2});