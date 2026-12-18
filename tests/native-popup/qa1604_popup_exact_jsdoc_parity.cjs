'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),
crypto=require('node:crypto'),vm=require('node:vm');
const root=path.resolve(__dirname,'../..');
const m=require('./qa1604_exact_parameter_contract_manifest.json');
const current=fs.readFileSync(path.join(root,'application/popup.js'),'utf8');
const sha=x=>crypto.createHash('sha256').update(x).digest('hex').toUpperCase();
assert.equal(sha(current),m.candidatePopupSHA256);
let old=current;
for(const {anchor,inserted} of m.insertions){
 const exact=inserted+anchor;
 assert.equal(old.split(exact).length-1,1,'exact JSDoc insertion must be unique');
 assert.equal(inserted.replace(/\/\*\*[\s\S]*?\*\//g,'').trim(),'','only JSDoc comments allowed');
 old=old.replace(exact,anchor);
}
assert.equal(sha(old),m.previousPopupSHA256,'popup source must restore byte-exact');
new vm.Script(old,{filename:'prior-popup.js'});
new vm.Script(current,{filename:'typed-popup.js'});
console.log('QA1604_POPUP_EXACT_PARITY '+JSON.stringify({
  candidatePopupSHA256:m.candidatePopupSHA256,
  previousPopupSHA256:m.previousPopupSHA256,
  identicalExecutableTokensByConstructiveProof:true,
  exactOriginalRestored:true,addedJSDocBlocks:m.insertions.length,
  physicalSends:0,release:'BLOCKED'
}));
