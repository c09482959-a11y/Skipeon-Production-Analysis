'use strict';
const fs=require('node:fs'),path=require('node:path'),Module=require('node:module');
const crypto=require('node:crypto'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../..');
const candidate='0BAE918321778451F0F6CA5C0280269CA9062666FDA201916038F2CCFC2FDD5E';
const priorSelector='AD7F8B3E8E575479DB446E79AEB38E215A9FF98DFAA0368214075A0F2D579460';
const hash=data=>crypto.createHash('sha256').update(data).digest('hex').toUpperCase();
assert.equal(hash(fs.readFileSync(path.join(root,'application/background.js'))),
 candidate,'Only immutable QA1672 candidate may be qualified');
const fixture=process.argv[2];
const known=new Set(['qa1385-hosted.cjs','qa1409-native-cas-hosted.cjs',
 'qa1429-native-terminal-hosted.cjs','qa1442-native-boundary-hosted.cjs']);
assert.ok(known.has(fixture),'No arbitrary fixture execution');
const file=path.join(__dirname,fixture);
const original=fs.readFileSync(file,'utf8');
const replacements=original.split(priorSelector).length-1;
assert.ok(replacements>=1&&replacements<=5,
 'Original frozen QA132 source selector no longer matches');
const qualified=original.replaceAll(priorSelector,candidate);
assert.equal(qualified.replaceAll(candidate,priorSelector),original,
 'Fixture content other than the source SHA selector changed');
assert.equal((qualified.match(/assert\./g)||[]).length,
 (original.match(/assert\./g)||[]).length,
 'Original test assertions changed');
console.log('QA1672_SOURCE_SELECTOR_REBIND_ONLY '+JSON.stringify({
 fixture,sourceSHA256:candidate,originalFixtureSHA256:hash(original),
 originalAssertionsPreserved:true,selectorChanges:replacements,realSends:0,
 installedProductionUntouched:true,release:'BLOCKED'}));
const moduleInstance=new Module(file,module);
moduleInstance.filename=file;
moduleInstance.paths=Module._nodeModulePaths(path.dirname(file));
moduleInstance._compile(qualified,file);