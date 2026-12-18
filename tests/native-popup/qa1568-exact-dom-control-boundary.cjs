'use strict';
// Source-derived actual-popup control and fail-closed DOM-type qualification.
// Non-dispatchable: no browser account, storage mutation, Send or network.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const path=require('node:path');
const crypto=require('node:crypto');
const root=path.resolve(__dirname,'../..');
const source=fs.readFileSync(path.join(root,'application/popup.js'),'utf8');
const html=fs.readFileSync(path.join(root,'application/popup.html'),'utf8');
const manifest=JSON.parse(fs.readFileSync(path.join(root,'application/SHA256.json'),'utf8'));
const sha=file=>crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex').toUpperCase();
assert.equal(sha(path.join(root,'application/popup.js')),manifest.files['popup.js']);
const rows=[...source.matchAll(/const\s+(\w+)\s*=\s*requirePopupElement\('([^']+)',\s*(HTML\w+Element)\);/g)];
assert.equal(rows.length,24,'All expected 24 popup controls must use validated element lookup');
const tagTypes={div:'HTMLDivElement',button:'HTMLButtonElement',select:'HTMLSelectElement',
  textarea:'HTMLTextAreaElement',input:'HTMLInputElement'};
const matches=[];
for(const [,variable,id,typeName] of rows){
 const found=html.match(new RegExp('<([a-zA-Z0-9-]+)\\b[^>]*\\bid=["\\x27]'+id+'["\\x27]','i'));
 assert.ok(found,'Required popup control missing from HTML: '+id);
 assert.equal(typeName,tagTypes[found[1].toLowerCase()],id+' tag changed without control migration');
 matches.push({id,tag:found[1].toLowerCase(),typeName,variable});
}
assert.equal(new Set(matches.map(x=>x.id)).size,24);
const start=source.indexOf('    function requirePopupElement(id, expectedElementType) {');
const end=source.indexOf('    const messageList = ',start);
assert.ok(start>0&&end>start,'Exact source DOM validation helper must remain present');
const fragment=source.slice(start,end);
assert.ok(fragment.includes('SKIPEON_POPUP_REQUIRED_CONTROL_INVALID'));
class HTMLDivElement{}
class HTMLButtonElement{}
class HTMLSelectElement{}
class HTMLTextAreaElement{}
class HTMLInputElement{}
const types={HTMLDivElement,HTMLButtonElement,HTMLSelectElement,HTMLTextAreaElement,HTMLInputElement};
let selected=null;let called=0;
const context={document:{getElementById:id=>{assert.ok(matches.some(x=>x.id===id));called++;return selected;}},...types};
vm.createContext(context);
const requireControl=vm.runInContext(fragment+';requirePopupElement',context);
let allowed=0,denied=0;
for(const {id,typeName} of matches){
 const expected=types[typeName];
 selected=new expected();
 assert.equal(requireControl(id,expected),selected);allowed++;
 selected=null;
 assert.throws(()=>requireControl(id,expected),e=>e.message==='SKIPEON_POPUP_REQUIRED_CONTROL_INVALID: '+id);denied++;
 selected=new (typeName==='HTMLDivElement'?HTMLButtonElement:HTMLDivElement)();
 assert.throws(()=>requireControl(id,expected),e=>e.message==='SKIPEON_POPUP_REQUIRED_CONTROL_INVALID: '+id);denied++;
}
assert.equal(called,allowed+denied);
assert.equal(allowed,24);assert.equal(denied,48);
console.log(JSON.stringify({schema:'qa1568-source-exact-popup-control-and-negative-boundary-v1',
  sourceSHA256:sha(path.join(root,'application/popup.js')),controls:24,positive:allowed,negative:denied,
  total:allowed+denied,immutableSourceAssertions:true,authenticatedSends:0,release:'BLOCKED'}));
