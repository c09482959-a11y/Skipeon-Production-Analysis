'use strict';
const fs=require('node:fs'),path=require('node:path'),cp=require('node:child_process'),
 crypto=require('node:crypto'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../..'),src=path.join(root,'application/background.js'),
 popup=path.join(root,'application/popup.js'),manifest=path.join(root,'application/SHA256.json');
const expected='03A1C268E1DCA3101D1233E0E5B01C671A433189255E066434FEBD99C43F5711';
const base='E301F48F3B5CCCCE6AD618818182767887DA0FE7551DA9FD946A5C9A73AABE28';
const sha=b=>crypto.createHash('sha256').update(b).digest('hex').toUpperCase();
const source=fs.readFileSync(src);
assert.equal(sha(source),expected,'Source must be the isolated QA1693C candidate');
const old=cp.execFileSync('git',['show','dc9b85e8fa58188ae23e23efa308b3c5ebe201b0:application/background.js'],
 {cwd:root,windowsHide:true,timeout:25000,maxBuffer:4*1024*1024});
assert.equal(sha(old),base,'Previous immutable source must retain original SHA256');
let restored=source.toString('utf8');
const reversible=[
 {start:'   const check=await chrome.storage.local.get(keys);',
  end:"   return {schema:'QA1400_NATIVE_CAS_RESERVED_UNCERTAIN_V1'",
  anchor:"   const stop=await chrome.storage.session.get('skipeonStopRecoveryFenceV1');",
  referenceCount:10,owner:true},
 {start:'   const check=await chrome.storage.local.get(stops);',
  end:"   return {schema:'QA1422_NATIVE_TERMINAL_CREDIT_COMMITTED_V1'",
  anchor:'   const check=await chrome.storage.local.get(stops);',
  referenceCount:5,owner:false}
];
for(const patch of reversible){
 const a=restored.indexOf(patch.start),b=restored.indexOf(patch.end,a);
 assert.ok(a>=0&&b>a,'QA1693C source-bound original function markers changed');
 let region=restored.slice(a,b);
 const typed="   const readbackLedger=/** @type {(QA132DurableLedger & QA132StoredLedgerExtension) | null} */ (check?.[key] ?? null);";
 if(patch.owner){
  const owner="   const readbackNativeBoundOwner=readbackLedger?.nativeBoundOwner;\n";
  assert.equal(region.split(owner).length,2,'Exactly one current-source retained native owner');
  region=region.replace(owner,'');
  region=region.replace('!readbackNativeBoundOwner','!readbackLedger?.nativeBoundOwner')
   .replace('Object.keys(readbackNativeBoundOwner)','Object.keys(readbackLedger.nativeBoundOwner)')
   .replace('readbackNativeBoundOwner[k]','readbackLedger.nativeBoundOwner[k]');
 }
 const binding=patch.anchor+'\n'+typed;
 assert.equal(region.split(binding).length,2,'Only one verified typed readback alias was introduced');
 region=region.replace(binding,patch.anchor);
 assert.equal(region.split('readbackLedger').length-1,patch.referenceCount,
  'Original source property reads altered or additional runtime logic inserted');
 region=region.replaceAll('readbackLedger','check[key]');
 restored=restored.slice(0,a)+region+restored.slice(b);
}
assert.equal(restored,old.toString('utf8'),'Source contains an unapproved runtime change');
const m=JSON.parse(fs.readFileSync(manifest,'utf8'));
assert.equal(m.exactSourceCandidate,'QA1693C');
assert.equal(m.applicationBackgroundSHA256,expected);
assert.equal(m.files['background.js'],expected);
assert.equal(m.files['popup.js'],'DE398BA9E5A62F2D794A392063CC881CAD006A8CFE4A4D967BC41C30CCE21305');
assert.equal(sha(fs.readFileSync(popup)),m.files['popup.js']);
assert.equal(m.productionCanAutoDeploy,false);
assert.equal(m.authenticatedSendsCredited,0);
assert.equal(Object.keys(m.files).length,14,'No application file omitted');
for(const [name,expectedSha] of Object.entries(m.files)){
 const file=path.join(root,'application',name);
 assert.equal(sha(fs.readFileSync(file)),expectedSha,'14-file immutable source inventory mismatch: '+name);
}
for(const [lane,pinned] of Object.entries({
 ORIGINAL:'D490113A0BEF31A8D1BFAEE787A6650D9F11AA4FDFCA9EA19E52DDC1BCDF281D',
 ADAPTED:'9372478DC7999E7C6FB0A4E89CE1A02F49DF8EEE1E4EA99E9C99B7AD449A995C'}))
 assert.equal(sha(fs.readFileSync(path.join(root,'tests/g16',lane,'queue_regression_tests.js'))),pinned);
console.log('QA1693C_SOURCE_EXACT_REVERSIBLE_TWO_NATIVE_LEDGER_READBACKS '+JSON.stringify({
 sourceSHA256:expected,immutablePreimageSHA256:base,
 originalSourceRecoveredExactly:true,readbackAliasCount:2,originalOwnerReadReferences:15,
 originalG16FixturesUntouched:true,completeApplicationInventory:14,
 noPhysicalSend:true,noAutoInstall:true,release:'BLOCKED'
}));
