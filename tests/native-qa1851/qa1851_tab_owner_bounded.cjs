'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const crypto = require('node:crypto');
const vm = require('node:vm');
const sourcePath = process.argv[2];
const outputPath = process.argv[3];
const expectedSource = 'E672B93511DB25800807A8C7233DCA7259235125F167B003B7550DF8C4817910';
const digest = value => crypto.createHash('sha256').update(value).digest('hex').toUpperCase();
const raw = fs.readFileSync(sourcePath);
assert.equal(digest(raw), expectedSource, 'SOURCE_IDENTITY_MISMATCH');
const source = raw.toString('utf8');
function slice(first,last) {
 const a=source.indexOf(first),b=source.indexOf(last,a+first.length);
 assert(a>=0 && b>a, 'MISSING_EXACT_SOURCE_FUNCTION');
 return source.slice(a,b);
}
const fragments = [
 slice('function normalizeChatTargetUrl(value) {','function normalizeSameOriginNavigationEvidence(value) {'),
 slice('async function withPageReadDeadline(', 'async function readAutomationTabWithDeadline('),
 slice('async function findTargetChatTab(', 'async function repairRecordedFirstSendTabBinding(')
];
const baselineCode = fragments.join('\n');
async function execute(code, state, tabResults) {
 const ctx = vm.createContext({
   URL, setTimeout, clearTimeout,
   chrome:{tabs:{query:async()=> {
     if(tabResults==='REJECT')throw new Error('READ_FAILED');
     return tabResults;
   }}}
 });
 vm.runInContext(code,ctx,{timeout:2000});
 const result=await ctx.findTargetChatTab(state);
 return result===null ? null : {id:result.id,url:result.url};
}
function normalize(value) {
 if(typeof value!=='string') return null;
 try {
  const url=new URL(value);
  if(url.origin!=='https://chatgpt.com')return null;
  let pathname=url.pathname||'/';
  if(pathname.length>1)pathname=pathname.replace(/\/+$/,'');
  if(pathname!=='/' && !/^(?:\/c\/[^/]+|\/uc\/[0-9a-fA-F-]{36})$/.test(pathname))return null;
  return url.origin+pathname;
 } catch{return null;}
}
function oracle(state,tabs){
 if(!state || !Number.isSafeInteger(state.tabId)||state.tabId<0)return null;
 const want=normalize(state.targetUrl);
 if(!want||want==='https://chatgpt.com/'||!Array.isArray(tabs))return null;
 for(const tab of tabs) {
  if(!tab || tab.id!==state.tabId || typeof tab.url!=='string' || !tab.url.startsWith('https://chatgpt.com/'))continue;
  const route=normalize(tab.url);
  if(!route||tab.incognito===true||Boolean(tab.pendingUrl)&&normalize(tab.pendingUrl)!==route)continue;
  if(route===want)return {id:tab.id,url:tab.url};
 }
 return null;
}
const route='https://chatgpt.com/c/known';
const other='https://chatgpt.com/c/other';
const own={id:77,url:route};
const foreign={id:102,url:route};
const baseline=[
 ['EXACT_ID_AND_ROUTE',{tabId:77,targetUrl:route},[foreign,own]],
 ['FOREIGN_ID_SAME_ROUTE',{tabId:77,targetUrl:route},[foreign]],
 ['FOREIGN_ONLY_AND_ANONYMOUS',{tabId:77,targetUrl:'https://chatgpt.com/'},[{id:77,url:'https://chatgpt.com/'},foreign]],
 ['SAME_ID_WRONG_ROUTE',{tabId:77,targetUrl:route},[{id:77,url:other}]],
 ['PENDING_NAVIGATION_DIFFERENT_ROUTE',{tabId:77,targetUrl:route},[{id:77,url:route,pendingUrl:other}]],
 ['PENDING_NAVIGATION_SAME_ROUTE',{tabId:77,targetUrl:route},[{id:77,url:route,pendingUrl:route}]],
 ['INCOGNITO_EXACT',{tabId:77,targetUrl:route},[{id:77,url:route,incognito:true}]],
 ['INVALID_TARGET_GPT',{tabId:77,targetUrl:'https://chatgpt.com/g/gpt'},[own]],
 ['INVALID_TARGET_FOREIGN',{tabId:77,targetUrl:'https://evil.example/c/known'},[own]],
 ['INVALID_TARGET_MISSING_ID',{targetUrl:route},[own]],
 ['INVALID_TARGET_NEGATIVE_ID',{tabId:-1,targetUrl:route},[own]],
 ['INVALID_TARGET_FRACTIONAL_ID',{tabId:77.1,targetUrl:route},[own]],
 ['MISSING_LIST',{tabId:77,targetUrl:route},null],
 ['THROWN_QUERY',{tabId:77,targetUrl:route},'REJECT'],
 ['STABLE_QUERY_IGNORES_FOREIGN',{tabId:77,targetUrl:route},[{id:101,url:route},{id:99,url:other}]],
 ['SAFE_URL_TRIM',{tabId:77,targetUrl:route+'/'},[{id:77,url:route+'/'}]],
 ['CROSS_ORIGIN_TAB',{tabId:77,targetUrl:route},[{id:77,url:'https://fake.example/c/known'}]]
];
const cases=[];
for(const [name,state,tabs] of baseline)cases.push({name,state,tabs});
let seed=20261219>>>0;
function rand(){seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;}
const targets=[route,other,'https://chatgpt.com/','https://chatgpt.com/settings','https://evil.example/c/known',route+'/?x=1'];
const ids=[77,102,78,-1,77.1,null];
for(let i=0;i<360;i++){
 const state={tabId:ids[Math.floor(rand()*ids.length)],targetUrl:targets[Math.floor(rand()*targets.length)]};
 const list=[];
 for(let j=0,n=Math.floor(rand()*4);j<n;j++){
  const tab={id:ids[Math.floor(rand()*ids.length)],url:targets[Math.floor(rand()*targets.length)]};
  if(rand()<0.2)tab.incognito=true;
  if(rand()<0.25)tab.pendingUrl=targets[Math.floor(rand()*targets.length)];
  list.push(tab);
 }
 cases.push({name:'SEEDED_'+i,state,tabs:list});
}
// Bounded exhaustive finite model: 7 persisted-ID states, 7 route forms,
// and every sequence of 0, 1 or 2 tabs drawn from 12 distinct tab variants.
// This is exhaustive ONLY over this declared finite model, not full formal verification.
const modelIds=[77,102,78,-1,77.1,null,undefined];
const modelTargets=[route,other,'https://chatgpt.com/','https://chatgpt.com/settings',
  'https://evil.example/c/known',route+'/',route+'/?x=1'];
const modelTabVariants=[
  null,{id:77,url:route},{id:102,url:route},{id:77,url:other},
  {id:102,url:other},{id:77,url:route,pendingUrl:other},
  {id:77,url:route,pendingUrl:route},{id:77,url:route,incognito:true},
  {id:77,url:'https://chatgpt.com/'},{id:77,url:'https://evil.example/c/known'},
  {id:78,url:route},{id:77,url:route+'?x=1'}
];
const inventories=[[]];
for(const a of modelTabVariants)inventories.push([a]);
for(const a of modelTabVariants)for(const b of modelTabVariants)inventories.push([a,b]);
let exhaustiveCount=0;
for(let i=0;i<modelIds.length;i++)for(let j=0;j<modelTargets.length;j++)
 for(let k=0;k<inventories.length;k++){
  cases.push({name:'FINITE_'+i+'_'+j+'_'+k,
   state:{tabId:modelIds[i],targetUrl:modelTargets[j]},
   tabs:inventories[k]});
  exhaustiveCount++;
 }

(async()=>{
 let positive=0,negative=0;
 for(const c of cases){
  const expected=oracle(c.state,c.tabs);
  const result=await execute(baselineCode,c.state,c.tabs);
  assert.deepEqual(result,expected,'SOURCE_VS_INDEPENDENT_ORACLE_'+c.name);
  if(result)positive++;else negative++;
 }
 const mutations=[
  ['BYPASS_EXACT_ID','tab.id === state.tabId &&','true &&'],
  ['ALLOW_ANONYMOUS_ROOT',"target === 'https://chatgpt.com/'","false"],
  ['ALLOW_INCOGNITO','tab?.incognito === true','false'],
  ['IGNORE_PENDING_NAVIGATION','return !tab?.pendingUrl ||','return true ||'],
  ['IGNORE_CANONICAL_TARGET','normalizeChatTargetUrl(tab.url) === target','true'],
  ['BYPASS_TAB_ID_SAFETY','!Number.isSafeInteger(state.tabId)','false'],
  ['ACCEPT_NEGATIVE_TAB_ID','state.tabId < 0','false']
 ];
 const killed=[];
 for(const [name,oldText,replacement] of mutations){
  const matches=baselineCode.split(oldText).length-1;
  assert.equal(matches,1,'MUTATION_ANCHOR_NOT_EXACT_'+name);
  const variant=baselineCode.replace(oldText,replacement);
  let witness=null;
  for(const c of cases){
   const expected=oracle(c.state,c.tabs);
   try {
    const actual=await execute(variant,c.state,c.tabs);
    if(JSON.stringify(actual)!==JSON.stringify(expected)){witness=c.name;break;}
   } catch(err){throw new Error('INVALID_OR_THROWING_MUTANT_'+name+': '+err);}
  }
  assert(witness,'CRITICAL_MUTANT_SURVIVED_'+name);
  killed.push({name,witness,mutantSHA256:digest(variant)});
 }
 const conflict={
  frozenOriginalExpectation:'EXACT_URL_FROM_FOREIGN_TAB_102_WHEN_STORED_ID_IS_77',
  actualSourceResult:'NULL',
  independentSafetyOracleResult:'NULL',
  classification:'FROZEN_ORACLE_CONFLICT_REQUIRES_INDEPENDENT_ADJUDICATION',
  approvedWaiver:false,originalG16CasePassed:false
 };
 const report={
  schema:'skipeon-qa1782-bounded-exhaustive-real-source-owner-model-v1',
  sourceSHA256:expectedSource,
  frozenFixturesUntouched:true,
  noBrowserOrExternalEffect:true,
  modelCases:cases.length,positive,negative,
  exhaustiveFiniteModelCases:exhaustiveCount,
  finiteModelCardinalities:{persistedIds:modelIds.length,targetUrls:modelTargets.length,tabVariants:modelTabVariants.length,tabInventories:inventories.length},
  fullFormalVerification:false,
  mutationScope:'SELECTED_CRITICAL_ONLY',completeMutationGate:'NOT_QUALIFIED',
  independentlyAdjudicatedEquivalentMutants:0,
  criticalMutants:mutations.length,killed:killed.length,mutants:killed,
  deterministicSeed:20261219,ownerInvariant:'EXACT_TAB_ID_AND_CANONICAL_ROUTE_NON_INCOGNITO_STABLE_NAVIGATION',
  conflict,
  sourceInstalled:false,qualifiedForFinalRelease:false
 };
 fs.writeFileSync(outputPath,JSON.stringify(report,null,2)+'\n',{flag:'wx'});
 console.log(JSON.stringify({report:outputPath,sourceSHA256:expectedSource,caseCount:cases.length,positive,negative,mutantsKilled:killed.length,frozenConflict:conflict,receiptSHA256:digest(fs.readFileSync(outputPath))}));
})().catch(err=>{console.error(err.stack);process.exitCode=1;});
