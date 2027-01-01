'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const sourcePath=path.join(__dirname,'background.js');
const raw=fs.readFileSync(sourcePath);
const expected='6F0A0EE8DB940A8011F8ADD8ED256B46F33BC4DAD4A79C35BED7DC0104F877F9';
assert.equal(crypto.createHash('sha256').update(raw).digest('hex').toUpperCase(),expected);
const source=raw.toString('utf8').replace(/\r\n/g,'\n');
function between(first,last){const a=source.indexOf(first),b=source.indexOf(last,a+first.length);assert.ok(a>=0&&b>a,first);return source.slice(a,b);}
const helper=between('function normalizeChatTargetUrl(', '// Only the original locked ChatGPT conversation')
 +between('function stableChatTabRoute(', '/** @param {string | null | undefined} value @returns {string | null} */')
 +between('async function withPageReadDeadline(', '// One bounded read owner');
const native=between('async function findTargetChatTab(', '// Restore the exact new chat created by this run');
const known='https://chatgpt.com/c/known',other='https://chatgpt.com/c/other';
const tab=(id=102,url=known,more={})=>({id,windowId:8,status:'complete',incognito:false,url,...more});
function build(extra={},nativeBody=native){
 let queried=0,created=0,sent=0;
 const chrome={tabs:{
   query:async()=>{queried++;if(extra.queryError)throw Error('INVENTORY_FAILURE');return extra.inventory===undefined?[tab()]:extra.inventory;},
   create:async()=>{created++;throw Error('NO_TAB_CREATE_AUTHORIZED');}
 }};
 const ctx=vm.createContext({URL,Promise,setTimeout,clearTimeout,chrome});
 vm.runInContext(helper+nativeBody,ctx);
 return {ctx,counts:()=>({queried,created,sent})};
}
async function evaluate(name,state,inventory,expectedId=null,opts={}){
 const {ctx,counts}=build({inventory,...opts},opts.native||native);
 const returned=await ctx.findTargetChatTab(state);
 const got=returned?.id??null;
 assert.equal(got,expectedId,'UNSAFE_TAB_ADOPTION_'+name);
 assert.equal(counts().created,0,'TAB_CREATED_'+name);
 assert.equal(counts().sent,0,'PHYSICAL_SEND_'+name);
 return counts();
}
(async()=>{
 const positive=[
 ['named_owned', {tabId:102,targetUrl:known},[tab()],102],
 ['owned_with_hash_query',{tabId:102,targetUrl:known},[tab(102,known+'?foo=bar#anchor')],102],
 ['correct_among_foreign_duplicates',{tabId:102,targetUrl:known},[tab(7,known),tab(102,known),tab(13,known)],102],
 ['pending_equivalent_path',{tabId:102,targetUrl:known},[tab(102,known,{pendingUrl:known+'?draft=1'})],102]
 ];
 const negatives=[
 ['anonymous_root',{tabId:99,targetUrl:'https://chatgpt.com/'},[tab(99,'https://chatgpt.com/')]],
 ['same_url_different_id',{tabId:77,targetUrl:known},[tab(102,known)]],
 ['foreign_account_same_url',{tabId:77,targetUrl:known},[tab(4,other),tab(102,known)]],
 ['same_id_other_conversation',{tabId:102,targetUrl:known},[tab(102,other)]],
 ['same_id_anonymous_root',{tabId:102,targetUrl:known},[tab(102,'https://chatgpt.com/')]],
 ['same_id_settings_page',{tabId:102,targetUrl:known},[tab(102,'https://chatgpt.com/settings')]],
 ['same_id_foreign_origin',{tabId:102,targetUrl:known},[tab(102,'https://evil.example/c/known')]],
 ['incognito_owned_id',{tabId:102,targetUrl:known},[tab(102,known,{incognito:true})]],
 ['pending_other_chat',{tabId:102,targetUrl:known},[tab(102,known,{pendingUrl:other})]],
 ['pending_settings',{tabId:102,targetUrl:known},[tab(102,known,{pendingUrl:'https://chatgpt.com/settings'})]],
 ['invalid_owner_id_zero_negative',{tabId:-1,targetUrl:known},[tab(-1,known)]],
 ['invalid_owner_id_string',{tabId:'102',targetUrl:known},[tab(102,known)]],
 ['missing_owner_id',{targetUrl:known},[tab(102,known)]],
 ['missing_owner_route',{tabId:102},[tab(102,known)]],
 ['invalid_owner_route',{tabId:102,targetUrl:'https://chatgpt.com/share/whatever'},[tab(102,known)]],
 ['no_tabs',{tabId:102,targetUrl:known},[]],
 ['wrong_query_shape',{tabId:102,targetUrl:known},{foo:tab()}],
 ['query_rejection',{tabId:102,targetUrl:known},[],{queryError:true}]
 ];
 for(const x of positive)await evaluate(x[0],x[1],x[2],x[3]);
 for(const x of negatives)await evaluate(x[0],x[1],x[2],null,x[3]||{});
 const mutants=[
 ['adopt_matching_url_without_owner_id',"tab.id === state.tabId","true",negatives[1]],
 ['adopt_anonymous_root',"target === 'https://chatgpt.com/'","false",negatives[0]],
 ['ignore_pending_navigation',"stableChatTabRoute(tab)","true",negatives[8]],
 ['ignore_exact_canonical_route',"normalizeChatTargetUrl(tab.url) === target","true",negatives[3]]
 ];
 let critical=0;
 for(const [name,needle,replacement,witness] of mutants){
  assert.equal(native.split(needle).length,2,'NONUNIQUE_MUTATION_'+name);
  const mutant=native.replace(needle,replacement);
  const {ctx,counts}=build({inventory:witness[2]},mutant);
  const illegal=await ctx.findTargetChatTab(witness[1]);
  assert.ok(illegal && illegal.id!==null,'MUTATION_NOT_DETECTED_'+name);
  assert.equal(counts().created,0);
  critical++;
 }
 console.log(JSON.stringify({schema:'skipeon-v7o9c-native-exact-source-tab-inventory-4-positive-18-negative-4-mutant-v1',
 sourceSHA256:expected,positives:positive.length,negatives:negatives.length,
 criticalMutantsDetected:critical,allOriginalAssertionsWaived:0,
 physicalSends:0,createdTabs:0,releaseAuthority:false,allPassed:true}));
})().catch(e=>{console.error(e.stack||String(e));process.exitCode=1;});
