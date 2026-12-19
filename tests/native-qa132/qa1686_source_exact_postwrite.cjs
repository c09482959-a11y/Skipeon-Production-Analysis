'use strict';
const fs=require('node:fs'),path=require('node:path'),cp=require('node:child_process'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const root=path.resolve(__dirname,'../..');
const hash=b=>crypto.createHash('sha256').update(b).digest('hex').toUpperCase();
const oldSHA='3718F69280F5A51C3C8C9DF20E0F3804133AE36931D4E26DA48B0004FEBDF65A';
const candidateSHA='EAC7B9AE4648A1939A27C07125822ACE9BB00856DDAB872E2BE391ABB23C5FDE';
const prior=cp.execFileSync('git',['show',
'2bab1b4c518eb72892de9526078e3ec8ca262b24:application/background.js'],
{cwd:root,windowsHide:true,maxBuffer:6*1024*1024,timeout:22000});
const now=fs.readFileSync(path.join(root,'application/background.js'));
assert.equal(hash(prior),oldSHA,'QA1682 exact source identity changed');
assert.equal(hash(now),candidateSHA,'QA1686 exact source SHA mismatch');
const source=now.toString('utf8');
const marker='async function exactReadyPostwriteOwner(next, stillOwned) {\n';
const insertion=`        // Equal absent/blank durable epochs are not evidence of a running
        // owner. Reject malformed postimages before any Chrome read.
        if (!next || next.status !== 'RUNNING' ||
            typeof next.runEpoch !== 'string' || !next.runEpoch ||
            next.runEpoch !== next.runEpoch.trim() ||
            typeof stillOwned !== 'function') return false;
`;
assert.equal(source.split(marker+insertion).length-1,1);
assert.equal(source.replace(marker+insertion,marker),prior.toString('utf8'),
'Only one exact production postwrite guard is authorized');
const m=JSON.parse(fs.readFileSync(path.join(root,'application/SHA256.json'),'utf8'));
assert.equal(m.exactSourceCandidate,'QA1686');
assert.equal(m.applicationBackgroundSHA256,candidateSHA);
assert.equal(m.files['background.js'],candidateSHA);
assert.equal(m.status,'EXPERIMENTAL_NOT_INSTALLED_RELEASE_BLOCKED');
assert.equal(m.productionCanAutoDeploy,false);
assert.equal(m.authenticatedSendsCredited,0);
assert.equal(Object.keys(m.files).length,14);
for(const [p,digest] of Object.entries(m.files))
 assert.equal(hash(fs.readFileSync(path.join(root,'application',p))),digest,
 'App inventory mismatch: '+p);
assert.equal(m.files['popup.js'],'45DE176071F56595D42843ABF9FD51DBA99AF5C2BE98DFEAD5480E63C80E206D');
for(const [lane,digest] of Object.entries({
 ORIGINAL:'D490113A0BEF31A8D1BFAEE787A6650D9F11AA4FDFCA9EA19E52DDC1BCDF281D',
 ADAPTED:'9372478DC7999E7C6FB0A4E89CE1A02F49DF8EEE1E4EA99E9C99B7AD449A995C'
}))assert.equal(hash(fs.readFileSync(path.join(root,'tests/g16',lane,'queue_regression_tests.js'))),digest);
console.log('QA1686_PINNED_SOURCE_REVERSIBLE_POSTWRITE_GUARD '+JSON.stringify({
 originalSHA256:oldSHA,candidateSHA256:candidateSHA,originalFixturesImmutable:true,
 onlyPostwritePrecheckChanged:true,applicationFiles:14,autoInstall:false,physicalSends:0,
 release:'BLOCKED'}));