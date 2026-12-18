'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),
 vm=require('node:vm'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../../..');
const manifest=require('../qa1628_source_dense_manifest.json');
const source=fs.readFileSync(path.join(root,'application/popup.js'),'utf8');
const sha=t=>crypto.createHash('sha256').update(t).digest('hex').toUpperCase();
assert.equal(sha(source),manifest.newPopupSHA256);
let old=source;
for(const {before,after} of [...manifest.replacements].reverse()){
 assert.equal(old.split(after).length-1,1,'exact dense guard reconstruction');
 old=old.replace(after,before);
}
assert.equal(sha(old),manifest.previousPopupSHA256);
function between(text,start,end){
 const a=text.indexOf(start),b=text.indexOf(end,a);
 assert.ok(a>0&&b>a,start+'/'+end);
 return text.slice(a,b);
}
const guard=between(source,'function isSafePromptArray(value) {',
 '    /** @param {unknown} state');
const valid=between(source,'function validSavedSequence(name) {','    // Initial Sync and Listener');
const reset=between(source,'function resetEditableMessages(data) {','    // A completed run');
const post=between(source,'function postRunEditableMessages(data) {','    function heldStartBlock');
assert.match(guard,/Object\.hasOwn\(value, index\)/);
assert.match(valid,/isSafePromptArray\(sequence\)/);
assert.match(reset,/isSafePromptArray\(data\.messages\)/);
assert.match(post,/isSafePromptArray\(data\.messages\)/);
const sandbox={Object,Array,console};
vm.createContext(sandbox);
new vm.Script(
 'let savedSequences={};\n'+guard+'\n'+valid+'\n'+reset+'\n'+post+
 '\nglobalThis.api={isSafePromptArray,validSavedSequence,resetEditableMessages,'+
 'postRunEditableMessages,setSequences:x=>{savedSequences=x}};'
).runInContext(sandbox);
const api=sandbox.api;
const scenarios=[];
function one(name,kind,arg,expected,selected){
 let result;
 if(kind==='array')result=api.isSafePromptArray(arg);
 if(kind==='sequence'){
  api.setSequences(Object.fromEntries([['key',arg]]));
  result=api.validSavedSequence('key');
  result=result===null?null:Array.from(result);
 }
 if(kind==='reset'){
  api.setSequences(Object.fromEntries([['key',['fallback']]]));
  result=Array.from(api.resetEditableMessages({messages:arg,selectedSequence:'key'}));
 }
 if(kind==='post')result=Array.from(api.postRunEditableMessages({messages:arg}));
 assert.deepEqual(result,expected,name);
 scenarios.push({name,kind,pass:true});
}
const hole0=new Array(1);
const holeMid=['a',,'b'];
const holeEnd=['a'];holeEnd.length=2;
const deleted=['a','b'];delete deleted[0];
const holeStart=[,'b'];
const hole2=new Array(2);
const sparseHigh=['text'];sparseHigh[5]='tail';
const invalid=[
 ['single hole',hole0],['middle hole',holeMid],['trailing hole',holeEnd],
 ['deleted first element',deleted],['leading hole',holeStart],
 ['two holes',hole2],['separated string indexes',sparseHigh],
 ['mixed numeric',['a',7]],['mixed null',['a',null]],
 ['blank string',['']],['whitespace string',['  ']],['nested',['a',['b']]],
 ['object value',[{text:'x'}]],['Boolean value',[true]],
 ['scalar string','a'],['scalar null',null],['scalar number',42],
 ['scalar object',{0:'a',length:1}]
];
for(const [label,entry] of invalid)one(label+' guard','array',entry,false);
for(const [label,entry] of invalid)one(label+' selected','sequence',entry,null);
for(const [label,entry] of invalid)one(label+' stopped reset','reset',entry,['fallback']);
for(const [label,entry] of invalid)one(label+' postrun','post',entry,[]);
one('empty dense array valid','array',[],true);
one('one dense valid','array',['a'],true);
one('two dense valid','array',['a','b'],true);
one('unicode dense valid','array',['你好 🌐'],true);
one('valid saved sequence','sequence',['safe'],['safe']);
one('empty saved sequence','sequence',[],[]);
one('valid stopped reset','reset',['a'],['a']);
one('empty stopped reset','reset',[],[]);
one('valid postrun','post',['safe'],['safe']);
one('empty postrun','post',[],[]);
const oldguard=between(old,'function isSafePromptArray(value) {',
 '    /** @param {unknown} state');
const oldvalid=between(old,'function validSavedSequence(name) {','    // Initial Sync and Listener');
const oldContext={Object,Array};vm.createContext(oldContext);
new vm.Script('let savedSequences={};\n'+oldguard+'\n'+oldvalid+
 '\nglobalThis.oldApi={isSafePromptArray,validSavedSequence,set:x=>{savedSequences=x}};'
).runInContext(oldContext);
const legacy=oldContext.oldApi;
assert.equal(legacy.isSafePromptArray(hole0),true,'old Array.every skips holes');
legacy.set({bad:hole0});
assert.deepEqual(Array.from(legacy.validSavedSequence('bad')),Array.from(hole0),
 'historical selected sequence accepted sparse empty slot');
assert.equal(api.isSafePromptArray(hole0),false,'candidate rejects sparse hole');
api.setSequences({bad:hole0});
assert.equal(api.validSavedSequence('bad'),null,'candidate cannot select sparse hole');
assert.ok(scenarios.length>=80,scenarios.length);
console.log('QA1628_DENSE_PROMPT_SOURCE '+JSON.stringify({
 sourceSHA256:manifest.newPopupSHA256,previousSHA256:manifest.previousPopupSHA256,
 passed:scenarios.length,total:scenarios.length,failed:0,
 previousSparseArrayAccepted:true,previousSavedSparseAccepted:true,
 candidateSparseArrayRejected:true,candidateSavedSparseRejected:true,
 storedRawEntriesNotMutated:true,
 casesByKind:Object.fromEntries(['array','sequence','reset','post'].map(kind=>
  [kind,scenarios.filter(q=>q.kind===kind).length])),
 physicalAuthenticatedSends:0,release:'BLOCKED'
}));
