'use strict';
const fs=require('node:fs'),crypto=require('node:crypto'),vm=require('node:vm'),assert=require('node:assert/strict');
const src=process.argv[2],out=process.argv[3],bytes=fs.readFileSync(src);
const sha=x=>crypto.createHash('sha256').update(x).digest('hex').toUpperCase();
assert.equal(sha(bytes),'64CE833B1D6AADACFA161F774B0B308086FA26D75199692BA5D3E92DEB1448AA');
const text=bytes.toString('utf8').replace(/\r\n/g,'\n');
function slice(a,b){const i=text.indexOf(a),j=text.indexOf(b,i+a.length);
 assert(i>=0&&j>i,'MISSING_SOURCE_ANCHOR '+a);return text.slice(i,j);}
const rollover=slice('function rolloverSafeReady(','// No successful response can be manufactured');
const exact=slice('function exactRenderedUserTextMatches(','// Only a negative classification');
const sourceCode=rollover+'\n'+exact;
function actual(s,i,p,r,program=sourceCode){
 const ctx=vm.createContext({});
 vm.runInContext(program,ctx,{timeout:2500});
 return {rollover:state=>ctx.rolloverSafeReady(state),match:(snapshot,index,expected,receipt)=>ctx.exactRenderedUserTextMatches(snapshot,index,expected,receipt)};
}
const api=actual();
function rolloutOracle(s){return Boolean(s&&s.status==='RUNNING'&&s.phase==='READY'&&
 Array.isArray(s.queue)&&!s.currentMessage&&!s.submissionClickLatchedAt&&
 !s.submittedUserTurnCommitted&&!s.submittedUserTurnKey);}
function renderOracle(o,i,expected,receipt){
 if(!o||!Number.isSafeInteger(i)||i<0||typeof expected!=='string'||expected.length===0)return false;
 const variants=Array.isArray(o.userExactTextVariants)?o.userExactTextVariants[i]:null;
 if(Array.isArray(variants)){
  if(variants.some(v=>typeof v==='string'&&v===expected))return true;
  const isCleanTrim=expected.length>=2&&expected.at(-1)==='\n'&&
   !['\n','\r'].includes(expected.at(-2));
  return Boolean(receipt&&receipt.renderTransform==='TRAILING_LF_OMITTED_V1'&&
   isCleanTrim&&o.href===receipt.target&&Array.isArray(o.userTurnStableKeys)&&
   o.userTurnStableKeys[i]===receipt.key&&o.latestUserTurnKey===receipt.key&&
   Array.isArray(o.userStrictRenderText)&&o.userStrictRenderText[i]===expected.slice(0,-1)&&
   variants.some(v=>v===expected.slice(0,-1)));
 }
 const legacy=Array.isArray(o.userTexts)?o.userTexts[i]:null;
 return typeof legacy==='string'&&legacy===expected;
}
let rng=0x18240011;const rand=()=>((rng=(Math.imul(rng,1664525)+1013904223)>>>0)/4294967296);
const pick=a=>a[Math.floor(rand()*a.length)];
const validReady={status:'RUNNING',phase:'READY',queue:['synthetic'],currentMessage:null,
 submissionClickLatchedAt:null,submittedUserTurnCommitted:false,submittedUserTurnKey:null};
const cases=[];
function submit(name,state,o,i,p,r){cases.push({name,state,o,i,p,r});}
submit('READY_CLEAN',structuredClone(validReady),null,0,'x',null);
for(const [key,value] of [['status','STOPPED'],['phase','WAITING'],['queue',null],
 ['currentMessage','pending'],['submissionClickLatchedAt',1234],
 ['submittedUserTurnCommitted',true],['submittedUserTurnKey','turn1']]){
 const x=structuredClone(validReady);x[key]=value;submit('BLOCK_'+key,x,null,0,'x',null);
}
const proof={href:'https://chatgpt.com/c/owner',userTurnStableKeys:['turn-A'],latestUserTurnKey:'turn-A',
 userStrictRenderText:['Text'],userExactTextVariants:[['Text']],userTexts:['Text']};
submit('RAW_EXACT',structuredClone(validReady),structuredClone(proof),0,'Text',null);
submit('RAW_DIFFERENT_SPACES',structuredClone(validReady),{...structuredClone(proof),userExactTextVariants:[['Text  with double spaces']]},0,'Text with double spaces',null);
submit('RAW_NO_FALLBACK',structuredClone(validReady),{...structuredClone(proof),userExactTextVariants:[[]],userTexts:['Text']},0,'Text',null);
submit('RAW_MISMATCH',structuredClone(validReady),
 {...structuredClone(proof),userExactTextVariants:[['Different text']]},0,'Text',null);
submit('TRAILING_LF_WRONG_URL',structuredClone(validReady),
 {...structuredClone(proof),href:'https://chatgpt.com/c/foreign'},0,'Text\n',
 {target:proof.href,key:'turn-A',renderTransform:'TRAILING_LF_OMITTED_V1'});
submit('TRAILING_LF_WRONG_STABLE_KEY',structuredClone(validReady),
 {...structuredClone(proof),userTurnStableKeys:['turn-B']},0,'Text\n',
 {target:proof.href,key:'turn-A',renderTransform:'TRAILING_LF_OMITTED_V1'});
submit('TRAILING_LF_WRONG_LATEST_KEY',structuredClone(validReady),
 {...structuredClone(proof),latestUserTurnKey:'turn-B'},0,'Text\n',
 {target:proof.href,key:'turn-A',renderTransform:'TRAILING_LF_OMITTED_V1'});
submit('TRAILING_LF_WRONG_STRICT_RENDER',structuredClone(validReady),
 {...structuredClone(proof),userStrictRenderText:['TextX']},0,'Text\n',
 {target:proof.href,key:'turn-A',renderTransform:'TRAILING_LF_OMITTED_V1'});
submit('TRAILING_LF_WRONG_RAW_VARIANT',structuredClone(validReady),
 {...structuredClone(proof),userExactTextVariants:[['TextX']]},0,'Text\n',
 {target:proof.href,key:'turn-A',renderTransform:'TRAILING_LF_OMITTED_V1'});
submit('TRAILING_LF_CRLF',structuredClone(validReady),
 {...structuredClone(proof),userStrictRenderText:['Text\r'],userExactTextVariants:[['Text\r']]},0,'Text\r\n',
 {target:proof.href,key:'turn-A',renderTransform:'TRAILING_LF_OMITTED_V1'});
submit('LEGACY_EXACT',structuredClone(validReady),{userTexts:['Text']},0,'Text',null);
submit('TRAILING_LF_ATTESTED',structuredClone(validReady),structuredClone(proof),0,'Text\n',{target:proof.href,key:'turn-A',renderTransform:'TRAILING_LF_OMITTED_V1'});
for(let i=0;i<9000;i++){
 const state=rand()<0.05?null:{status:pick(['RUNNING','STOPPED','PAUSED','READY']),
 phase:pick(['READY','SUBMITTING','WAITING','STOPPED']),queue:pick([null,[],['a'],0]),
 currentMessage:pick([null,undefined,'x',false]),submissionClickLatchedAt:pick([null,0,12,false]),
 submittedUserTurnCommitted:pick([false,true,null]),submittedUserTurnKey:pick([null,'turn-A',0])};
 const p=pick(['Text','Text\n','Text  ','Text\r\n','A','A\n','  A','','X\u00a0Y','中文']);
 const raw=pick([p,p.slice(0,-1),p+' ',null,25]);
 const snapshot=rand()<0.07?null:{
 href:pick([proof.href,'https://chatgpt.com/c/foreign']),
 userExactTextVariants:pick([undefined,[[raw]],[[]],[[raw,25]],[],null,[p]]),
 userTexts:pick([[p],[raw],[],null]),
 userTurnStableKeys:pick([['turn-A'],['turn-B'],[],null]),
 latestUserTurnKey:pick(['turn-A','turn-B',null]),
 userStrictRenderText:pick([[p.slice(0,-1)],['foreign'],null])
 };
 const receipt=rand()<0.45?null:{target:pick([proof.href,'https://chatgpt.com/c/foreign']),
 key:pick(['turn-A','turn-B',null]),renderTransform:pick(['TRAILING_LF_OMITTED_V1','OTHER',undefined])};
 submit('SEEDED_'+i,state,snapshot,pick([0,1,-1,Number.NaN,0.5]),p,receipt);
}
let failures=[],passes=0;
for(const test of cases){
 let got;
 try{got={rollover:api.rollover(test.state),render:api.match(test.o,test.i,test.p,test.r)};}
 catch(e){failures.push({name:test.name,error:String(e)});continue;}
 const expected={rollover:rolloutOracle(test.state),render:renderOracle(test.o,test.i,test.p,test.r)};
 if(got.rollover!==expected.rollover||got.render!==expected.render)
  failures.push({name:test.name,got,expected});
 else passes++;
}
assert.equal(failures.length,0,JSON.stringify(failures.slice(0,7)));
const mutations=[
 ['RELAX_STATUS',"state.status === 'RUNNING'","true",'BLOCK_status','rollover'],
 ['RELAX_PHASE',"state.phase === 'READY'","true",'BLOCK_phase','rollover'],
 ['RELAX_QUEUE',"Array.isArray(state.queue)","true",'BLOCK_queue','rollover'],
 ['RELAX_MESSAGE',"!state.currentMessage","true",'BLOCK_currentMessage','rollover'],
 ['RELAX_CLICK',"!state.submissionClickLatchedAt","true",'BLOCK_submissionClickLatchedAt','rollover'],
 ['RELAX_COMMITTED',"!state.submittedUserTurnCommitted","true",'BLOCK_submittedUserTurnCommitted','rollover'],
 ['RELAX_USERKEY',"!state.submittedUserTurnKey","true",'BLOCK_submittedUserTurnKey','rollover'],
 ['RELAX_RENDER_RAW',"value===expected","true",'RAW_MISMATCH','render'],
 ['RELAX_RECEIPT_TARGET',"snapshot.href===receipt.target","true",'TRAILING_LF_WRONG_URL','render'],
 ['RELAX_RECEIPT_STABLE_KEY',"snapshot.userTurnStableKeys[index]===receipt.key","true",'TRAILING_LF_WRONG_STABLE_KEY','render'],
 ['RELAX_RECEIPT_LATEST_KEY',"snapshot.latestUserTurnKey===receipt.key","true",'TRAILING_LF_WRONG_LATEST_KEY','render'],
 ['RELAX_RECEIPT_RENDER_TEXT',"snapshot.userStrictRenderText[index]===expected.slice(0,-1)","true",'TRAILING_LF_WRONG_STRICT_RENDER','render'],
 ['RELAX_RECEIPT_RAW_VARIANT',"variants.includes(expected.slice(0,-1))","true",'TRAILING_LF_WRONG_RAW_VARIANT','render'],
 ['RELAX_TRAILING_LF_PATTERN',"/[^\\r\\n]\\n$(?![\\s\\S])/.test(expected)","true",'TRAILING_LF_CRLF','render']
];
const killed=[],unresolved=[];
for(const [name,from,to,witness,field] of mutations){
 const count=sourceCode.split(from).length-1;
 assert.equal(count,1,'AMBIGUOUS_MUTATION_SITE '+name+' '+count);
 const mutant=sourceCode.replace(from,to);
 const t=cases.find(x=>x.name===witness);
 const f=actual(null,null,null,null,mutant);
 const expected=field==='rollover'?rolloutOracle(t.state):renderOracle(t.o,t.i,t.p,t.r);
 const got=field==='rollover'?f.rollover(t.state):f.match(t.o,t.i,t.p,t.r);
 (got===expected?unresolved:killed).push({name,witness,sha256:sha(mutant)});
}
const result={schema:'qa1824-actual-source-extracted-render-rollover-property-fuzz-v1',
sourceSHA256:sha(bytes),fragmentSHA256:sha(sourceCode),
seed:'0x18240011',generated:9000,boundaries:cases.length-9000,
total:cases.length,passed:passes,failures:[],selectedMutants:mutations.length,
selectedMutantsKilled:killed.length,killed,unresolved,
sourceModified:false,liveChromeAccessed:false,
fuzzEngine:'deterministic independent contract model; not coverage-guided instrumentation',
completePropertyTargetInventory:false,formalVerification:false,release:'BLOCKED'};
fs.writeFileSync(out,JSON.stringify(result,null,2)+'\n',{flag:'wx'});
console.log(JSON.stringify({cases:cases.length,passed:passes,selectedMutantsKilled:killed.length,unresolved}));
if(unresolved.length)process.exitCode=5;
