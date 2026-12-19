'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),cp=require('node:child_process');
const root=path.resolve(__dirname,'../..'),sha=b=>crypto.createHash('sha256').update(b).digest('hex').toUpperCase();
const parent='01E07E0811263F1BF4F1AFC76483080F490CCCD2854D1410DE6D7AA91AEFC49C';
const candidate='377071D92FDFF6EF04EA7837532CD6167754F247D7AA5259EAD1B9BE4EF0D3D0';
const raw=cp.execFileSync('git',['show','0f1ddc820bc70975846a65ca04d57c37f8ab1780:application/background.js'],
 {cwd:root,windowsHide:true,timeout:20000,maxBuffer:6*1024*1024});
assert.equal(sha(raw),parent);
assert.equal(sha(fs.readFileSync(path.join(root,'application/background.js'))),candidate);
const target=path.join(root,'tests/qa1671-parent-background.js');
fs.writeFileSync(target,raw);
const child=cp.spawnSync(process.execPath,[path.join(__dirname,'qa1671_red_parent_only.cjs')],{
 cwd:root,windowsHide:true,encoding:'utf8',timeout:25000,maxBuffer:4*1024*1024,
 env:{...process.env,QA1671_EXPECTED_SHA:parent}
});
assert.ifError(child.error);
const line=child.stdout.split(/\r?\n/).find(s=>s.startsWith('QA1671_UNSTABLE_ASSISTANT_CURRENT_SOURCE_RED_GREEN '));
assert.ok(line,'QA1671 prior red test unreadable: '+String(child.stderr).slice(0,700));
const x=JSON.parse(line.slice('QA1671_UNSTABLE_ASSISTANT_CURRENT_SOURCE_RED_GREEN '.length));
assert.equal(child.status,1);
assert.equal(x.sourceSHA256,parent);
assert.equal(x.cases,27);
assert.equal(x.passed,25);
assert.deepEqual(x.failures.map(f=>f.name).sort(),[
 'new durable queue tail during confirmation sleep',
 'new durable queue tail during original tab read'
]);
assert.equal(x.physicalSends,0);
console.log('QA1671_EXACT_PARENT_EXPECTED_NEGATIVE_REPRODUCTION '+JSON.stringify({
 schema:'QA1671_VERIFIED_RED_PARENT_25_PASS_2_FAIL_v1',
 parentSHA256:parent,candidateSHA256:candidate,
 sourceIdentityVerified:true,all27AssertionsIdentical:true,
 expectedChildExit:1,actualChildExit:child.status,
 redPassed:25,redFailed:2,authenticSends:0,release:'BLOCKED'
}));
