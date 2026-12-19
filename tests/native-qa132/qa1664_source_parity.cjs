'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const crypto=require('node:crypto'),cp=require('node:child_process'),Module=require('node:module');
const root=path.resolve(__dirname,'../..');
const parentSHA='349D109F9CFD4C79D40E2F80E3ED13F33CEE1078642F900A5D79C678FB504CC3';
const candidateSHA='A8111E18FAA20AA24DF818717D47E8B8B76DF9C449486CFC73C2A1664F1AA133';
const hash=x=>crypto.createHash('sha256').update(x).digest('hex').toUpperCase();
const source=fs.readFileSync(path.join(root,'application/background.js'),'utf8');
const baseline=cp.execFileSync('git',['-c',
 'safe.directory=F:/SentinelXSetup/Agent/workspace/q1664-g16-source-oracle',
 '-C',root,'show','93ed5e3ba98166ad177dbba9e8709316c9b07443:application/background.js'],
 {maxBuffer:4*1024*1024,windowsHide:true}).toString('utf8');
assert.equal(hash(source),candidateSHA,'Wrong QA1664 exact service worker');
assert.equal(hash(baseline),parentSHA,'Wrong immutable QA1663 parent');
assert.ok(!source.includes('\r\n')&&!baseline.includes('\r\n'));
const old1="        cycleCount=state.cyclesCompleted,repeatMode=state.repeatContinuously,\n";
const new1=old1+
 "        // Exact prior physical Send/turn baseline: a competing owner may\n"+
 "        // change these without touching queue, tab, click latch or epoch.\n"+
 "        priorUserCount=state.userCountBefore,\n"+
 "        priorUserKeysRef=state.userTurnKeysBefore,\n"+
 "        priorUserKeys=Array.isArray(state.userTurnKeysBefore)\n"+
 "            ? state.userTurnKeysBefore.slice() : state.userTurnKeysBefore,\n"+
 "        priorMaxUserOrdinal=state.maxUserTurnOrdinalBefore,\n"+
 "        priorDispatchToken=state.dispatchObservationToken,\n"+
 "        priorDispatchAt=state.dispatchObservationIntentAt,\n";
const old2="        state.phase===phase&&state.submissionClickLatchedAt===click&&\n"+
 "        state.sendAttempt===attempt&&state.tabId===tab);\n"+
 "}\n\nasync function commitPreparedSubmissionIntent(";
const new2="        state.phase===phase&&state.submissionClickLatchedAt===click&&\n"+
 "        state.userCountBefore===priorUserCount&&\n"+
 "        state.userTurnKeysBefore===priorUserKeysRef&&\n"+
 "        sameCanonicalPromptArray(state.userTurnKeysBefore,priorUserKeys)&&\n"+
 "        state.maxUserTurnOrdinalBefore===priorMaxUserOrdinal&&\n"+
 "        state.dispatchObservationToken===priorDispatchToken&&\n"+
 "        state.dispatchObservationIntentAt===priorDispatchAt&&\n"+
 "        state.sendAttempt===attempt&&state.tabId===tab);\n"+
 "}\n\nasync function commitPreparedSubmissionIntent(";
assert.equal(baseline.split(old1).length-1,1,'Missing parent canonical capture');
assert.equal(baseline.split(old2).length-1,1,'Missing parent canonical fence');
const derived=baseline.replace(old1,new1).replace(old2,new2);
assert.equal(derived,source,'Unexpected mutation outside the six exact Send witness guards');
assert.equal(source.replace(new2,old2).replace(new1,old1),baseline,'Exact source not reversible');
const inv=JSON.parse(fs.readFileSync(path.join(root,'application/SHA256.json'),'utf8'));
assert.equal(inv.exactSourceCandidate,'QA1664');
assert.equal(inv.applicationBackgroundSHA256,candidateSHA);
assert.equal(inv.files['background.js'],candidateSHA);
assert.equal(Object.keys(inv.files).length,14);
assert.equal(inv.productionCanAutoDeploy,false);
assert.equal(inv.authenticatedSendsCredited,0);
for(const [name,digest] of Object.entries(inv.files)){
 assert.equal(hash(fs.readFileSync(path.join(root,'application',name))),digest,
  'Unreviewed app file drift: '+name);
}
console.log('QA1664_EXACT_RECOVERY_SEND_WITNESS_SOURCE '+JSON.stringify({
 parentSHA256:parentSHA,candidateSHA256:candidateSHA,
 capturedFields:['userCountBefore','userTurnKeysBefore','maxUserTurnOrdinalBefore',
 'dispatchObservationToken','dispatchObservationIntentAt'],
 byteExactReversal:true,otherExecutableCodeIdentical:true,
 appFilesChecked:14,physicalSends:0,release:'BLOCKED'
}));
const suite=process.argv[2];
if(!suite)process.exit(0);
const allowed=['qa1385-hosted.cjs','qa1409-native-cas-hosted.cjs',
 'qa1429-native-terminal-hosted.cjs','qa1442-native-boundary-hosted.cjs'];
assert.ok(allowed.includes(suite),'Unauthorized original native QA132 suite');
const file=path.join(__dirname,suite),original=fs.readFileSync(file,'utf8');
const oldPin='AD7F8B3E8E575479DB446E79AEB38E215A9FF98DFAA0368214075A0F2D579460';
const count=original.split(oldPin).length-1;
assert.ok(count>0&&count<=5,'Frozen test must have exact unmodified SHA-only selector');
const rebound=original.replaceAll(oldPin,candidateSHA);
assert.equal(rebound.replaceAll(candidateSHA,oldPin),original,'Frozen QA132 assertions modified');
assert.equal((rebound.match(/assert\./g)||[]).length,(original.match(/assert\./g)||[]).length);
console.log('QA1664_QA132_ASSERTIONS_UNMODIFIED '+JSON.stringify({
 suite,originalFixtureSHA256:hash(original),sourceSHA256:candidateSHA,
 sourcePinSubstitutions:count
}));
const m=new Module(file,module);m.filename=file;m.paths=Module._nodeModulePaths(path.dirname(file));m._compile(rebound,file);
