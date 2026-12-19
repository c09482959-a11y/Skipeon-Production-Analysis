'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict'),
  crypto=require('node:crypto');
const source=fs.readFileSync(process.argv[2],'utf8').replace(/\r\n/g,'\n');
const receipt=process.argv[3];
assert(source.includes('async function qa813PrototypePostArchiveSuccessorOneShot('));
assert(source.includes('async function qa867PrototypeObserveNativeOnceTerminalNoAdvance('));
function cut(anchor,after){
 const i=source.indexOf(anchor);assert(i>=0,anchor);
 const j=source.indexOf(after,i+anchor.length);assert(j>i);
 return source.slice(i,j);
}
const native813=source.includes('One physical click may have exactly one original record.')
 ?cut('(() => {\n                const matching=s.unresolvedSubmissions.filter(entry=>',
   '\n            !rollover ||').trim().replace(/\s*\|\|\s*$/,'')
 :cut('s.unresolvedSubmissions.filter(entry=>',
   '\n            !rollover ||').trim().replace(/\s*\|\|\s*$/,'');
const native867=source.includes('Contradictory records for the same physical click are')
 ?cut('(() => {\n            // Contradictory records for the same physical click are',
   '\n        return null;\n    const expectedPrompt').trim().slice(0,-1)
 :cut('(() => {\n            const matching=state.unresolvedSubmissions.filter(',
   '\n        return null;\n    const expectedPrompt').trim().slice(0,-1);
assert(native813.endsWith('length!==1') || native813.endsWith('})()'));
assert(native867.endsWith('})()'));
const f813=new Function('s','guard','request','return ('+native813+');');
const f867=new Function('state','archived','return ('+native867+');');
const guard={runEpoch:'epoch-1',sourceTabId:7,
 sourceUrl:'https://chatgpt.com/c/original',clickLatchedAt:5000,
 sourceMessage:'original maybe clicked'};
const valid={runEpoch:guard.runEpoch,sourceTabId:guard.sourceTabId,
 sourceUrlAtSend:guard.sourceUrl,sourceClickIntentAt:guard.clickLatchedAt,
 message:guard.sourceMessage,possibleSubmission:true,replayAllowed:false};
const cases=[
 {name:'one authentic archived record',entries:[valid],deny:false},
 {name:'other physical click does not contaminate unique original',
  entries:[valid,{...valid,sourceClickIntentAt:6000,message:'separate'}],deny:false},
 {name:'duplicate exact archived click must deny',entries:[valid,{...valid}],deny:true},
 {name:'alternate message same physical click must deny',
  entries:[valid,{...valid,message:'forged other prompt'}],deny:true},
 {name:'replayable duplicate same physical click must deny',
  entries:[valid,{...valid,replayAllowed:true}],deny:true},
 {name:'denied possibleSend duplicate same physical click must deny',
  entries:[valid,{...valid,possibleSubmission:false}],deny:true},
 {name:'replayable conflicting alternate-message click must deny',
  entries:[valid,{...valid,message:'foreign',replayAllowed:true}],deny:true},
 // Missing, sparse or non-record history is not proof of no earlier
 // click. These must veto native-one-use and terminal observation.
 {name:'sparse hole after original must deny',entries:Object.assign([valid],{length:2}),deny:true},
 {name:'sparse hole before original must deny',entries:[,valid],deny:true},
 {name:'null historical member must deny',entries:[valid,null],deny:true},
 {name:'primitive historical member must deny',entries:[valid,42],deny:true},
 {name:'array historical member must deny',entries:[valid,[]],deny:true},
 {name:'unidentified historical object must deny',entries:[valid,{}],deny:true}
];
const rows=[];
for(const c of cases){
 const s={unresolvedSubmissions:structuredClone(c.entries)};
 const request={runEpoch:guard.runEpoch};
 const denied813=Boolean(f813(s,guard,request));
 const denied867=Boolean(f867(s,guard));
 rows.push({name:c.name,expectedDenied:c.deny,
  actual813Denied:denied813,actual867Denied:denied867,
  pass813:denied813===c.deny,pass867:denied867===c.deny});
}
const result={schema:'QA1176-two-source-exact-archived-click-predicate-contradiction-v1',
  sourceSHA256:crypto.createHash('sha256').update(fs.readFileSync(process.argv[2]))
   .digest('hex').toUpperCase(),
  cases:rows,totalPredicates:rows.length*2,
  passing:rows.reduce((n,x)=>n+(x.pass813?1:0)+(x.pass867?1:0),0),
  failing:rows.reduce((n,x)=>n+(!x.pass813?1:0)+(!x.pass867?1:0),0),
  nativeSends:0,installedChanged:false};
fs.writeFileSync(receipt,JSON.stringify(result,null,2)+'\n',{flag:'wx'});
console.log(JSON.stringify({passing:result.passing,failing:result.failing,
  unexpected:rows.filter(x=>!x.pass813||!x.pass867).map(x=>x.name)}));
if(result.failing!==0)process.exitCode=1;
