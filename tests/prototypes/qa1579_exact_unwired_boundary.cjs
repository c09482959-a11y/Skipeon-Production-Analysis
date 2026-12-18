'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),zlib=require('node:zlib');
const root=path.resolve(__dirname,'../..');
const src=fs.readFileSync(path.join(root,'application/background.js'));
const original=zlib.gunzipSync(fs.readFileSync(path.join(__dirname,'qa630_unwired_original_source.txt.gz')));
const hash=b=>crypto.createHash('sha256').update(b).digest('hex').toUpperCase();
assert.equal(hash(original),'8CE1856F8E1CE686D53C67C6088697B11E5D7E7D99D792AF69391350CDB7BF0E');
assert.ok(original.includes(Buffer.from('async function qa630PrototypePreparedSuccessorOneShot(')));
assert.ok(!src.includes(Buffer.from('qa630PrototypePreparedSuccessorOneShot')));
const typed=require('../native-qa132/qa1592_exact_type_only_insertion_manifest.json');
assert.equal(hash(src),typed.candidateBackgroundSHA256);
let priorText=src.toString('utf8');
for(const {anchor,inserted} of typed.insertions){
 const exact=inserted+anchor;
 assert.equal(priorText.split(exact).length-1,1,'native source JSDoc restoration boundary changed');
 priorText=priorText.replace(exact,anchor);
}
const prior=Buffer.from(priorText,'utf8');
assert.equal(hash(prior),typed.previousBackgroundSHA256,'native source restoration must be byte-exact');
const anchor=Buffer.from('// QA813 isolated PROTOTYPE ONLY: post-archive READY next-message native');
const at=prior.indexOf(anchor);
assert.ok(at>0);
assert.equal(hash(Buffer.concat([prior.subarray(0,at),original,prior.subarray(at)])),'20D29485DE6ABD8248D7A962FF4704583FB8FC8FF3CDB45F6EE302536FB2CD18');
assert.equal(hash(src),'F2AE77AB829588F2989D18F7E2FBE83E72D8CD8CC76740B493D23DEB80B6E549');
console.log(JSON.stringify({schema:'qa1579-lossless-unwired-prototype-extraction-v1',archiveSHA256:hash(original),originalSourceSHA256:'20D29485DE6ABD8248D7A962FF4704583FB8FC8FF3CDB45F6EE302536FB2CD18',candidateSourceSHA256:hash(src),exactRestoration:true,prototypeNotCallableAtRuntime:true,release:'BLOCKED'}));
