'use strict';
const fs=require('node:fs'),path=require('node:path'),cp=require('node:child_process');
const assert=require('node:assert/strict'),crypto=require('node:crypto');
const root=path.resolve(__dirname,'../..');
const hash=b=>crypto.createHash('sha256').update(b).digest('hex').toUpperCase();
const parentSHA='38788FA0A9CEB96E3D69A61040D273B17DFC2EF5C76949795A7F835D68950740';
const candidateSHA='3718F69280F5A51C3C8C9DF20E0F3804133AE36931D4E26DA48B0004FEBDF65A';
const previous=cp.execFileSync('git',['show',
 '01b53b8dfc5555fbe03570375aed10ca38b0dedb:application/background.js'],
 {cwd:root,windowsHide:true,maxBuffer:5*1024*1024,timeout:20000});
const candidate=fs.readFileSync(path.join(root,'application/background.js'));
assert.equal(hash(previous),parentSHA,'QA1675 parent identity mismatch');
assert.equal(hash(candidate),candidateSHA,'QA1680 exact source identity mismatch');
const before=previous.toString('utf8'),after=candidate.toString('utf8');
const first='async function productionDiagnosticSnapshot() {';
const last='chrome.runtime.onMessage.addListener(';
const firstAt=before.indexOf(first),lastAt=before.indexOf(last,firstAt+first.length);
const newFirst=after.indexOf(first),newLast=after.indexOf(last,newFirst+first.length);
assert.ok(firstAt>=0&&lastAt>firstAt&&newFirst>=0&&newLast>newFirst);
assert.equal(before.slice(0,firstAt),after.slice(0,newFirst),
 'Mutation outside the permitted read-only diagnostic function prefix');
assert.equal(before.slice(lastAt),after.slice(newLast),
 'Mutation outside the permitted read-only diagnostic function suffix');
const earlier=before.slice(firstAt,lastAt),now=after.slice(newFirst,newLast);
const required=[
 'ProductionDiagnosticSnapshotState','ProductionDiagnosticEvidence',
 'ProductionDiagnosticNativeBoundary','ProductionDiagnosticJournal',
 "typeof v === 'number' && Number.isSafeInteger(v)",
 "typeof v === 'string' && allowed.includes(v)",
 "receiptStatus==='BOUND_DURABLE_RECEIPT_PRESENT'&&r?age(r.observedAt):null",
 "receiptStatus==='BOUND_DURABLE_RECEIPT_PRESENT'&&r?.renderTransform",
 'r = /** @type {ProductionDiagnosticEvidence|null} */'
];
for(const text of required)assert.ok(now.includes(text),'Required exact read-only safety element absent: '+text);
const inventory=JSON.parse(fs.readFileSync(path.join(root,'application/SHA256.json'),'utf8'));
assert.equal(inventory.exactSourceCandidate,'QA1680');
assert.equal(inventory.applicationBackgroundSHA256,candidateSHA);
assert.equal(inventory.files['background.js'],candidateSHA);
assert.equal(inventory.productionCanAutoDeploy,false);
assert.equal(inventory.authenticatedSendsCredited,0);
assert.equal(inventory.status,'EXPERIMENTAL_NOT_INSTALLED_RELEASE_BLOCKED');
assert.equal(Object.keys(inventory.files).length,14);
for(const [name,digest] of Object.entries(inventory.files))
 assert.equal(hash(fs.readFileSync(path.join(root,'application',name))),digest,
 'Frozen application inventory changed: '+name);
for(const [lane,digest] of Object.entries({
 ORIGINAL:'D490113A0BEF31A8D1BFAEE787A6650D9F11AA4FDFCA9EA19E52DDC1BCDF281D',
 ADAPTED:'9372478DC7999E7C6FB0A4E89CE1A02F49DF8EEE1E4EA99E9C99B7AD449A995C'
}))assert.equal(hash(fs.readFileSync(path.join(root,'tests/g16',lane,'queue_regression_tests.js'))),
 digest,'Immutable G16 fixture changed: '+lane);
const at=1720000000000;
function helper(section,name){
 const lines=section.split('\n').filter(x=>x.trim().startsWith('const '+name+' = '));
 assert.equal(lines.length,1,'Exact diagnostic helper must be unique');
 const expression=lines[0].trim().slice(('const '+name+' = ').length).replace(/;$/,'');
 return new Function('at','return ('+expression+');')(at);
}
const values=[undefined,null,false,true,0,1,-1,1.5,Number.NaN,Infinity,2147483647,
 9007199254740991,9007199254740992,'READY','STOPPED','',[],{},['READY']];
let differentialCases=0;
for(const name of ['safeInt','age','enumValue']){
 const a=helper(earlier,name),b=helper(now,name);
 for(const value of values){
  const oldResult=name==='enumValue'?a(value,['READY','STOPPED']):a(value);
  const newResult=name==='enumValue'?b(value,['READY','STOPPED']):b(value);
  assert.ok(Object.is(oldResult,newResult),'Changed read-only diagnostic helper: '+name);
  differentialCases++;
 }
}
assert.equal(differentialCases,57);
console.log('QA1680_EXACT_READONLY_SOURCE_AND_NEGATIVE_HELPER_PARITY '+JSON.stringify({
 sourceSHA256:candidateSHA,parentSHA256:parentSHA,applicationFiles:14,
 unchangedOriginalG16:true,differentialCases,
 allRuntimeSourceOutsideDiagnosticFunctionByteIdentical:true,
 noPhysicalSend:true,noAutomaticInstall:true,release:'BLOCKED'
}));