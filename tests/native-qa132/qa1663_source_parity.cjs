'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const crypto=require('node:crypto'),cp=require('node:child_process'),Module=require('node:module');
const root=path.resolve(__dirname,'../..');
const originalSHA='C984E627C9242D6AC2E1C3FAD7225A27175AD5F9B81C3F0EE18C6A8FAA7B9151';
const candidateSHA='349D109F9CFD4C79D40E2F80E3ED13F33CEE1078642F900A5D79C678FB504CC3';
const hash=v=>crypto.createHash('sha256').update(v).digest('hex').toUpperCase();
const now=fs.readFileSync(path.join(root,'application/background.js'),'utf8');
const previous=cp.execFileSync('git',[
 '-c','safe.directory=F:/SentinelXSetup/Agent/workspace/q1663-late-session-stop-boundary',
 '-C',root,'show','5b31e442085873489848a5575e2c04baf59bb90c:application/background.js'],
 {windowsHide:true,maxBuffer:4*1024*1024}).toString('utf8');
assert.equal(hash(now),candidateSHA);
assert.equal(hash(previous),originalSHA);
assert.ok(!now.includes('\r\n')&&!previous.includes('\r\n'));
const old="            return validControl(await chrome.storage.local.get(reviewKeys));\n"+
          "        } catch { return false; }\n"+
          "    };\n"+
          "    if (!await exactReviewOwner(s,";
const replacement="            if (!validControl(await chrome.storage.local.get(reviewKeys))) return false;\n"+
 "            // A late emergency Stop may commit while the final local read\n"+
 "            // is pending. Independently revalidate the session Stop after it.\n"+
 "            return validSession(await chrome.storage.session.get(\n"+
 "                'skipeonStopRecoveryFenceV1'));\n"+
 "        } catch { return false; }\n"+
 "    };\n"+
 "    if (!await exactReviewOwner(s,";
assert.equal(previous.split(old).length-1,1,'Expected unique original held-review session owner');
assert.equal(previous.replace(old,replacement),now,'Unexpected source modification');
assert.equal(now.replace(replacement,old),previous,'Exact source patch is not reversible');
const inventory=JSON.parse(fs.readFileSync(path.join(root,'application/SHA256.json'),'utf8'));
assert.equal(inventory.exactSourceCandidate,'QA1663');
assert.equal(inventory.applicationBackgroundSHA256,candidateSHA);
assert.equal(inventory.files['background.js'],candidateSHA);
assert.equal(Object.keys(inventory.files).length,14);
assert.equal(inventory.productionCanAutoDeploy,false);
assert.equal(inventory.authenticatedSendsCredited,0);
for(const [name,digest] of Object.entries(inventory.files))
 assert.equal(hash(fs.readFileSync(path.join(root,'application',name))),digest,'Other application source changed: '+name);
console.log('QA1663_EXACT_SOURCE_LATE_SESSION_STOP_OWNER '+JSON.stringify({
  parentSHA256:originalSHA,candidateSHA256:candidateSHA,
  independentSessionStopAfterFinalLocalRead:true,
  exactOneFragmentPatched:true,remainingExecutableBytesIdentical:true,
  sourceFileInventory:14,authenticatedSends:0,release:'BLOCKED'
}));
const suite=process.argv[2];
if(!suite)process.exit(0);
const approved=['qa1385-hosted.cjs','qa1409-native-cas-hosted.cjs',
 'qa1429-native-terminal-hosted.cjs','qa1442-native-boundary-hosted.cjs'];
assert.ok(approved.includes(suite),'Original QA132 suite not authorized');
const testPath=path.join(__dirname,suite),original=fs.readFileSync(testPath,'utf8');
const oldNative='AD7F8B3E8E575479DB446E79AEB38E215A9FF98DFAA0368214075A0F2D579460';
const n=original.split(oldNative).length-1;
assert.ok(n>0&&n<=5);
const rebound=original.replaceAll(oldNative,candidateSHA);
assert.equal(rebound.replaceAll(candidateSHA,oldNative),original,'Original QA132 assertions changed');
assert.equal((original.match(/assert\./g)||[]).length,(rebound.match(/assert\./g)||[]).length);
console.log('QA1663_ORIGINAL_QA132_ASSERTIONS_UNMODIFIED '+JSON.stringify({suite,sourceSHA256:candidateSHA,originalFixtureSHA256:hash(original),pinsRebound:n}));
const m=new Module(testPath,module);m.filename=testPath;m.paths=Module._nodeModulePaths(path.dirname(testPath));m._compile(rebound,testPath);
