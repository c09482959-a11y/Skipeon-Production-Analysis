'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const path=require('node:path');
const {createHash}=require('node:crypto');

const source=fs.readFileSync(path.join(__dirname,'..','..','application','background.js'),'utf8');
const hash=text=>createHash('sha256').update(text,'utf8').digest('hex').toUpperCase();
assert.equal(hash(source),'DC90C9D40DAF782C53F93C2862461893F47D28B5CE479A16F2F933ED1AF1C0D0','candidate source SHA must match');
function extract(start){
 const i=source.indexOf(start),e=source.indexOf('\n}\n',i)+2;
 assert.ok(i>0&&e>i,start);
 return source.slice(i,e);
}
const normalization=extract('function normalizeChatTargetUrl(');
const stableRoute=extract('function stableChatTabRoute(');
const original=extract('async function findTargetChatTab(');
assert.match(original,/tab\.id === state\.tabId/,'exact physical tab ID required');
assert.match(original,/target === 'https:\/\/chatgpt\.com\/'/,'anonymous destination must be rejected');
const known='https://chatgpt.com/c/source-exact';
const tab=(id=33,url=known,extra={})=>({id,url,...extra});
const originalCases=[
 ['owned exact tab and route', {tabs:[tab()]},33],
 ['duplicate URL chooses exactly original id', {tabs:[tab(44),tab(33)]},33],
 ['same URL different tab ID never substitutes', {tabs:[tab(44)]},null],
 ['same tab ID different conversation never substitutes', {tabs:[tab(33,'https://chatgpt.com/c/other')]},null],
 ['same ID non ChatGPT domain rejected', {tabs:[tab(33,'https://example.com/c/source-exact')]},null],
 ['same ID route with harmless query hash normalized', {tabs:[tab(33,known+'?view=0#x')]},33],
 ['same tab ID pending navigation away rejected', {tabs:[tab(33,known,{pendingUrl:'https://example.com/'})]},null],
 ['same tab ID identical pending route accepted', {tabs:[tab(33,known,{pendingUrl:known+'#h'})]},33],
 ['same tab incognito rejected', {tabs:[tab(33,known,{incognito:true})]},null],
 ['anonymous root target cannot authorize even exact tab', {state:{targetUrl:'https://chatgpt.com/'},tabs:[tab(33,'https://chatgpt.com/')]},null],
 ['share URL rejected before inventory', {state:{targetUrl:'https://chatgpt.com/share/abc'},tabs:[tab(33,'https://chatgpt.com/share/abc')]},null],
 ['other origin rejected before inventory', {state:{targetUrl:'https://example.com/c/source-exact'},tabs:[tab()]},null],
 ['missing physical tab ID rejected before inventory', {state:{tabId:undefined},tabs:[tab()]},null],
 ['string physical tab ID rejected before inventory', {state:{tabId:'33'},tabs:[tab()]},null],
 ['negative physical tab ID rejected before inventory', {state:{tabId:-1},tabs:[tab()]},null],
 ['page query deadline failure refuses adoption', {tabs:[tab()],timeout:true},null],
 ['non-array Chrome inventory refuses adoption', {tabs:{id:33,url:known}},null],
 ['Chrome inventory rejection refuses adoption', {queryThrows:true},null]
];
async function evaluate(sourceFn,scenario){
 const state={status:'RUNNING',phase:'READY',tabId:33,targetUrl:known,...(scenario.state||{})};
 let queries=0,creates=0,sends=0;
 const context=vm.createContext({
  URL,
  chrome:{tabs:{
   query:async()=>{queries++;if(scenario.queryThrows)throw Error('CHROME_QUERY_FAILED');return scenario.tabs??[];},
   create:async()=>{creates++;throw Error('NEVER_CREATE_FOR_BINDING');}
  },scripting:{executeScript:async()=>{sends++;throw Error('NEVER_SEND_FOR_BINDING');}}},
  withPageReadDeadline:async promise=>{
   if(scenario.timeout)throw Error('PAGE_READ_DEADLINE_EXCEEDED');
   return await promise;
  }
 });
 vm.runInContext(normalization+'\n'+stableRoute+'\n'+sourceFn+'\nglobalThis.findTargetChatTabExact=findTargetChatTab;',context);
 const returned=await context.findTargetChatTabExact(state);
 assert.equal(creates,0,'no tab Create permitted');
 assert.equal(sends,0,'no browser scripting or Send permitted');
 return {id:returned?.id??null,queries};
}
(async()=>{
 const outcomes=[];
 for(const [name,scenario,expected] of originalCases){
  const observed=await evaluate(original,scenario);
  assert.equal(observed.id,expected,name);
  const invalid=!!(scenario.state && (scenario.state.tabId===undefined || typeof scenario.state.tabId==='string' || scenario.state.tabId<0 ||
   scenario.state.targetUrl==='https://chatgpt.com/' || scenario.state.targetUrl?.includes('share/') || scenario.state.targetUrl?.startsWith('https://example.com/')));
  if(invalid)assert.equal(observed.queries,0,'unowned targets must not trigger inventory '+name);
  outcomes.push({name,expected,observed:observed.id});
 }
 // Security mutants change only the exact extracted implementation. They must
 // fail these unchanged controls; a weak URL-only adoption is not an improvement.
 const idMutant=original.replace('tab.id === state.tabId &&','true &&');
 assert.notEqual(idMutant,original);
 let killedId=false;
 try{const v=await evaluate(idMutant,{tabs:[tab(44)]});assert.equal(v.id,null);}
 catch(e){if(e?.code==='ERR_ASSERTION')killedId=true;else throw e;}
 assert.equal(killedId,true,'unsafe URL-only tab-id mutant must die');
 const rootMutant=original.replace("target === 'https://chatgpt.com/'","false");
 assert.notEqual(rootMutant,original);
 let killedRoot=false;
 try{const v=await evaluate(rootMutant,{state:{targetUrl:'https://chatgpt.com/'},tabs:[tab(33,'https://chatgpt.com/')]});assert.equal(v.id,null);}
 catch(e){if(e?.code==='ERR_ASSERTION')killedRoot=true;else throw e;}
 assert.equal(killedRoot,true,'unsafe anonymous root rebind mutant must die');
 assert.equal(outcomes.length,18);
 console.log(JSON.stringify({schema:'skipeon-production-g16-exact-tab-binding-18-real-source-2-mutants-v1',
 sourceSHA256:hash(source),exactTargetFunctionSHA256:hash(original),
 casesPassed:18,mutantsKilled:2,positiveCases:4,negativeCases:14,
 allOriginalG16CasesStillMandatory:true,physicalSends:0,productionWrites:0,releaseAuthority:false,cases:outcomes}));
})().catch(error=>{console.error(error?.stack||error);process.exitCode=1});
