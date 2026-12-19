'use strict';
// QA1654: static source-bound MV3 and npm provenance security gates.
// No production browser, account, profile, queue, or Send API is used.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const cp=require('node:child_process');
const root=path.resolve(__dirname,'../..');
const sha=data=>crypto.createHash('sha256').update(data).digest('hex').toUpperCase();
const exactSource='70B759C49C31E54A6982C1D25A83C6C975D86C7B2011ED815EC88B688413AC44';
const readJSON=file=>JSON.parse(fs.readFileSync(path.join(root,file),'utf8'));
const manifest=readJSON('application/manifest.json');
const inventory=readJSON('application/SHA256.json');
assert.equal(sha(fs.readFileSync(path.join(root,'application/background.js'))),exactSource);
assert.equal(inventory.applicationBackgroundSHA256,exactSource);
const validRel=x=>typeof x==='string' && x.length>0 &&
  !x.includes('\\') && !x.includes('..') && !x.startsWith('/') &&
  !x.startsWith('http:') && !x.startsWith('https:');
const allow=['scripting','storage','unlimitedStorage','activeTab','alarms','offscreen'];
function checkManifest(m){
  assert.equal(m.manifest_version,3,'MV3 required');
  assert.ok(/^[0-9]+$/.test(String(m.minimum_chrome_version||'')) &&
      Number(m.minimum_chrome_version)>=120,'Supported Chrome floor');
  assert.deepEqual(m.host_permissions,['https://chatgpt.com/*'],
    'No excess or cross-origin host permissions');
  assert.ok(Array.isArray(m.permissions) &&
    new Set(m.permissions).size===m.permissions.length &&
    m.permissions.length===allow.length &&
    m.permissions.every(x=>allow.includes(x)),
    'Expected least-privilege extension permission surface');
  assert.ok(m.background && m.background.service_worker==='background.js' &&
    !Object.hasOwn(m.background,'persistent'),'Exact service worker');
  assert.ok(m.action && m.action.default_popup==='popup.html' &&
    validRel(m.action.default_popup),'Local popup');
  assert.ok(!Object.hasOwn(m,'externally_connectable'),
    'No unvetted external messaging');
  assert.ok(!Object.hasOwn(m,'web_accessible_resources'),
    'No unvetted exposed extension resources');
  assert.ok(!Object.hasOwn(m,'content_scripts'),
    'No undisclosed automatic content scripts');
  assert.ok(!Object.hasOwn(m,'update_url'),'No outside update URL');
  const csp=JSON.stringify(m.content_security_policy??{});
  assert.ok(!/unsafe-eval|unsafe-inline|http:|https:/i.test(csp),
    'No remote or eval-permissive extension CSP');
  assert.ok(typeof m.version==='string' &&
    /^[0-9]+(?:\.[0-9]+){1,3}$/.test(m.version),'Valid version');
  for(const item of [m.action.default_popup,m.background.service_worker,
      ...Object.values(m.icons??{}),
      ...Object.values(m.action.default_icon??{})]){
    assert.ok(validRel(item),'No absolute/traversal extension paths');
    assert.ok(fs.existsSync(path.join(root,'application',item)),
      'Referenced manifest asset missing: '+item);
  }
  return true;
}
function checkInventory(inv,override){
  assert.equal(inv.applicationBackgroundSHA256,exactSource);
  assert.ok(inv.files && typeof inv.files==='object');
  const files=Object.entries(inv.files);
  assert.equal(files.length,14,'Exact qualified application inventory size');
  for(const [name,expected] of files){
    assert.ok(validRel(name),'Unsafe file inventory key');
    assert.match(expected,/^[0-9A-F]{64}$/);
    const bytes=override?.[name] ??
      fs.readFileSync(path.join(root,'application',name));
    assert.equal(sha(bytes),expected,'Application digest drift '+name);
  }
  return files.length;
}
function checkLock(pkg,lock){
  assert.equal(lock.lockfileVersion,3,'npm lockfile v3 required');
  assert.equal(lock.requires,true);
  assert.equal(pkg.name,lock.name,'Package root name mismatch');
  assert.equal(pkg.version,lock.version,'Package version mismatch');
  assert.ok(lock.packages && lock.packages['']);
  const base=lock.packages[''];
  for(const section of ['dependencies','devDependencies',
      'optionalDependencies','peerDependencies']){
    assert.deepEqual(base[section]??{},pkg[section]??{},
      'Unpinned lockfile root dependencies: '+section);
  }
  let packages=0;
  for(const [name,entry] of Object.entries(lock.packages)){
    if(name==='')continue;
    if(entry.link)continue;
    packages++;
    assert.equal(typeof entry.version,'string','Missing dependency version '+name);
    assert.match(entry.integrity??'',/^sha(?:256|384|512)-[a-zA-Z0-9+/=]+$/,
      'Missing or weak dependency tarball integrity '+name);
    assert.match(entry.resolved??'',/^https:\/\/registry\.npmjs\.org\//,
      'Untrusted npm tarball source '+name);
  }
  return packages;
}
checkManifest(manifest);
const fileCount=checkInventory(inventory);
let depCount=0;
for(const folder of ['.','quality']){
  const pkg=readJSON(folder+'/package.json');
  const lock=readJSON(folder+'/package-lock.json');
  depCount+=checkLock(pkg,lock);
}
let attacks=0;
function kill(fn){
  assert.throws(fn);
  attacks++;
}
function mutate(name,changes){
  const copy=structuredClone(manifest);
  changes(copy);
  kill(()=>checkManifest(copy));
}
mutate('host wildcard',m=>m.host_permissions=['https://*/*']);
mutate('extra origin',m=>m.host_permissions.push('https://example.com/*'));
mutate('debugger permission',m=>m.permissions.push('debugger'));
mutate('MV2 downgrade',m=>m.manifest_version=2);
mutate('missing popup',m=>m.action.default_popup='absent-popup.html');
mutate('remote popup',m=>m.action.default_popup='https://example.com/popup.html');
mutate('external messaging',m=>m.externally_connectable={matches:['https://*/*']});
mutate('unsafe CSP',m=>m.content_security_policy={extension_pages:"script-src 'self' 'unsafe-eval'"});
mutate('remote update',m=>m.update_url='https://example.com/evil.xml');
mutate('extra host content script',m=>m.content_scripts=[{matches:['https://*/*'],js:['background.js']}]);
kill(()=>checkInventory(inventory,{'background.js':Buffer.from('malicious replacement')}));
{
 const p=readJSON('quality/package.json'),l=readJSON('quality/package-lock.json');
 const corrupt=structuredClone(l);
 corrupt.lockfileVersion=2;
 kill(()=>checkLock(p,corrupt));
}
{
 const p=readJSON('quality/package.json'),l=readJSON('quality/package-lock.json');
 const corrupt=structuredClone(l);
 const name=Object.keys(corrupt.packages).find(k=>k!=='' && !corrupt.packages[k].link);
 assert.ok(name);
 corrupt.packages[name].integrity='sha1-bad';
 kill(()=>checkLock(p,corrupt));
}
{
 const p=readJSON('quality/package.json'),l=readJSON('quality/package-lock.json');
 const corrupt=structuredClone(l);
 const name=Object.keys(corrupt.packages).find(k=>k!=='' && !corrupt.packages[k].link);
 corrupt.packages[name].resolved='http://malicious.example/fake.tgz';
 kill(()=>checkLock(p,corrupt));
}
{
 const p=readJSON('quality/package.json'),l=readJSON('quality/package-lock.json');
 const corrupt=structuredClone(l);
 corrupt.packages[''].devDependencies.typescript='1.0.0';
 kill(()=>checkLock(p,corrupt));
}
let syntaxChecks=0;
const targets=fs.readdirSync(path.join(root,'application'))
 .filter(name=>name.endsWith('.js')).sort();
for(const name of targets){
 cp.execFileSync(process.execPath,['--check',path.join(root,'application',name)],
  {stdio:'pipe',windowsHide:true,timeout:10000});
 syntaxChecks++;
}
assert.equal(attacks,15);
console.log('QA1656_MV3_LOCKFILE_SECURITY '+JSON.stringify({
 exactSourceSHA256:exactSource,applicationFiles:fileCount,
 scriptsSyntaxChecked:syntaxChecks,lockfileDependencies:depCount,
 adversarialMutationCases:attacks,mutantsKilled:attacks,
 zeroUntrustedHosts:true,zeroRemoteScripts:true,
 productionInstalledUntouched:true,authenticatedSends:0,
 release:'BLOCKED'
}));
