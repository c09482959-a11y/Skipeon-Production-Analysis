'use strict';
const fs=require('node:fs'),path=require('node:path'),cp=require('node:child_process'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const root=path.resolve(__dirname,'../..'),oldSHA='EAC7B9AE4648A1939A27C07125822ACE9BB00856DDAB872E2BE391ABB23C5FDE',currentSHA='E301F48F3B5CCCCE6AD618818182767887DA0FE7551DA9FD946A5C9A73AABE28';
const hash=b=>crypto.createHash('sha256').update(b).digest('hex').toUpperCase();
const previous=cp.execFileSync('git',['show','f13bcb396a3dc666512800f3f9163419edc8cf21:application/background.js'],{cwd:root,timeout:30000,windowsHide:true,maxBuffer:6*1024*1024});
const source=fs.readFileSync(path.join(root,'application/background.js'));
assert.equal(hash(previous),oldSHA,'Base QA1686 source mismatch');
assert.equal(hash(source),currentSHA,'QA1687 actual staged source mismatch');
let expected=previous.toString('utf8');
const patches=[["                }).filter(Boolean);\n                nodes.push(turn);","                }).filter((node) => node !== null);\n                nodes.push(turn);",2],["                }).filter(Boolean)\n                // A transient ancillary toast","                }).filter((entry) => entry !== null)\n                // A transient ancillary toast",3],["                    }).filter(Boolean)\n                : [];\n            const lastAccessibilityUserIndex","                    }).filter((entry) => entry !== null)\n                : [];\n            const lastAccessibilityUserIndex",1],["                        selection.removeAllRanges();","                        if (!selection) return false;\n                        selection.removeAllRanges();",2],["                if (Number.isSafeInteger(baselineMaxUserTurnOrdinal) &&\n                    Number.isSafeInteger(identity.ordinal) &&","                if (Number.isSafeInteger(baselineMaxUserTurnOrdinal) &&\n                    typeof identity.ordinal === 'number' &&\n                    Number.isSafeInteger(identity.ordinal) &&",1],["                    if (!owns() || !created ||\n                        !Number.isInteger(created.id) || created.id<1 ||","                    if (!owns() || !created ||\n                        typeof created.id !== 'number' ||\n                        !Number.isInteger(created.id) || created.id<1 ||",1],["                    const reason=response?.[0]?.result?.reason;","                    // An explicitly false renderer receipt is not an\n                    // object with failure details. Fail closed without\n                    // probing a property on a boolean or unknown result.\n                    const rendererResult=response?.[0]?.result;\n                    const reason=rendererResult &&\n                        typeof rendererResult==='object' &&\n                        'reason' in rendererResult\n                        ? rendererResult.reason : null;",1]];
for(const [oldText,newText,expectedCount] of patches){
 const actualCount=expected.split(oldText).length-1;
 assert.equal(actualCount,expectedCount,'Patch context or occurrence drift');
 expected=expected.split(oldText).join(newText);
}
assert.equal(expected,source.toString('utf8'),'Source changed outside exact seven source repairs');
const inv=JSON.parse(fs.readFileSync(path.join(root,'application/SHA256.json'),'utf8'));
assert.equal(inv.exactSourceCandidate,'QA1687');
assert.equal(inv.applicationBackgroundSHA256,currentSHA);
assert.equal(inv.productionCanAutoDeploy,false);
assert.equal(inv.authenticatedSendsCredited,0);
assert.equal(Object.keys(inv.files).length,14);
for(const [name,digest] of Object.entries(inv.files))assert.equal(hash(fs.readFileSync(path.join(root,'application',name))),digest,'Asset drift '+name);
for(const [name,digest] of Object.entries({ORIGINAL:'D490113A0BEF31A8D1BFAEE787A6650D9F11AA4FDFCA9EA19E52DDC1BCDF281D',ADAPTED:'9372478DC7999E7C6FB0A4E89CE1A02F49DF8EEE1E4EA99E9C99B7AD449A995C'}))
 assert.equal(hash(fs.readFileSync(path.join(root,'tests/g16',name,'queue_regression_tests.js'))),digest,'Frozen G16 assertion changed');
console.log('QA1687_SEVEN_REVERSIBLE_SOURCE_REPAIRS_EXACT '+JSON.stringify({originalSHA256:oldSHA,candidateSHA256:currentSHA,modifiedFunctionsOrSites:11,sourcePatchGroups:patches.length,sourceExact:true,originalG16Unchanged:true,all14AssetsVerified:true,noPhysicalSends:true,release:'BLOCKED'}));
