'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const crypto=require('node:crypto'),cp=require('node:child_process'),Module=require('node:module');
const root=path.resolve(__dirname,'../..');
const parentSHA='20D387D2E7D3BC5B64A34F30E3C4FC5355BC7BF6B63F204FE5396BDF2205C5D1';
const candidateSHA='F29B2E0D28F5A462CD71F85FE5FFFC115B5223284E5E33986775DCA87649B5D4';
const hash=x=>crypto.createHash('sha256').update(x).digest('hex').toUpperCase();
const source=fs.readFileSync(path.join(root,'application/background.js'),'utf8');
const parent=cp.execFileSync('git',[
 '-c','safe.directory=F:/SentinelXSetup/Agent/workspace/q1666-watchdog-exact-tab-owner',
 '-C',root,'show','455de85356daf3d6a465e4a665b634b228387a6b:application/background.js'],
 {windowsHide:true,maxBuffer:4*1024*1024}).toString('utf8');
assert.equal(hash(source),candidateSHA);
assert.equal(hash(parent),parentSHA);
assert.ok(!source.includes('\r\n')&&!parent.includes('\r\n'));
const start='async function reconcileTargetTabBindingFromStorage() {';
const end='// Serialize popup Start intents.';
const a=parent.indexOf(start),b=parent.indexOf(end,a+start.length);
assert.ok(a>=0&&b>a);
const oldFn=parent.slice(a,b),newFn=source.slice(a,source.indexOf(end,a+start.length));
const oldA=
 "            if (isRunning || executionPromise || startInFlight) return null;\n"+
 "            const canonicalTarget = normalizeChatTargetUrl(state.targetUrl);";
const newA=
 "            // A tab read may resolve after Manual Stop, emergency Stop, or\n"+
 "            // successor Start changes the durable owner. Never trust the\n"+
 "            // initial storage snapshot alone, even for an unchanged tab.\n"+
 "            const stillWatchdogIdle = () =>\n"+
 "                !isRunning && !executionPromise && !startInFlight;\n"+
 "            if (!stillWatchdogIdle() ||\n"+
 "                !await exactReadyPostwriteOwner(state,\n"+
 "                    stillWatchdogIdle)) return null;\n"+
 "            const canonicalTarget = normalizeChatTargetUrl(state.targetUrl);";
const oldB=
 "                await chrome.storage.local.set({\n"+
 "                    [AUTOMATION_STATE_KEY]: next\n"+
 "                });\n"+
 "                lastStateFingerprint = null;\n"+
 "                lastStateWrittenAt = 0;\n"+
 "            }\n"+
 "            lockedTabId = tab.id;\n"+
 "            return tab;";
const newB=
 "                await chrome.storage.local.set({\n"+
 "                    [AUTOMATION_STATE_KEY]: next\n"+
 "                });\n"+
 "                // A successful write is not authority to adopt a tab if\n"+
 "                // the canonical owner or either Stop store changed while\n"+
 "                // that asynchronous storage operation was pending.\n"+
 "                if (!stillWatchdogIdle() ||\n"+
 "                    !await exactReadyPostwriteOwner(next,\n"+
 "                        stillWatchdogIdle)) return null;\n"+
 "                lastStateFingerprint = null;\n"+
 "                lastStateWrittenAt = 0;\n"+
 "            }\n"+
 "            if (!stillWatchdogIdle()) return null;\n"+
 "            lockedTabId = tab.id;\n"+
 "            return tab;";
assert.equal(oldFn.split(oldA).length-1,1,'watchdog original marker A');
assert.equal(oldFn.split(oldB).length-1,1,'watchdog original marker B');
assert.equal(oldFn.replace(oldA,newA).replace(oldB,newB),newFn,'Unexpected source mutation in watchdog');
assert.equal(newFn.replace(newA,oldA).replace(newB,oldB),oldFn,'Not byte-reversible');
assert.equal(parent.slice(0,a)+newFn+parent.slice(b),source,'Unexpected mutation outside watchdog');
const inv=JSON.parse(fs.readFileSync(path.join(root,'application/SHA256.json'),'utf8'));
assert.equal(inv.exactSourceCandidate,'QA1666');
assert.equal(inv.applicationBackgroundSHA256,candidateSHA);
assert.equal(inv.files['background.js'],candidateSHA);
assert.equal(inv.status,'EXPERIMENTAL_NOT_INSTALLED_RELEASE_BLOCKED');
assert.equal(inv.productionCanAutoDeploy,false);
assert.equal(inv.authenticatedSendsCredited,0);
assert.equal(Object.keys(inv.files).length,14);
for(const [name,digest] of Object.entries(inv.files))
 assert.equal(hash(fs.readFileSync(path.join(root,'application',name))),digest,'app drift '+name);
console.log('QA1666_EXACT_WATCHDOG_SOURCE_PROOF '+JSON.stringify({
 parentSHA256:parentSHA,candidateSHA256:candidateSHA,
 exactPatchLocations:2,originalAndCandidateFunctionBound:true,
 allOtherExecutableCodeIdentical:true,sourceInventoryFiles:14,
 authenticatedSends:0,release:'BLOCKED'
}));
const suite=process.argv[2];
if(!suite)process.exit(0);
const allowed=['qa1385-hosted.cjs','qa1409-native-cas-hosted.cjs',
 'qa1429-native-terminal-hosted.cjs','qa1442-native-boundary-hosted.cjs'];
assert.ok(allowed.includes(suite),'Invalid original native suite');
const file=path.join(__dirname,suite),original=fs.readFileSync(file,'utf8');
const pin='AD7F8B3E8E575479DB446E79AEB38E215A9FF98DFAA0368214075A0F2D579460';
const count=original.split(pin).length-1;
assert.ok(count>0&&count<=5);
const rebound=original.replaceAll(pin,candidateSHA);
assert.equal(rebound.replaceAll(candidateSHA,pin),original,'Original assertions changed');
assert.equal((rebound.match(/assert\./g)||[]).length,(original.match(/assert\./g)||[]).length);
console.log('QA1666_QA132_FROZEN_ASSERTIONS_UNMODIFIED '+JSON.stringify({
 suite,fixtureSHA256:hash(original),sourceSHA256:candidateSHA,sourcePinRebound:count
}));
const m=new Module(file,module);m.filename=file;m.paths=Module._nodeModulePaths(path.dirname(file));m._compile(rebound,file);
