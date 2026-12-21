'use strict';
const fs=require('node:fs'),os=require('node:os'),cp=require('node:child_process'),
 path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../..');
const exact=path.join(__dirname,'popup_regression_tests_frozen.js');
const popup=path.join(root,'application/popup.js');
const html=path.join(root,'application/popup.html');
const sha=f=>crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex').toUpperCase();
assert.equal(sha(exact),'84AE53E37CEF870F6D1A94E18505001E3E394445224AA9D9D8D070933501769D');
assert.equal(sha(popup),'C0FE9C9276A4E512A14F0CE802082FE952499894142A390CF00CAF5F4B1832C5');
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'skipeon-v1154-frozen-original-popup-'));
try {
 fs.mkdirSync(path.join(tmp,'tests'));
 fs.copyFileSync(exact,path.join(tmp,'tests/popup_regression_tests.js'));
 fs.copyFileSync(popup,path.join(tmp,'popup.js'));
 fs.copyFileSync(html,path.join(tmp,'popup.html'));
 const x=cp.spawnSync(process.execPath,[path.join(tmp,'tests/popup_regression_tests.js')],
  {cwd:root,encoding:'utf8',timeout:90000,windowsHide:true,maxBuffer:4*1024*1024});
 assert.ifError(x.error);
 const successes=(x.stdout.match(/^PASS /gm)||[]).length;
 const failures=(x.stderr.match(/^FAIL /gm)||[]).length;
 const expected=[
  'Confirmed Clear delegates canonical queue discard instead of changing only mirror',
  'Durable Stop clears controller, preserves saved sequence and permits modal-free Start'
 ];
 assert.equal(x.status,1,'ORIGINAL_FROZEN_GATE_MUST_NOT_BE_MARKED_GREEN');
 assert.equal(successes,37);
 assert.equal(failures,2);
 for(const name of expected)assert(x.stderr.includes('FAIL '+name),'FROZEN_FAILURE_IDENTITY_DRIFT');
 console.log('V1154_ORIGINAL_POPUP_DIAGNOSTIC_UNWAIVED '+JSON.stringify({
  sourcePopupSHA256:sha(popup),frozenOriginalSHA256:sha(exact),
  originalPassing:37,originalTotal:39,originalRemainingFailed:expected,
  frozenOriginalFileUnmodified:true,release:'RED_BLOCKING',
  publicNativeTestPassingIsNotOriginalReleaseCredit:true
 }));
} finally {fs.rmSync(tmp,{recursive:true,force:true});}
