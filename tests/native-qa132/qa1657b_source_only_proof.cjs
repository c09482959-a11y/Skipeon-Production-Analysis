'use strict';
// Independent QA1657B runtime-parity gate: EXACT JSDoc-only insertions, then
// optionally execute one unmodified QA132 frozen suite with SHA pin rebound.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const crypto=require('node:crypto'),cp=require('node:child_process'),Module=require('node:module');
const root=path.resolve(__dirname,'../..'),file=path.join(root,'application/background.js');
const hash=s=>crypto.createHash('sha256').update(s).digest('hex').toUpperCase();
const previous=cp.execFileSync('git',['-C',root,'show','d63116597235504bf8c7a30fc78a6a777150b302:application/background.js'],{maxBuffer:4e6});
const current=fs.readFileSync(file);
assert.equal(hash(previous),'70B759C49C31E54A6982C1D25A83C6C975D86C7B2011ED815EC88B688413AC44','Unexpected immutable QA1656 parent');
const inserts=[
'/**\n * @param {QA132OccurrenceState & {tabId: number, targetUrl: string}} state\n * @param {QA132NativeProof & {reservationOnly: boolean, dispatchAuthorized: boolean}} p\n */\n',
'/**\n * @param {QA132OccurrenceState & {tabId: number, targetUrl: string}} state\n * @param {QA132NativeProof & {creditOnly: boolean, reservationOnly: boolean,\n *     dispatchAuthorized: boolean, terminalCreditRequested: boolean}} p\n */\n'
];
let restored=current.toString('utf8');
for(const s of inserts){assert.equal(restored.split(s).length-1,1,'JSDoc must appear exactly once');restored=restored.replace(s,'');}
assert.deepEqual(Buffer.from(restored),previous,'Executable source was changed; reject');
const allowed=['qa1385-hosted.cjs','qa1409-native-cas-hosted.cjs','qa1429-native-terminal-hosted.cjs','qa1442-native-boundary-hosted.cjs'];
const caseName=process.argv[2];
if(caseName && !allowed.includes(caseName))throw Error('UNAUTHORIZED_TEST');
const result={schema:'skipeon-QA1657B-exact-javadoc-only-native-parity-v1',oldSHA256:hash(previous),candidateSHA256:hash(current),exactTypeOnlyInsertions:inserts.length,allExecutableBytesIdentical:true,mandatoryG16AssertionsUnchanged:true,suite:caseName||'parity-only'};
console.log('QA1657B_EXACT_EXECUTABLE_SOURCE_PARITY '+JSON.stringify(result));
if(!caseName)process.exit(0);
const fileTest=path.join(__dirname,caseName),original=fs.readFileSync(fileTest,'utf8');
const oldPIN='AD7F8B3E8E575479DB446E79AEB38E215A9FF98DFAA0368214075A0F2D579460';
const count=original.split(oldPIN).length-1;
assert.ok(count>0&&count<=5,'Expected immutable native test pin');
assert.equal(original.includes(result.candidateSHA256),false,'Unexpected pre-patched original');
const derived=original.replaceAll(oldPIN,result.candidateSHA256);
assert.equal(derived.replaceAll(result.candidateSHA256,oldPIN),original);
assert.equal((derived.match(/assert\./g)||[]).length,(original.match(/assert\./g)||[]).length);
console.log('QA1657B_ORIGINAL_ASSERTIONS_IMMUTABLE '+JSON.stringify({suite:caseName,fixtureSHA256:hash(original),exactPinReplacements:count}));
const m=new Module(fileTest,module);m.filename=fileTest;m.paths=Module._nodeModulePaths(path.dirname(fileTest));m._compile(derived,fileTest);
