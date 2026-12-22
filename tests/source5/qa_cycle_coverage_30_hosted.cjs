'use strict';
const fs=require('node:fs'),vm=require('node:vm'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const [lane]=process.argv.slice(2);
const freshPath=require('node:path').resolve('application','background.js');
assert(['PRIMARY','IDENTICAL'].includes(lane));
const sha=x=>crypto.createHash('sha256').update(x).digest('hex').toUpperCase();
const fresh=fs.readFileSync(freshPath,'utf8');
const historicUnsafeFunction="function provableCycleCoverage(state) {\n    if (!state || state.cycleCoverageComplete === false) return false;\n    const source = state.sourceSequence;\n    const admitted = state.repeatSequence;\n    if (!Array.isArray(source) || !Array.isArray(admitted) ||\n        admitted.length === 0 || source.length !== admitted.length) {\n        return false;\n    }\n    // New runs explicitly admit a length-preserving variable-resolved\n    // template. A true coverage flag does not waive the required count\n    // equality; it only permits the intentional resolved text difference.\n    // A persisted true coverage flag cannot waive existence or validity\n    // of a command at ANY ordinal. Array.from visits sparse array holes;\n    // legacy Array.every silently skipped them and admitted false coverage.\n    // Original templates may contain unresolved variable placeholders,\n    // while a committed true flag legitimately admits different resolved\n    // bytes. Require a dense nonempty string at both matching ordinals.\n    if (!Array.from(source).every((message, index) =>\n        typeof message === 'string' && message.trim().length > 0 &&\n        typeof admitted[index] === 'string' &&\n        admitted[index].trim().length > 0)) return false;\n    if (state.cycleCoverageComplete === true) return true;\n    // A missing historical flag has no trustworthy variable resolution\n    // commitment. Require exact contents for conservative requalification.\n    return source.every((message, i) => message === admitted[i]);\n}";
const exactRepairedFunction="function provableCycleCoverage(state) {\n    if (!state || state.cycleCoverageComplete === false) return false;\n    const source = state.sourceSequence;\n    const admitted = state.repeatSequence;\n    if (!Array.isArray(source) || !Array.isArray(admitted) ||\n        admitted.length === 0 || source.length !== admitted.length) {\n        return false;\n    }\n    // Cycle coverage must come from OWN source and template data. Indexing\n    // an ordinary or sparse Array may read a prototype-supplied prompt,\n    // while Array.from and Array.every can invoke an accessor or custom\n    // iterator. None of these can establish completion of a physical Send.\n    // Read both ordinals once from their own DATA descriptors. For historic\n    // runs without a true admission flag, compare the captured strings\n    // byte-for-byte and never read the original arrays again.\n    for (let index=0; index<source.length; index++) {\n        let sourceSlot, admittedSlot;\n        try {\n            sourceSlot=Object.getOwnPropertyDescriptor(source,index);\n            admittedSlot=Object.getOwnPropertyDescriptor(admitted,index);\n        } catch { return false; }\n        if (!sourceSlot || !admittedSlot ||\n            !Object.hasOwn(sourceSlot,'value') ||\n            !Object.hasOwn(admittedSlot,'value') ||\n            typeof sourceSlot.value!=='string' ||\n            typeof admittedSlot.value!=='string' ||\n            sourceSlot.value.trim().length===0 ||\n            admittedSlot.value.trim().length===0) return false;\n        if (state.cycleCoverageComplete !== true &&\n            sourceSlot.value!==admittedSlot.value) return false;\n    }\n    return true;\n}";
const start=fresh.indexOf('function provableCycleCoverage(');
const end=fresh.indexOf('\n}',start)+2;
assert(start>0&&end>start);
assert.equal(fresh.slice(start,end),exactRepairedFunction,'EXACT_COVERAGE_FUNCTION_NOT_PINNED');
const prior=fresh.slice(0,start)+historicUnsafeFunction+fresh.slice(end);
assert.equal(sha(extract(prior)),"65E079F30B5C98A5DA06A57C157DE6CFC232FC527C3FB60BD20E0A500670B6C6",'UNSAFE_FUNCTION_SHA_MISMATCH');
assert.equal(prior.slice(0,start),fresh.slice(0,start));
assert.equal(prior.slice(start+historicUnsafeFunction.length),fresh.slice(end));
assert.equal(sha(fresh),'BF24B7F0D384DE504101452C19485CE01FFD58566CDDA1D3954A09B962922742');
assert.equal(sha(extract(prior)),'65E079F30B5C98A5DA06A57C157DE6CFC232FC527C3FB60BD20E0A500670B6C6');
function extract(full) {
 const a=full.indexOf('function provableCycleCoverage('),b=full.indexOf('\n}',a)+2;
 assert(a>0&&b>a);
 return full.slice(a,b);
}
const oldCtx=vm.createContext({}),newCtx=vm.createContext({});
vm.runInContext(extract(prior),oldCtx);vm.runInContext(extract(fresh),newCtx);
function state(source,template,flag){return {sourceSequence:source,repeatSequence:template,cycleCoverageComplete:flag};}
const tests=[];
function check(name,fn){fn();tests.push(name);}
check('identical two-item complete accepted',()=>{
 assert.equal(newCtx.provableCycleCoverage(state(['one','two'],['one','two'],true)),true);
});
check('explicit variable-resolved flag admits byte-different dense strings',()=>{
 assert.equal(newCtx.provableCycleCoverage(state(['{x}','second'],['actual','second'],true)),true);
});
check('missing flag requires byte-identical source and template',()=>{
 assert.equal(newCtx.provableCycleCoverage(state(['one','two'],['one','two'])),true);
 assert.equal(newCtx.provableCycleCoverage(state(['{x}','two'],['actual','two'])),false);
});
check('false flag requires byte-identical strings',()=>{
 assert.equal(newCtx.provableCycleCoverage(state(['{x}','two'],['actual','two'],false)),false);
});
check('explicit false coverage rejects regardless of source equality',()=>{
 assert.equal(newCtx.provableCycleCoverage(state(['one'],['one'],false)),false);
});
check('empty admitted sequence rejects',()=>{
 assert.equal(newCtx.provableCycleCoverage(state([],[],true)),false);
});
check('length mismatch rejects',()=>{
 assert.equal(newCtx.provableCycleCoverage(state(['one'],['one','two'],true)),false);
});
check('null source rejects',()=>{
 assert.equal(newCtx.provableCycleCoverage(state(null,['one'],true)),false);
});
check('null template rejects',()=>{
 assert.equal(newCtx.provableCycleCoverage(state(['one'],null,true)),false);
});
check('non array source rejects',()=>{
 assert.equal(newCtx.provableCycleCoverage(state('one',['one'],true)),false);
});
check('non array template rejects',()=>{
 assert.equal(newCtx.provableCycleCoverage(state(['one'],'one',true)),false);
});
check('source sparse ordinal rejects',()=>{
 assert.equal(newCtx.provableCycleCoverage(state(['one',,'three'],['one','two','three'],true)),false);
});
check('template sparse ordinal rejects',()=>{
 assert.equal(newCtx.provableCycleCoverage(state(['one','two'],['one',,],true)),false);
});
check('inherited sparse template prompt is not durable coverage',()=>{
 const admitted=['one'];admitted.length=2;
 const proto=Object.create(Array.prototype,{1:{value:'two',writable:true,configurable:true}});
 Object.setPrototypeOf(admitted,proto);
 const input=state(['one','two'],admitted,true);
 assert.equal(oldCtx.provableCycleCoverage(input),true,'the prior bug must reproduce');
 assert.equal(newCtx.provableCycleCoverage(input),false);
});
check('inherited sparse original prompt cannot supply coverage',()=>{
 const src=['one'];src.length=2;const proto=Object.create(Array.prototype,{1:{value:'two'}});
 Object.setPrototypeOf(src,proto);
 assert.equal(newCtx.provableCycleCoverage(state(src,['one','two'],true)),false);
});
check('template own data getter rejected without invocation',()=>{
 const admitted=['one','two'];let calls=0;
 Object.defineProperty(admitted,1,{configurable:true,enumerable:true,get(){calls++;return 'two'}});
 const data=state(['one','two'],admitted,true);
 assert.equal(oldCtx.provableCycleCoverage(data),true);
 assert.ok(calls>0);
 calls=0;
 assert.equal(newCtx.provableCycleCoverage(data),false);
 assert.equal(calls,0,'must not invoke getter');
});
check('original own getter rejected without invocation',()=>{
 const src=['one','two'];let calls=0;
 Object.defineProperty(src,1,{configurable:true,get(){calls++;return 'two'}});
 assert.equal(newCtx.provableCycleCoverage(state(src,['one','two'],true)),false);
 assert.equal(calls,0);
});
check('throwing getter is never evaluated',()=>{
 const admitted=['one','two'];let calls=0;
 Object.defineProperty(admitted,1,{configurable:true,get(){calls++;throw Error('ATTACK')}});
 assert.equal(newCtx.provableCycleCoverage(state(['one','two'],admitted,true)),false);
 assert.equal(calls,0);
});
check('custom template iterator does not forge coverage',()=>{
 const admitted=['one','two'];let calls=0;
 admitted[Symbol.iterator]=()=>{calls++;throw Error('SPOOFED')};
 assert.equal(newCtx.provableCycleCoverage(state(['one','two'],admitted,true)),true);
 assert.equal(calls,0);
});
check('custom source iterator does not forge coverage',()=>{
 const src=['one','two'];let calls=0;
 src[Symbol.iterator]=()=>{calls++;throw Error('SPOOFED')};
 assert.equal(newCtx.provableCycleCoverage(state(src,['one','two'],true)),true);
 assert.equal(calls,0);
});
check('custom source serializer ignored for true owned data',()=>{
 const src=['one','two'];src.toJSON=()=>['FORGED'];
 assert.equal(newCtx.provableCycleCoverage(state(src,['one','two'],true)),true);
});
check('non-enumerable own string data allowed',()=>{
 const admitted=['one','two'];Object.defineProperty(admitted,1,{value:'two',enumerable:false});
 assert.equal(newCtx.provableCycleCoverage(state(['one','two'],admitted,true)),true);
});
check('nonstring template value rejects',()=>{
 assert.equal(newCtx.provableCycleCoverage(state(['one','two'],['one',2],true)),false);
});
check('nonstring source value rejects',()=>{
 assert.equal(newCtx.provableCycleCoverage(state(['one',null],['one','two'],true)),false);
});
check('blank template string rejects',()=>{
 assert.equal(newCtx.provableCycleCoverage(state(['one','two'],['one','  '],true)),false);
});
check('blank source string rejects',()=>{
 assert.equal(newCtx.provableCycleCoverage(state(['one',''],['one','two'],true)),false);
});
check('unicode text remains byte-identical accepted',()=>{
 assert.equal(newCtx.provableCycleCoverage(state(['É','漢字🙂'],['É','漢字🙂'])),true);
});
check('case difference without true flag denied',()=>{
 assert.equal(newCtx.provableCycleCoverage(state(['One'],['one'])),false);
});
check('repeated equal commands remain legitimate',()=>{
 assert.equal(newCtx.provableCycleCoverage(state(['same','same'],['same','same'])),true);
});
check('object with spoofed length is not an actual queue',()=>{
 assert.equal(newCtx.provableCycleCoverage(state({0:'one',length:1},['one'],true)),false);
});
assert.equal(tests.length,30);
console.log(JSON.stringify({lane,passed:tests.length,oldInheritanceBugDetected:true,
oldAccessorBugDetected:true,candidateSHA256:sha(fresh),installedWrites:0,physicalSends:0,releaseAuthority:false}));
