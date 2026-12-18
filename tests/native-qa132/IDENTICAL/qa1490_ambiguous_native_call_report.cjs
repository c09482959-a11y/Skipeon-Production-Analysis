'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),crypto=require('node:crypto'),vm=require('node:vm');
const sourceFile=process.argv[2], reportFile=process.argv[3];
const sourceBytes=fs.readFileSync(sourceFile);
const source=sourceBytes.toString('utf8');
const sourceSHA256=crypto.createHash('sha256').update(sourceBytes).digest('hex').toUpperCase();
function slice(start,end){
 const i=source.indexOf(start),j=source.indexOf(end,i+start.length);
 assert(i>=0&&j>i,'missing exact native recorder boundary markers');
 return source.slice(i,j);
}
const boundary=slice("    if (request.action === 'storeNativeBoundaryEvidence') {",
                     "    if (request.action === 'recordAckPathDiagnostic') {");
const rows=[];
async function run(name,mode,expectedReport,expectedOK,options={}){
 const native={kind:'NATIVE_CALL_RETURNED',token:'receipt-stub-only'};
 const request={action:'storeNativeBoundaryEvidence',receipt:native};
 const sender={tab:{id:73},id:'extension-stub'};
 let calls=0,replies=0,stores=0;
 const ctx={Promise,storeNativeBoundaryEvidence:async (req,by)=>{
   stores++;
   assert.strictEqual(req,request);assert.strictEqual(by,sender);
   if(mode==='reject')throw Error('ambiguous legacy write result');
   return mode==='true';
 },QA132_NATIVE_OCCURRENCE:{recordNativeBoundaryCAS:async (r,s)=>{
   calls++;
   assert.strictEqual(r,native);assert.strictEqual(s,sender);
   if(options.nativeReject)throw Error('independent report unavailable');
   return options.acceptedNative?{schema:'UNCONFIRMED_ONE_USE_REPORT'}:null;
 }}};
 vm.runInNewContext("globalThis.handle=function(request,sender,sendResponse){\n"+
    boundary+"\nreturn false;}",ctx);
 let actual;
 try{
  actual=await Promise.race([
   new Promise((resolve,reject)=>{
    let timeout=setTimeout(()=>reject(Error('native handler never responded')),1000);
    const returned=ctx.handle(request,sender,response=>{
     replies++;clearTimeout(timeout);resolve(response);
    });
    if(returned!==true){clearTimeout(timeout);reject(Error('handler did not retain asynchronous response'));}
   }),
   new Promise((_,reject)=>setTimeout(()=>reject(Error('overall timeout')),2000))
  ]);
  assert.equal(stores,1,'one legacy evidence write attempt only');
  assert.equal(calls,expectedReport,'independent once native report expected');
  assert.equal(replies,1,'exactly one response');
  assert.deepEqual(JSON.parse(JSON.stringify(actual)),{ok:expectedOK},'legacy result unchanged');
  rows.push({name,pass:true,stores,calls,replies,legacyOK:actual.ok});
 }catch(e){
  rows.push({name,pass:false,stores,calls,replies,error:String(e).slice(0,500),
   legacyOK:actual?.ok??null});
 }
}
async function unrelated(){
 const ctx={storeNativeBoundaryEvidence:async()=>{throw Error('unexpected write')},
 QA132_NATIVE_OCCURRENCE:{recordNativeBoundaryCAS:async()=>{throw Error('unexpected report')}}};
 vm.runInNewContext("globalThis.handle=function(request,sender,sendResponse){\n"+
   boundary+"\nreturn false;}",ctx);
 try{
  assert.equal(ctx.handle({action:'unrelated'}, {},()=>{throw Error('unexpected response')}),false);
  rows.push({name:'unrelated action cannot invoke the native evidence path',pass:true});
 }catch(e){rows.push({name:'unrelated action cannot invoke the native evidence path',
  pass:false,error:String(e).slice(0,400)});}
}
(async()=>{
 await run('legacy accepted: independently record actual native call once', 'true',1,true);
 await run('legacy false: still attempt independent durable one-use recording', 'false',1,false);
 await run('legacy rejected after ambiguous commit: independent recorder still invoked', 'reject',1,false);
 await run('legacy false and native recorder throws: preserve failed response', 'false',1,false,{nativeReject:true});
 await run('legacy true and native recorder throws: preserve successful legacy response', 'true',1,true,{nativeReject:true});
 await run('legacy false and native reporter explicitly returns null: response remains false', 'false',1,false);
 await run('legacy true and native reporter explicitly returns null: response remains true', 'true',1,true);
 await run('legacy false despite independent uncertain report: never invent legacy success', 'false',1,false,{acceptedNative:true});
 await run('legacy throws despite independent uncertain report: never invent legacy success', 'reject',1,false,{acceptedNative:true});
 await unrelated();
 const passing=rows.filter(x=>x.pass).length,failing=rows.length-passing;
 const j={schema:'QA1490-exact-source-native-call-legacy-ambiguity-10-case-v1',sourceSHA256,
  passing,failing,newPhysicalSends:0,terminalCredits:0,originalQueueWrites:0,
  diagnosticOnly:true,rows};
 fs.writeFileSync(reportFile,JSON.stringify(j,null,2)+'\n');
 for(const x of rows)console.log(x.pass?'PASS':'FAIL',x.name,x.error||'');
 console.log('RESULT',passing,'/',rows.length,'PASS');
 if(failing)process.exitCode=1;
})().catch(e=>{console.error(e);process.exitCode=2});
