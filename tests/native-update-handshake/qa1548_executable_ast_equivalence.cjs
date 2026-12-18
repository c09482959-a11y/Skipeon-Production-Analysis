'use strict';
// Strict executable AST identical: typed JSDoc may not alter a single
// expression, statement, branch, assignment, or security-bearing call.
const assert=require('node:assert/strict'),fs=require('node:fs');
const crypto=require('node:crypto'),path=require('node:path');
// Resolve against the checked-out repository CWD, not this test file's own
// directory or a bare package name. npm ci already pinned this parser.
const espree=require(path.resolve(process.argv[2])),oldFile=process.argv[3],newFile=process.argv[4];
assert(oldFile&&newFile);
const parse=f=>espree.parse(fs.readFileSync(f,'utf8'),
 {ecmaVersion:'latest',sourceType:'script',range:false,loc:false,comment:false,tokens:false});
const orig=parse(oldFile),typed=parse(newFile);
function normalized(x){
 if(Array.isArray(x))return x.map(normalized);
 if(!x||typeof x!=='object')return x;
 const n={};
 for(const [k,v] of Object.entries(x)){
  if(['start','end','loc','range','comments','tokens','parenthesized','leadingComments','trailingComments'].includes(k))continue;
  n[k]=normalized(v);
 }
 return n;
}
assert.deepEqual(normalized(typed),normalized(orig),
 'FAIL CLOSED: typed update handshake executable AST differs from original');
const sha=f=>crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex').toUpperCase();
const report={schema:'QA1548-JSDoc-update-handshake-byte-for-byte-executable-AST-equivalence-v1',
 originalSHA256:sha(oldFile),candidateSHA256:sha(newFile),
 identicalExecutableAST:true,noStatementExpressionOrBranchChanged:true,
 moduleUpdateOwnerSecurityUnchanged:true,physicalAuthenticatedSends:0,release:'BLOCKED'};
console.log('QA1548_HANDSHAKE_AST_IDENTICAL '+JSON.stringify(report));
