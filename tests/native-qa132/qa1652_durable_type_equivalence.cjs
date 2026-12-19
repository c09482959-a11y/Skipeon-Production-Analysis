'use strict';
// Source-exact differential regression: runtime behavior of five typed
// application helpers must remain identical to QA1648, including invalid
// durable storage cases. No browser, DOM, installed extension, or Send.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const child=require('node:child_process');
const vm=require('node:vm');
const name='QA1652_TYPED_BOUNDARY_EQUIVALENCE';
const sourceRoot=path.resolve(__dirname,'../../');
const sourceFile=path.join(sourceRoot,'application/background.js');
const previousFile=process.argv[2];
const a=previousFile?fs.readFileSync(previousFile,'utf8'):
 child.execFileSync('git',['show','05c911ecac2904e8f291bc9ef0242c2ca5a44e21:application/background.js'],{cwd:sourceRoot,encoding:'utf8',windowsHide:true,maxBuffer:8*1024*1024});
const b=fs.readFileSync(sourceFile,'utf8');
const digest=x=>crypto.createHash('sha256').update(x).digest('hex').toUpperCase();
assert.equal(digest(a),'885BD11F768AC795F871F0E7C063A32AA96FADFE97506BB62DD4004711D66CA4');
assert.equal(digest(b),'E20934D32B91F8CB15FD3B8A170FB7E5D1F4EF0DE02E2AAE895D9BFC023A922B');
const names=[
 'normalizeText','resolveQueuedPromptVariables',
 'unresolvedLedgerItemIsCurrent','currentRunUnresolvedCount',
 'recoveryDelay','updateFencePhase'
];
function extract(source,fn){
 const needle='function '+fn+'(';
 const index=source.indexOf(needle);
 assert.ok(index>=0,'Missing exact source: '+fn);
 assert.equal(source.indexOf(needle,index+1),-1,'Duplicate '+fn);
 const end=source.indexOf('\n}\n',index);
 assert.ok(end>index,'Unable to find end '+fn);
 return source.slice(index,end+2);
}
function compile(source){
 source=source.replace(/\r\n/g,'\n');
 const ctx=vm.createContext({RECOVERY_MIN_MS:1000,RECOVERY_MAX_MS:60000});
 for(const fn of names){
  vm.runInContext(extract(source,fn),ctx);
 }
 return ctx;
}
const base=compile(a),corrected=compile(b);
let comparisons=0;
function equal(fn,...args){
 let left,right,leftError=null,rightError=null;
 try{left=base[fn](...args);}catch(e){leftError=String(e);}
 try{right=corrected[fn](...args);}catch(e){rightError=String(e);}
 assert.equal(rightError,leftError,'Exception difference in '+fn);
 assert.equal(JSON.stringify(right),JSON.stringify(left),
  'Behavior changed for '+fn+' args='+JSON.stringify(args));
 comparisons++;
}
const messages=['','hello','Hello {{x}}','{{x}} {{y}}','{{ x }}','{{no}}','{{x}}{{x}}','{{}}',null,undefined,false,12,{},['abc']];
const bindingCases=[undefined,null,{},[],{x:0},{x:'hi',y:true},{x:null,y:3},{x:'  Hi  ',y:'a'},{'':true},{'no':false},Object.create(null)];
for(const message of messages)for(const bindings of bindingCases)
 equal('resolveQueuedPromptVariables',message,bindings);
for(const input of [undefined,null,false,true,0,1,5,15,' A\n B  ',{},[],123])
 equal('normalizeText',input);
for(const value of [undefined,null,false,true,'3',0,1,2,5,6,7,35,-1,-5,2.6,Number.NaN,Number.POSITIVE_INFINITY,[],{}])
 equal('recoveryDelay',value);
const cleanHash='a'.repeat(64);
const fenceCases=[undefined,null,false,0,'bad',[],{},{
 schema:'skipeon-local-update-fence-v1',generation:1,bindingHash:cleanHash,phase:'VERIFIED',
 checkpointHash:cleanHash,verifiedAt:12345
},{
 schema:'skipeon-local-update-fence-v1',generation:1,bindingHash:cleanHash,phase:'PARKED'
},{
 schema:'skipeon-local-update-fence-v1',generation:1,bindingHash:cleanHash,phase:'DRAINING'
},{
 schema:'skipeon-local-update-fence-v1',generation:1,bindingHash:cleanHash,phase:'ABORTED',
 checkpointHash:cleanHash,verifiedAt:3
},{
 schema:'skipeon-local-update-fence-v1',generation:-1,bindingHash:cleanHash,phase:'VERIFIED'
},{
 schema:'skipeon-local-update-fence-v1',generation:'1',bindingHash:cleanHash,phase:'DRAINING'
},{
 schema:'skipeon-local-update-fence-v1',generation:1,bindingHash:'bad',phase:'PARKED'
},{
 schema:'skipeon-local-update-fence-v1',generation:1,bindingHash:cleanHash,phase:3
},{
 schema:'skipeon-local-update-fence-v1',generation:1,bindingHash:cleanHash,phase:'VERIFIED',
 checkpointHash:'bad',verifiedAt:12345
}];
for(const input of fenceCases)equal('updateFencePhase',input);
const states=[undefined,null,{},{
 unresolvedSubmissions:[],runEpoch:'epoch-a'
},{
 unresolvedSubmissions:[{},{}],runEpoch:'epoch-a',runUnresolvedStartCount:1
},{
 unresolvedSubmissions:[{runEpoch:'epoch-a'},{runEpoch:'epoch-b'}],
 runEpoch:'epoch-a',runUnresolvedStartCount:1
},{
 unresolvedSubmissions:[{runEpoch:'epoch-b'},{inheritedByRunEpoch:'epoch-a'}],
 runEpoch:'epoch-a',runUnresolvedStartCount:1
},{
 unresolvedSubmissions:[{runEpoch:'epoch-a',inheritedByRunEpoch:'epoch-a'}],
 runEpoch:'epoch-a',runUnresolvedStartCount:3
},{
 unresolvedSubmissions:[null,false,4,{},undefined],runEpoch:'',
 runUnresolvedStartCount:5
},{
 unresolvedSubmissions:'broken',runEpoch:'epoch-a',runUnresolvedStartCount:'3'
}];
for(const state of states){
 equal('currentRunUnresolvedCount',state);
 for(const item of [null,undefined,{},false,{runEpoch:'epoch-a'},
 {runEpoch:'epoch-b',inheritedByRunEpoch:'epoch-a'}])
  for(const index of [-1,0,1,2,10])
   equal('unresolvedLedgerItemIsCurrent',state,item,index);
}
assert.ok(comparisons>=450);
console.log(name+' '+JSON.stringify({
 sourceBeforeSHA256:digest(a),sourceAfterSHA256:digest(b),
 helpers:names,comparisons,behaviorChanges:0,originalSourceUnmodified:true,
 physicalSends:0,release:'BLOCKED'
}));
