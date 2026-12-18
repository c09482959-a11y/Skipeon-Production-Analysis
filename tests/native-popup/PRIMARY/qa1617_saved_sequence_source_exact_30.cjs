'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),
 vm=require('node:vm'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../../..');
const manifest=require('../qa1617_source_selection_manifest.json');
const newest=require('../qa1625_source_boundary_manifest.json');
const newestGuard=require('../qa1628_source_dense_manifest.json');
const currentDisk=fs.readFileSync(path.join(root,'application/popup.js'),'utf8');
let disk=currentDisk;
let source=disk;
const sha=t=>crypto.createHash('sha256').update(t).digest('hex').toUpperCase();
assert.equal(sha(currentDisk),newestGuard.newPopupSHA256);
for(const {before,after} of [...newestGuard.replacements].reverse()){
 assert.equal(disk.split(after).length-1,1,'QA1628 source restoration unique');
 disk=disk.replace(after,before);
}
assert.equal(sha(disk),newestGuard.previousPopupSHA256);
source=disk;
assert.equal(sha(disk),newest.newPopupSHA256);
for(const {before,after} of [...newest.replacements].reverse()){
 assert.equal(source.split(after).length-1,1,'QA1625 source reconstruction unique');
 source=source.replace(after,before);
}
assert.equal(sha(source),newest.previousPopupSHA256);
assert.equal(sha(source),manifest.newPopupSHA256);
let original=source;
for(const {before,after} of [...manifest.replacements].reverse()){
 assert.equal(original.split(after).length-1,1,'source semantic difference must appear exactly once');
 original=original.replace(after,before);
}
assert.equal(sha(original),manifest.previousPopupSHA256);
function between(start,end){
 const a=source.indexOf(start),b=source.indexOf(end,a);
 assert.ok(a>=0&&b>a,start+'..'+end);
 return source.slice(a,b);
}
const input=between('function validSavedSequence(name) {','    // Initial Sync and Listener');
const reset=between('function resetEditableMessages(data) {','    // A completed run');
const dropdown=between('function updateSequenceDropdown(selectedName, loadSequence = true) {',
 '    clearMessagesButton.addEventListener');
assert.match(input,/Object\.prototype\.hasOwnProperty\.call\(savedSequences, name\)/);
assert.match(input,/sequence\.every\(value => typeof value === 'string' && value\.trim\(\)\)/);
assert.match(reset,/validSavedSequence\(data\.selectedSequence\)/);
assert.match(dropdown,/filter\(name => validSavedSequence\(name\) !== null\)/);
assert.match(source,/savedSequences = Object\.fromEntries\(Object\.entries\(data\.sequences\)\)/);
assert.match(source,/const selection = validSavedSequence\(this\.value\)/);
const script=new vm.Script(
 'let savedSequences={}; let messages=[];\n'+input+'\n'+reset+'\n'+dropdown+
 '\nglobalThis.api={validSavedSequence,resetEditableMessages,updateSequenceDropdown,'+
 'changeSequence:x=>{savedSequences=x},setMessages:x=>{messages=x},'+
 'getMessages:()=>messages,getStorage:()=>savedSequences};'
);
const actions=[];
const context={
 Object,Array,console,
 document:{createElement:t=>{assert.equal(t,'option');return {value:'',textContent:'',
 disabled:false,selected:false};}},
 sequenceDropdown:{value:'',options:[],replaceChildren(...a){this.options=a;}},
 chrome:{storage:{local:{set(x){actions.push({type:'set',value:x.selectedSequence});return Promise.resolve();},
 remove(x){actions.push({type:'remove',value:x});return Promise.resolve();}}}},
 saveMessages(){actions.push({type:'save'});},
 updateMessagesList(){actions.push({type:'render'});},
 refreshVarDropdown(){actions.push({type:'refresh'});}
};
vm.createContext(context);script.runInContext(context);
const api=context.api;
const own=entries=>Object.fromEntries(entries);
let tests=0,validCount=0,invalidCount=0;
function probe(name,record,selected,expected){
 api.changeSequence(record);
 const out=api.validSavedSequence(selected);
 assert.deepEqual(out===null?null:Array.from(out),expected,name);
 tests++;if(expected===null)invalidCount++;else validCount++;
}
probe('string prompt',own([['good',['hello']]]),'good',['hello']);
probe('two prompts',own([['good',['hello','world']]]),'good',['hello','world']);
probe('empty array allowed',own([['empty',[]]]),'empty',[]);
probe('unicode prompt',own([['雪',['你好 🌐']]]),'雪',['你好 🌐']);
probe('numeric entry',own([['bad',[17]]]),'bad',null);
probe('null entry',own([['bad',[null]]]),'bad',null);
probe('Boolean entry',own([['bad',[true]]]),'bad',null);
probe('mixed entries',own([['bad',['ok',1]]]),'bad',null);
probe('nested entry',own([['bad',[['nested']]]]),'bad',null);
probe('object entry',own([['bad',[{text:'x'}]]]),'bad',null);
probe('scalar string sequence',own([['bad','hello']]),'bad',null);
probe('scalar number sequence',own([['bad',42]]),'bad',null);
probe('blank prompt',own([['bad',['  ']]]),'bad',null);
probe('empty string prompt',own([['bad',['']]]),'bad',null);
probe('array with blank tail',own([['bad',['ok','']]]),'bad',null);
probe('missing sequence',own([['good',['ok']]]),'missing',null);
probe('null selected name',own([['good',['ok']]]),null,null);
probe('number selected name',own([['0',['ok']]]),0,null);
const inherited=Object.create({inherited:['unauthorized']});
inherited.good=['safe'];
probe('inherited sequence rejected',inherited,'inherited',null);
probe('own sequence despite inherited',inherited,'good',['safe']);
probe('special own __proto__ key',own([['__proto__',['safe']]]),'__proto__',['safe']);
function ui(name,record,selected,load,expectedNames,expectedMessages,expectedSelection){
 actions.length=0;
 const beforeJSON=JSON.stringify(record);
 api.changeSequence(record);
 api.setMessages(['existing draft']);
 context.sequenceDropdown.value='';
 api.updateSequenceDropdown(selected,load);
 const optionNames=context.sequenceDropdown.options.filter(x=>!x.disabled).map(x=>x.value);
 assert.deepEqual(optionNames,expectedNames,name+' UI available names');
 assert.deepEqual(Array.from(api.getMessages()),expectedMessages,name+' displayed messages');
 if(expectedSelection===null)assert.ok(actions.some(x=>x.type==='remove'));
 else assert.ok(actions.some(x=>x.type==='set'&&x.value===expectedSelection));
 assert.equal(JSON.stringify(record),beforeJSON,name+' raw invalid records must not be mutated');
 assert.ok(!actions.some(x=>x.type==='sequences'));
 tests++;
}
ui('dropdown hides corrupt entry',own([['bad',[17]],['good',['safe']]]),
 'bad',true,['good'],['safe'],'good');
ui('dropdown shows all valid',own([['one',['1']],['two',['2']]]),
 'two',true,['one','two'],['2'],'two');
ui('dropdown preserves edited draft when loading false',own([['one',['safe']]]),
 'one',false,['one'],['existing draft'],'one');
ui('dropdown empty corpus has inert placeholder',own([['bad',[null]]]),
 'bad',true,[],[],null);
ui('dropdown empty valid array',own([['empty',[]]]),
 'empty',true,['empty'],[],'empty');
ui('invalid name with numeric index rejected',own([['0',[0]],['good',['safe']]]),
 '0',true,['good'],['safe'],'good');
api.changeSequence(own([['good',['safe']],['bad',[12]]]));
assert.deepEqual(Array.from(api.resetEditableMessages({selectedSequence:'good'})),['safe']);
tests++;
assert.deepEqual(Array.from(api.resetEditableMessages({selectedSequence:'bad'})),[]);
tests++;
assert.deepEqual(Array.from(api.resetEditableMessages({selectedSequence:'missing'})),[]);
tests++;
console.log('QA1617_VALIDATED_SAVED_SEQUENCE '+JSON.stringify({
 sourceSHA256:manifest.newPopupSHA256,
 previousSHA256:manifest.previousPopupSHA256,
 passing:tests,total:tests,failed:0,
 individualPositive:validCount,individualNegative:invalidCount,
 historicalPopupSourceReconstructedByteExact:true,
 untrustedRawSavedDataRetained:true,
 ownPropertyMandatory:true,validStringArrayMandatory:true,
 invalidSelectedSequencesCannotBeLoaded:true,
 actualDropdownAndStoppedResetFunctionsExercised:true,
 authenticatedPhysicalSends:0,release:'BLOCKED'
}));
