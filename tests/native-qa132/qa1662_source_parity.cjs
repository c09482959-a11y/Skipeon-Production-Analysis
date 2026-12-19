'use strict';
const fs=require('node:fs'),path=require('node:path'),cp=require('node:child_process');
const crypto=require('node:crypto'),assert=require('node:assert/strict'),Module=require('node:module');
const root=path.resolve(__dirname,'../..');
const parentSHA='30E98410DA57A487612FDA8CD34D24F0835C55FC3703595585F70FAE2597F6DD';
const candidateSHA='C984E627C9242D6AC2E1C3FAD7225A27175AD5F9B81C3F0EE18C6A8FAA7B9151';
const hash=s=>crypto.createHash('sha256').update(s).digest('hex').toUpperCase();
const current=fs.readFileSync(path.join(root,'application/background.js'),'utf8');
const parent=cp.execFileSync('git',['-c',
 'safe.directory=F:/SentinelXSetup/Agent/workspace/q1662-held-review-stop-owner',
 '-C',root,'show','9a2e3afa3186805804f4d7c260a82d16628194b9:application/background.js'],
 {windowsHide:true,maxBuffer:4*1024*1024}).toString('utf8');
assert.equal(hash(parent),parentSHA,'Expected QA1661 original owner baseline');
assert.equal(hash(current),candidateSHA,'Exact QA1662 source is different');
assert.ok(!current.includes('\r\n')&&!parent.includes('\r\n'));
const changes=[
 ["const reviewKeys=[\n"+
  "        AUTOMATION_STATE_KEY,AUTOMATION_STOP_KEY,AUTOMATION_EPOCH_KEY,\n"+
  "        'skipeonStopPriorityIntentV1'\n"+
  "    ];\n"+
  "    const exactReviewOwner",
  "const reviewKeys=[\n"+
  "        AUTOMATION_STATE_KEY,AUTOMATION_STOP_KEY,AUTOMATION_EPOCH_KEY,\n"+
  "        'skipeonStopPriorityIntentV1','isRunning'\n"+
  "    ];\n"+
  "    const exactReviewOwner"],
 ["const validControl = control => {\n"+
  "            const live=control?.[AUTOMATION_STATE_KEY];\n"+
  "            return Boolean(live &&\n"+
  "                control[AUTOMATION_STOP_KEY]===false &&",
  "const validControl = control => {\n"+
  "            const live=control?.[AUTOMATION_STATE_KEY];\n"+
  "            return Boolean(live &&\n"+
  "                control.isRunning===true &&\n"+
  "                control[AUTOMATION_STOP_KEY]===false &&"],
 ["const reviewOwnerKeys=[\n"+
  "                AUTOMATION_STATE_KEY,AUTOMATION_STOP_KEY,AUTOMATION_EPOCH_KEY,\n"+
  "                'skipeonStopPriorityIntentV1'\n"+
  "            ];\n"+
  "            const ownsHeldReview",
  "const reviewOwnerKeys=[\n"+
  "                AUTOMATION_STATE_KEY,AUTOMATION_STOP_KEY,AUTOMATION_EPOCH_KEY,\n"+
  "                'skipeonStopPriorityIntentV1','isRunning'\n"+
  "            ];\n"+
  "            const ownsHeldReview"],
 ["const ownsHeldReview=control=>{\n"+
  "                const live=control?.[AUTOMATION_STATE_KEY];\n"+
  "                return Boolean(live &&\n"+
  "                    // A Stop-priority marker",
  "const ownsHeldReview=control=>{\n"+
  "                const live=control?.[AUTOMATION_STATE_KEY];\n"+
  "                return Boolean(live &&\n"+
  "                    control.isRunning===true &&\n"+
  "                    // A Stop-priority marker"]
];
let derived=parent;
for(const [before,after] of changes){
 assert.equal(derived.split(before).length-1,1,'Original owner mismatch or duplicated: '+before.slice(0,35));
 derived=derived.replace(before,after);
}
assert.equal(derived,current,'Unexpected executable source mutation');
const inventory=JSON.parse(fs.readFileSync(path.join(root,'application/SHA256.json'),'utf8'));
assert.equal(inventory.exactSourceCandidate,'QA1662');
assert.equal(inventory.applicationBackgroundSHA256,candidateSHA);
assert.equal(inventory.files['background.js'],candidateSHA);
assert.equal(Object.keys(inventory.files).length,14);
assert.equal(inventory.productionCanAutoDeploy,false);
assert.equal(inventory.authenticatedSendsCredited,0);
for(const [name,digest] of Object.entries(inventory.files))
 assert.equal(hash(fs.readFileSync(path.join(root,'application',name))),digest,
   'Unexpected first-party file change '+name);
console.log('QA1662_EXACT_ORIGINAL_TWO_HELD_REVIEW_OWNER_GUARDS '+JSON.stringify({
  baselineSHA256:parentSHA,candidateSHA256:candidateSHA,
  changedGuardFunctions:2,modifiedExactSourceFragments:4,
  guardedDurableIsRunning:true,otherwiseSameRuntime:true,
  appInventoryFiles:14,physicalSends:0,release:'BLOCKED'
}));
const suite=process.argv[2];
if(!suite)process.exit(0);
const allow=['qa1385-hosted.cjs','qa1409-native-cas-hosted.cjs',
 'qa1429-native-terminal-hosted.cjs','qa1442-native-boundary-hosted.cjs'];
assert.ok(allow.includes(suite),'Unauthorized original QA132 test suite');
const file=path.join(__dirname,suite),original=fs.readFileSync(file,'utf8');
const originalPin='AD7F8B3E8E575479DB446E79AEB38E215A9FF98DFAA0368214075A0F2D579460';
const n=original.split(originalPin).length-1;
assert.ok(n>0&&n<=5,'Expected native fixture SHA pin');
const rebound=original.replaceAll(originalPin,candidateSHA);
assert.equal(rebound.replaceAll(candidateSHA,originalPin),original,'Original assertions changed');
assert.equal((rebound.match(/assert\./g)||[]).length,(original.match(/assert\./g)||[]).length);
console.log('QA1662_NATIVE_ORIGINAL_ASSERTIONS_PRESERVED '+JSON.stringify({
  suite,fixtureSHA256:hash(original),sourceSHA256:candidateSHA,sourcePinsRebound:n
}));
const m=new Module(file,module);m.filename=file;m.paths=Module._nodeModulePaths(path.dirname(file));m._compile(rebound,file);
