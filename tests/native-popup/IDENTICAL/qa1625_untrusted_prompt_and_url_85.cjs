'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),
 vm=require('node:vm'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../../..');
const newestGuard=require('../qa1628_source_dense_manifest.json');
const currentDisk=fs.readFileSync(path.join(root,'application/popup.js'),'utf8');
let source=currentDisk;
const manifest=require('../qa1625_source_boundary_manifest.json');
const sha=x=>crypto.createHash('sha256').update(x).digest('hex').toUpperCase();
assert.equal(sha(currentDisk),newestGuard.newPopupSHA256);
for(const {before,after} of [...newestGuard.replacements].reverse()){
 assert.equal(source.split(after).length-1,1,'QA1628 source restoration unique');
 source=source.replace(after,before);
}
assert.equal(sha(source),newestGuard.previousPopupSHA256);
assert.equal(sha(source),manifest.newPopupSHA256);
let previous=source;
for(const {before,after} of [...manifest.replacements].reverse()){
 assert.equal(previous.split(after).length-1,1,'QA1625 exact source delta');
 previous=previous.replace(after,before);
}
assert.equal(sha(previous),manifest.previousPopupSHA256);
function extract(text,name){
 const signature='function '+name+'(';
 const a=text.indexOf(signature);
 assert.ok(a>0,'exact source function '+name);
 const open=text.indexOf('{',a);
 assert.ok(open>a);
 let balance=0,end=-1;
 for(let i=open;i<text.length;i++){
  if(text[i]==='{')balance++;
  if(text[i]==='}')balance--;
  if(balance===0){end=i+1;break;}
 }
 assert.ok(end>open);
 return text.slice(a,end);
}
const required=['isSafePromptArray','originalSequence','resetEditableMessages',
 'postRunEditableMessages','chatTargetUrl'];
for(const f of required) assert.equal(source.split('function '+f+'(').length-1,1);
const strings=required.map(name=>extract(source,name));
let mockSequence={};
let sideEffect=0;
const context={URL,Object,Array,Number,
 validSavedSequence(name){
  if(typeof name==='string'&&Object.hasOwn(mockSequence,name))return mockSequence[name];
  return null;
 }};
vm.createContext(context);
vm.runInContext(strings.join('\n')+
 '\nglobalThis.api={isSafePromptArray,originalSequence,resetEditableMessages,postRunEditableMessages,chatTargetUrl};',context);
const api=context.api;
const normalize=x=>Array.isArray(x)?Array.from(x):x;
const cases=[];
function check(name,kind,input,expected,extra){
 let actual;
 if(kind==='validate')actual=api.isSafePromptArray(input);
 else if(kind==='origin')actual=normalize(api.originalSequence(input,extra));
 else if(kind==='reset')actual=normalize(api.resetEditableMessages(input));
 else if(kind==='post')actual=normalize(api.postRunEditableMessages(input));
 else if(kind==='url')actual=api.chatTargetUrl(input);
 else throw Error('unknown category');
 assert.deepEqual(actual,expected,name);
 cases.push({name,category:kind,passed:true});
}
const validate=[
 ['empty list',[],true],['one string',['hello'],true],
 ['two strings',['x','y'],true],['Unicode',['您好 🌍'],true],
 ['valid whitespace around message',[' x '],true],
 ['null',null,false],['missing',undefined,false],
 ['numeric list',[1],false],['mixed list',['x',7],false],
 ['false entry',[false],false],['null entry',[null],false],
 ['empty entry',[''],false],['whitespace entry',['  '],false],
 ['whitespace second entry',['ok',' \t '],false],
 ['nested list',[['hidden']],false],['object entry',[{text:'secret'}],false],
 ['string scalar','text',false],['number scalar',42,false],
 ['plain object',{0:'text',length:1},false],
 ['array containing undefined',[undefined],false],
 ['array containing NaN',[NaN],false]
];
for(const [name,input,expected] of validate)check(name,'validate',input,expected);
const origin=[
 ['source wins over repeat',{sourceSequence:['src'],repeatSequence:['repeat'],queue:['queue']},['src'],['fallback']],
 ['repeat when no source',{repeatSequence:['repeat'],queue:['queue']},['repeat'],['fallback']],
 ['queue when no source or repeat',{queue:['queue']},['queue'],['fallback']],
 ['fallback when no state',null,['fallback'],['fallback']],
 ['fallback when undefined state',undefined,['fallback'],['fallback']],
 ['fallback when scalar state',77,['fallback'],['fallback']],
 ['fallback when array state',['fake'],['fallback'],['fallback']],
 ['malformed numeric source without alternatives',{sourceSequence:[7]},[],[]],
 ['malformed mixed source without alternatives',{sourceSequence:['x',3]},[],[]],
 ['malformed source but safe repeat',{sourceSequence:[7],repeatSequence:['repeat']},['repeat'],[]],
 ['malformed repeat but safe queue',{repeatSequence:[false],queue:['queue']},['queue'],[]],
 ['malformed source and fallback',{sourceSequence:[null]},[],[null]],
 ['valid source never mutated',{sourceSequence:['trusted']},['trusted'],[]],
 ['whitespace-only source rejected',{sourceSequence:[' ']},[],[]],
 ['safe source including unicode',{sourceSequence:['很长的提示 🌍']},['很长的提示 🌍'],[]],
 ['empty source skips to repeat',{sourceSequence:[],repeatSequence:['next']},['next'],[]],
 ['empty fallback accepted',null,[],[]],
 ['invalid fallback object rejected',null,[],{evil:true}],
 ['source arrays containing empty string rejected',{sourceSequence:['a','']},[],[]]
];
for(const [name,state,expected,fallback] of origin)check(name,'origin',state,expected,fallback);
mockSequence={'saved':['saved'],bad:null};
const resets=[
 ['valid cached messages',{messages:['cached'],selectedSequence:'saved'},['cached']],
 ['empty cached messages preserves empty',{messages:[],selectedSequence:'saved'},[]],
 ['numeric cache uses validated selected',{messages:[13],selectedSequence:'saved'},['saved']],
 ['mixed cache uses validated selected',{messages:['safe',7],selectedSequence:'saved'},['saved']],
 ['empty string cache uses validated selected',{messages:[''],selectedSequence:'saved'},['saved']],
 ['missing cache uses validated selected',{selectedSequence:'saved'},['saved']],
 ['missing selected never synthesizes',{messages:[42],selectedSequence:'none'},[]],
 ['invalid selected never synthesizes',{messages:[42],selectedSequence:'bad'},[]],
 ['cached unicode',{messages:['您好'],selectedSequence:'saved'},['您好']]
];
for(const [name,input,expected] of resets)check(name,'reset',input,expected);
const post=[
 ['valid postrun cached', {messages:['draft']},['draft']],
 ['valid postrun empty', {messages:[]},[]],
 ['numeric after completion', {messages:[13]},[]],
 ['mixed after completion', {messages:['x',2]},[]],
 ['blank after completion', {messages:[' ']},[]],
 ['missing postrun cache',{},[]],
 ['null postrun cache',{messages:null},[]],
 ['object postrun cache',{messages:{text:'x'}},[]]
];
for(const [name,input,expected] of post)check(name,'post',input,expected);
const urls=[
 ['chat root','https://chatgpt.com','https://chatgpt.com/'],
 ['chat root query removed','https://chatgpt.com/?x=1','https://chatgpt.com/'],
 ['valid conversation','https://chatgpt.com/c/abcdef','https://chatgpt.com/c/abcdef'],
 ['valid conversation trailing slash','https://chatgpt.com/c/abcdef/','https://chatgpt.com/c/abcdef'],
 ['other hostname rejected','https://example.com/c/abcdef',null],
 ['evil host with embedded account','https://chatgpt.com@evil.example/c/abcdef',null],
 ['http rejected','http://chatgpt.com/c/abc',null],
 ['relative rejected','/c/abcdef',null],
 ['foreign path rejected','https://chatgpt.com/share/abcdef',null],
 ['numeric URL rejected',55,null],['null URL rejected',null,null],
 ['Boolean URL rejected',true,null],['array URL rejected',['https://chatgpt.com'],null],
 ['plain object rejected',{href:'https://chatgpt.com'},null],
 ['undefined URL rejected',undefined,null],
 ['empty URL rejected','',null]
];
for(const [name,input,expected] of urls)check(name,'url',input,expected);
const malicious={toString(){sideEffect++;throw Error('untrusted coercion');}};
check('malicious nonstring URL not coerced','url',malicious,null);
assert.equal(sideEffect,0);
check('mixed string object denied','validate',['trusted',{value:'unsafe'}],false);
check('mixed string null denied','validate',['trusted',null],false);
check('nested then text denied','validate',[['nested'],'text'],false);
check('undefined array slot denied','validate',[undefined],false);
check('empty queue with valid fallback','origin',{queue:[]},['fallback'],['fallback']);
check('invalid queue with valid fallback','origin',{queue:[12]},['fallback'],['fallback']);
mockSequence={'saved':['valid'],bad:null};
check('whitespace cache without safe selection','reset',
 {messages:['  '],selectedSequence:'bad'},[]);
check('Boolean postrun entry denied','post',{messages:['trusted',false]},[]);
check('subdomain suffix confusion denied','url','https://chatgpt.com.evil.test/c/a',null);
check('non-https URL protocol denied','url','ftp://chatgpt.com/',null);
const oldCode=extract(previous,'originalSequence');
const oldContext={Array,Object};
vm.createContext(oldContext);
vm.runInContext(oldCode+'\nglobalThis.oldOriginal=originalSequence;',oldContext);
const unsafe=normalize(oldContext.oldOriginal({sourceSequence:[42]},[]));
assert.deepEqual(unsafe,[42],'prior source improperly displayed numeric prompt');
const fixed=normalize(api.originalSequence({sourceSequence:[42]},[]));
assert.deepEqual(fixed,[],'candidate refuses numeric source');
assert.ok(cases.length>=80,cases.length);
console.log('QA1625_PROMPT_BOUNDARY_SOURCE_EXACT '+JSON.stringify({
 sourceSHA256:manifest.newPopupSHA256,
 priorSHA256:manifest.previousPopupSHA256,
 total:cases.length,passing:cases.length,failed:0,
 byCategory:Object.fromEntries(['validate','origin','reset','post','url'].map(k=>[
  k,cases.filter(x=>x.category===k).length])),
 priorUnsafeNumericSourceReproduced:true,
 candidateNumericSourceRefused:true,
 maliciousUrlCoercions:sideEffect,
 byteExactPreviousSourceReconstructed:true,
 authenticatedPhysicalSends:0,release:'BLOCKED'
}));
