'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const [lane]=process.argv.slice(2);
const newfile=require('node:path').resolve('application','background.js');
assert(['PRIMARY','IDENTICAL'].includes(lane));
const sha=x=>crypto.createHash('sha256').update(x).digest('hex').toUpperCase();
const source=fs.readFileSync(newfile,'utf8');
const newOwner="    // The READY admission owner must not call a queued prompt getter,\n    // array iterator, or overridable species constructor while saving\n    // its evidence. Capture only OWN string-valued data descriptors.\n    /** @param {unknown} value @returns {string[] | null} */\n    const snapshotReadyQueue = (value) => {\n        if (!Array.isArray(value)) return null;\n        try {\n            const length = Object.getOwnPropertyDescriptor(value,'length')?.value;\n            if (!Number.isSafeInteger(length) || length<1 || length>10000)\n                return null;\n            /** @type {string[]} */\n            const copy = [];\n            for (let i=0;i<length;i++) {\n                const desc = Object.getOwnPropertyDescriptor(value,i);\n                if (!desc || !Object.hasOwn(desc,'value') ||\n                    typeof desc.value !== 'string') return null;\n                copy.push(desc.value);\n            }\n            return copy;\n        } catch { return null; }\n    };\n    const readyQueueItems = snapshotReadyQueue(state.queue);\n    const readyWaitOwner = {\n        generation: observationGeneration, epoch: state.runEpoch,\n        phase: state.phase, tabId: state.tabId, target: state.targetUrl,\n        head: readyQueueItems?.[0] ?? null,\n        queueLength: readyQueueItems?.length ?? -1,\n        queueRef: state.queue,\n        queueTail: readyQueueItems?.slice(1) ?? null,\n        message: state.currentMessage, attempt: state.sendAttempt\n    };\n";
const oldOwner="    const readyWaitOwner = {\n        generation: observationGeneration, epoch: state.runEpoch,\n        phase: state.phase, tabId: state.tabId, target: state.targetUrl,\n        head: Array.isArray(state.queue) ? state.queue[0] : null,\n        queueLength: Array.isArray(state.queue) ? state.queue.length : -1,\n        queueRef: state.queue,\n        queueTail: Array.isArray(state.queue) ? state.queue.slice(1) : null,\n        message: state.currentMessage, attempt: state.sendAttempt\n    };\n";
const newGuard="        readyQueueItems !== null &&\n        Array.isArray(state.queue) &&\n        state.queue === readyWaitOwner.queueRef &&\n        state.queue.length === readyWaitOwner.queueLength &&\n        readyQueueItems.every((item,i)=>{\n            const desc = Object.getOwnPropertyDescriptor(state.queue,i);\n            return Boolean(desc && Object.hasOwn(desc,'value') &&\n                desc.value === item);\n        }) &&\n";
const oldGuard="        Array.isArray(state.queue) &&\n        state.queue.length === readyWaitOwner.queueLength &&\n        state.queue[0] === readyWaitOwner.head &&\n        readyWaitOwner.queueTail !== null && state.queue === readyWaitOwner.queueRef &&\n        Array.from(state.queue.slice(1)).every((item,i)=>\n            Object.hasOwn(state.queue,i+1) &&\n            Object.hasOwn(readyWaitOwner.queueTail ?? [],i) &&\n            item===readyWaitOwner.queueTail?.[i]) &&\n";
const scopeStart=source.indexOf('async function waitForSafeSubmissionWindow(');
const scopeEnd=source.indexOf('async function ',scopeStart+10);
assert(scopeStart>=0&&scopeEnd>scopeStart);
let thisBlock=source.slice(scopeStart,scopeEnd);
assert.equal(thisBlock.split(newOwner).length,2,'UNIQUE_READY_SOURCE_OWNER');
assert.equal(thisBlock.split(newGuard).length,2,'UNIQUE_READY_GUARD');
thisBlock=thisBlock.replace(newOwner,oldOwner).replace(newGuard,oldGuard);
const older=source.slice(0,scopeStart)+thisBlock+source.slice(scopeEnd);
// Pin the exact earlier unsafe READY function and assert that all other
// source bytes remain unchanged by the negative mutation.
assert.equal(sha(thisBlock),
 '8137F67560887A5853A66728EEEDB873E5B923B2FA9A7994C8529996CD873420',
 'RECONSTRUCTED_EXACT_READY_FUNCTION_SHA');
assert.equal(older.slice(0,scopeStart),source.slice(0,scopeStart));
assert.equal(older.slice(scopeStart+thisBlock.length),source.slice(scopeEnd));
assert.equal(sha(source),'1AB73A7BF1516E721A84528A249D13AF0086FAFA2358D152621EE5AF6B8DB760');
assert.equal(sha(extract(older)),
 '8137F67560887A5853A66728EEEDB873E5B923B2FA9A7994C8529996CD873420');
function extract(src) {
 const a=src.indexOf('async function waitForSafeSubmissionWindow('),b=src.indexOf('async function ',a+8);
 assert(a>=0&&b>a);
 return src.slice(a,b);
}
const checked=[];
async function run(src,queue,onTab){
 let inspections=0,reads=0,storeCalls=0;
 const state={status:'RUNNING',phase:'READY',runEpoch:'source-exact-ready',
  tabId:33,targetUrl:'https://chatgpt.com/c/exact',
  queue,readyWaitStartedAt:Date.now(),sendAttempt:0,currentMessage:null};
 const c=vm.createContext({isRunning:true,controllerGeneration:1,Date,
  resolveTargetTab:async()=>{if(onTab)onTab(state);return {id:33};},
  inspectConversation:async()=>{inspections++;throw Error('TEST_STOP_INSPECTION');},
  persistState:async()=>{storeCalls++;return false;}});
 vm.runInContext(extract(src),c);
 const result=await c.waitForSafeSubmissionWindow(state);
 assert.equal(result,null);
 return {inspections,storeCalls,queue:state.queue};
}
async function check(label,fn){await fn();checked.push(label);}
(async()=>{
 await check('ordinary single prompt reaches normal inspection',async()=>{
  assert.equal((await run(source,['one'])).inspections,1);
 });
 await check('ordinary two prompts remain admitted',async()=>{
  assert.equal((await run(source,['one','two'])).inspections,1);
 });
 await check('duplicate prompt still admitted as own ordinal',async()=>{
  assert.equal((await run(source,['same','same'])).inspections,1);
 });
 await check('Unicode own prompt reaches normal inspection',async()=>{
  assert.equal((await run(source,['漢字🙂','É'])).inspections,1);
 });
 await check('blank string is own data, even if later Send policy rejects it',async()=>{
  assert.equal((await run(source,[''])).inspections,1);
 });
 await check('source accessor on QUEUE HEAD rejected without invocation',async()=>{
  const q=['head','tail'];let called=0;
  Object.defineProperty(q,0,{configurable:true,enumerable:true,get(){called++;return 'head'}});
  assert.equal((await run(source,q)).inspections,0);assert.equal(called,0);
 });
 await check('source accessor on QUEUE TAIL rejected without invocation',async()=>{
  const q=['head','tail'];let called=0;
  Object.defineProperty(q,1,{configurable:true,enumerable:true,get(){called++;return 'tail'}});
  assert.equal((await run(source,q)).inspections,0);assert.equal(called,0);
 });
 await check('throwing getter denied without execution',async()=>{
  const q=['head','tail'];let called=0;
  Object.defineProperty(q,1,{get(){called++;throw Error('unsafe accessor')},configurable:true,enumerable:true});
  assert.equal((await run(source,q)).inspections,0);assert.equal(called,0);
 });
 await check('sparse missing queue ordinal denied',async()=>{
  assert.equal((await run(source,['head',,'tail'])).inspections,0);
 });
 await check('numeric queue message denied before inspection',async()=>{
  assert.equal((await run(source,['head',7])).inspections,0);
 });
 await check('null queue message denied before inspection',async()=>{
  assert.equal((await run(source,['head',null])).inspections,0);
 });
 await check('empty queue denied before inspection',async()=>{
  assert.equal((await run(source,[])).inspections,0);
 });
 await check('changed queued tail after awaited tab resolution denied',async()=>{
  assert.equal((await run(source,['head','tail'],s=>{s.queue[1]='forged';})).inspections,0);
 });
 await check('changed queued head after awaited tab resolution denied',async()=>{
  assert.equal((await run(source,['head','tail'],s=>{s.queue[0]='forged';})).inspections,0);
 });
 await check('replaced queue identity after awaited tab resolution denied',async()=>{
  assert.equal((await run(source,['head','tail'],s=>{s.queue=['head','tail'];})).inspections,0);
 });
 await check('missing queued occurrence after await denied',async()=>{
  assert.equal((await run(source,['head','tail'],s=>{s.queue.pop();})).inspections,0);
 });
 await check('toJSON custom serializer ignored, own queue remains admitted',async()=>{
  const q=['head','tail'];q.toJSON=()=>['FORGED'];
  assert.equal((await run(source,q)).inspections,1);
 });
 await check('custom iterator ignored, own source still admitted',async()=>{
  const q=['head','tail'];q[Symbol.iterator]=function*(){yield 'FORGED'};
  assert.equal((await run(source,q)).inspections,1);
 });
 await check('throwing iterator ignored, no arbitrary call',async()=>{
  const q=['head','tail'];q[Symbol.iterator]=()=>{throw Error('unsafe iterator')};
  assert.equal((await run(source,q)).inspections,1);
 });
 await check('overridden species constructor ignored without execution',async()=>{
  const q=['head','tail'];let called=0;
  Object.defineProperty(q,'constructor',{value:{[Symbol.species]:function(){called++;throw Error('species')}},configurable:true});
  assert.equal((await run(source,q)).inspections,1);assert.equal(called,0);
 });
 await check('own queue nonenumerable data ordinal still bound',async()=>{
  const q=['head','tail'];Object.defineProperty(q,1,{value:'tail',enumerable:false});
  assert.equal((await run(source,q)).inspections,1);
 });
 const oldQ=['head','tail'];let getterInvocations=0;
 Object.defineProperty(oldQ,1,{configurable:true,enumerable:true,get(){getterInvocations++;return 'tail';}});
 const oldOutcome=await run(older,oldQ),newOutcome=await run(source,oldQ);
 assert.equal(oldOutcome.inspections,1,'older code incorrectly accepted accessor');
 assert.equal(newOutcome.inspections,0,'repair must fail closed');
 assert.ok(getterInvocations>=2,'unsafe predecessor must have invoked getter');
 assert.equal(checked.length,21);
 console.log(JSON.stringify({lane,passed:checked.length,cases:checked,
  oldGetterAllowed:oldOutcome.inspections===1,newGetterDenied:newOutcome.inspections===0,
  physicalSends:0,installedWrites:0,releaseAuthority:false}));
})().catch(e=>{console.error(e);process.exitCode=1});
