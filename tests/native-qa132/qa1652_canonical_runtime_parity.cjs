'use strict';
// QA1652 source-exact canonical serializer parity: reference from immutable
// QA1651 Git commit, no browser profile and no Send capability.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const cp=require('node:child_process');
const vm=require('node:vm');
const crypto=require('node:crypto');
const root=path.resolve(__dirname,'../..');
const sha=b=>crypto.createHash('sha256').update(b).digest('hex').toUpperCase();
const parentHash='C49B75505AF0B2BD7EEE8DECDA28388C52FE26C9DA69F136A547788431CD0641';
const candidateHash='E20934D32B91F8CB15FD3B8A170FB7E5D1F4EF0DE02E2AAE895D9BFC023A922B';
const prev=process.argv[2];
const original=prev?fs.readFileSync(prev,'utf8'):
  cp.execFileSync('git',['show','b403e13685049ab6a52527ef9b2fa55b22858934:application/background.js'],
  {cwd:root,encoding:'utf8',windowsHide:true,maxBuffer:8*1024*1024});
const candidate=fs.readFileSync(path.join(root,'application/background.js'),'utf8');
assert.equal(sha(original),parentHash,'Immutable QA1651 source not matched');
assert.equal(sha(candidate),candidateHash,'QA1652 source drift');
const edits=[
 ['await hash((function canonical(x){','await hash((/** @param {unknown} x @returns {unknown} */ function canonical(x){',4],
 ['Object.fromEntries(Object.keys(x).sort().map(k=>[k,canonical(x[k])])):x;',
  'Object.fromEntries(Object.keys(x).sort().map(k=>[k,canonical((/** @type {Record<string, unknown>} */ (x))[k])])):x;',4],
 ['                const stableSchemaJSON = value => {\n                    const sorted = item => Array.isArray(item) ? item.map(sorted)\n                        : item && typeof item===\'object\'\n                            ? Object.fromEntries(Object.keys(item).sort()\n                                .map(key=>[key,sorted(item[key])]))\n                            : item;',
  '                /** @param {unknown} value @returns {string | undefined} */\n                const stableSchemaJSON = value => {\n                    /** @param {unknown} item @returns {unknown} */\n                    const sorted = item => Array.isArray(item) ? item.map(sorted)\n                        : item && typeof item===\'object\'\n                            ? Object.fromEntries(Object.keys(item).sort()\n                                .map(key=>[key,sorted((/** @type {Record<string, unknown>} */ (item))[key])]))\n                            : item;',1],
 ['                const canonicalJSON = value => {\n                    const sorted = item => Array.isArray(item)\n                        ? item.map(sorted)\n                        : item && typeof item === \'object\'\n                            ? Object.fromEntries(Object.keys(item).sort()\n                                .map(key=>[key,sorted(item[key])]))\n                            : item;',
  '                /** @param {unknown} value @returns {string | undefined} */\n                const canonicalJSON = value => {\n                    /** @param {unknown} item @returns {unknown} */\n                    const sorted = item => Array.isArray(item)\n                        ? item.map(sorted)\n                        : item && typeof item === \'object\'\n                            ? Object.fromEntries(Object.keys(item).sort()\n                                .map(key=>[key,sorted((/** @type {Record<string, unknown>} */ (item))[key])]))\n                            : item;',1],
 ['                const stablePausedJSON = value => {\n                    const sorted = item => Array.isArray(item) ? item.map(sorted)\n                        : item && typeof item===\'object\'\n                            ? Object.fromEntries(Object.keys(item).sort()\n                                .map(key=>[key,sorted(item[key])]))\n                            : item;',
  '                /** @param {unknown} value @returns {string | undefined} */\n                const stablePausedJSON = value => {\n                    /** @param {unknown} item @returns {unknown} */\n                    const sorted = item => Array.isArray(item) ? item.map(sorted)\n                        : item && typeof item===\'object\'\n                            ? Object.fromEntries(Object.keys(item).sort()\n                                .map(key=>[key,sorted((/** @type {Record<string, unknown>} */ (item))[key])]))\n                            : item;',1],
 ['                const stableMirrorJSON = value => {\n                    const sorted = item => Array.isArray(item) ? item.map(sorted)\n                        : item && typeof item === \'object\'\n                            ? Object.fromEntries(Object.keys(item).sort()\n                                .map(key=>[key,sorted(item[key])]))\n                            : item;',
  '                /** @param {unknown} value @returns {string | undefined} */\n                const stableMirrorJSON = value => {\n                    /** @param {unknown} item @returns {unknown} */\n                    const sorted = item => Array.isArray(item) ? item.map(sorted)\n                        : item && typeof item === \'object\'\n                            ? Object.fromEntries(Object.keys(item).sort()\n                                .map(key=>[key,sorted((/** @type {Record<string, unknown>} */ (item))[key])]))\n                            : item;',1]
];
let reconstructed=original;
for(const [before,after,n] of edits){
 assert.equal(reconstructed.split(before).length-1,n,'Source edit count drift');
 reconstructed=reconstructed.split(before).join(after);
}
assert.equal(reconstructed,candidate,'Only exact typed canonicalization edits permitted');
function get(source,name){
 const pattern=new RegExp('const '+name+' = (value => \\{[\\s\\S]*?\\n {16}\\};)');
 const match=source.match(pattern);
 assert.ok(match,'Missing canonical function '+name);
 assert.equal((source.match(new RegExp('const '+name+' = ','g'))||[]).length,1);
 return vm.runInNewContext('('+match[1].replace(/;$/,'')+')');
}
const names=['canonicalJSON','stablePausedJSON','stableMirrorJSON','stableSchemaJSON'];
const values=[undefined,null,false,true,0,-0,1,19,NaN,Infinity,-Infinity,'','x','abc',[],[3,2,1],{}, {z:1,a:2},
 {z:{b:7,a:3},a:[{z:3,a:2},{b:1}]},['x',{b:2,a:1}], {nested:[{third:3,first:1,second:2},null]},
 {string:'\u00e9',newlines:'a\nb',code:'  xyz  '}, {empty:null,truth:true,finite:1.5},[{arr:[4,3,2]},[{b:2,a:1}]]];
for(let i=0;i<44;i++) values.push({
  last:i, first:{z:i+1,a:[i,null,'x']},
  middle:[{right:i+2,left:i-2}, {b:false,a:true}], seq:i%3
});
let comparisons=0;
for(const name of names){
 const a=get(original,name),b=get(candidate,name);
 for(const value of values){
  let left,right,lerr=null,rerr=null;
  try{left=a(value);}catch(err){lerr=String(err);}
  try{right=b(value);}catch(err){rerr=String(err);}
  assert.equal(rerr,lerr,'Failure-path drift '+name);
  assert.equal(right,left,'Canonical outcome drift '+name);
  comparisons++;
 }
 const first=b({z:{b:2,a:1},a:3});
 const second=b({a:3,z:{a:1,b:2}});
 assert.equal(first,second,'Key-order independence '+name);
 comparisons++;
}
assert.ok(comparisons>=250);
const mutated=candidate.replace('Object.keys(item).sort()','Object.keys(item)');
assert.notEqual(mutated,candidate,'Mutation must be source-visible');
const afterMut=get(mutated,'canonicalJSON');
assert.notEqual(afterMut({z:2,a:1}),get(candidate,'canonicalJSON')({z:2,a:1}),
 'Key-order behavioral mutant must be detected');
console.log('QA1652_CANONICAL_SOURCE_PARITY '+JSON.stringify({
 baselineSHA256:parentHash,sourceSHA256:candidateHash,
 functions:names,comparisons,fullSourceExactReconstruction:true,
 keyOrderMutantKilled:true,authenticatedSends:0,release:'BLOCKED'
}));
