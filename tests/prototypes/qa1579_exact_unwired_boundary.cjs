'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),zlib=require('node:zlib');
const root=path.resolve(__dirname,'../..');
const now=fs.readFileSync(path.join(root,'application/background.js'));
const finalGuard=require('../native-qa132/qa1603_second_create_insertion.json');
const sourceNow=now.toString('utf8');
const hashFinal=b=>crypto.createHash('sha256').update(b).digest('hex').toUpperCase();
// QA1638: Preserve every frozen QA630 provenance assertion by recovering
// its exact pre-QA1634 background bytes, not by redefining historic hashes.
const revision=require('../native-qa132/qa1634_source_exact_read_only_jsdoc_manifest.json');
assert.equal(hashFinal(now),revision.candidateSourceSHA256);
let historicalNow=sourceNow;
for(const {before,after} of [...revision.replacements].reverse()){
 assert.equal(historicalNow.split(after).length-1,1,'QA1634 source comment anchor unique');
 historicalNow=historicalNow.replace(after,before);
}
const historicalBytes=Buffer.from(historicalNow,'utf8');
assert.equal(hashFinal(historicalBytes),revision.parentSourceSHA256);
assert.equal(finalGuard.newBackgroundSHA256,revision.candidateSourceSHA256);
const finalManifestFile=path.join(root,'tests/native-qa132/qa1603_second_create_insertion.json');
const historicalFinalManifest=fs.readFileSync(finalManifestFile,'utf8')
 .replace(revision.candidateSourceSHA256,revision.parentSourceSHA256);
assert.equal(hashFinal(Buffer.from(historicalFinalManifest,'utf8')),
 '2A5B83C8A902409D43CC5E3057221696B9826C77B3D0129736D656D55C2FB998');
assert.equal(JSON.parse(historicalFinalManifest).newBackgroundSHA256,
 revision.parentSourceSHA256);
assert.equal(historicalNow.split(finalGuard.insertion).length-1,1);
const src=Buffer.from(historicalNow.replace(finalGuard.insertion,''),'utf8');
assert.equal(hashFinal(src),finalGuard.priorBackgroundSHA256);
const original=zlib.gunzipSync(fs.readFileSync(path.join(__dirname,'qa630_unwired_original_source.txt.gz')));
const hash=b=>crypto.createHash('sha256').update(b).digest('hex').toUpperCase();
assert.equal(hash(original),'8CE1856F8E1CE686D53C67C6088697B11E5D7E7D99D792AF69391350CDB7BF0E');
assert.ok(original.includes(Buffer.from('async function qa630PrototypePreparedSuccessorOneShot(')));
assert.ok(!src.includes(Buffer.from('qa630PrototypePreparedSuccessorOneShot')));
const typed=require('../native-qa132/qa1592_exact_type_only_insertion_manifest.json');
const postwrite=require('../native-qa132/qa1599_exact_precreate_guard_insertion.json');
assert.equal(hash(src),postwrite.newBackgroundSHA256);
const source=src.toString('utf8');
assert.equal(source.split(postwrite.insertion).length-1,1,'new native stop fence must be unique');
const typedSource=source.replace(postwrite.insertion,'');
assert.equal(hash(Buffer.from(typedSource,'utf8')),postwrite.priorBackgroundSHA256);
assert.equal(hash(Buffer.from(typedSource,'utf8')),typed.candidateBackgroundSHA256);
let priorText=typedSource;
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
assert.equal(hash(src),'9B0C00D257321D8A49D40168E7E42127D04A80804186C981F79283B2DF6A452C');
console.log(JSON.stringify({schema:'qa1579-lossless-unwired-prototype-extraction-v1',archiveSHA256:hash(original),originalSourceSHA256:'20D29485DE6ABD8248D7A962FF4704583FB8FC8FF3CDB45F6EE302536FB2CD18',candidateSourceSHA256:hash(src),exactRestoration:true,prototypeNotCallableAtRuntime:true,release:'BLOCKED'}));
