'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),
 cp=require('node:child_process'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../..');
const file=path.join(root,'application/background.js');
const sha=b=>crypto.createHash('sha256').update(b).digest('hex').toUpperCase();
const candidateSHA='ED2063C6C5C21556A6FB309A7998E3EC954A780C8A795CB091206D4319E0D6B8';
const parentSHA='75024368FB19170DF51D1CB5CF7C06D7250EF1A9512A38F2F7BAE0538D7BDD6E';
const candidate=fs.readFileSync(file);
assert.equal(sha(candidate),candidateSHA,'Current staged bytes not QA1698B');
const parent=cp.execFileSync('git',['show','b56528d21c57f0132325db24e69013b0e00ed672:application/background.js'],
 {cwd:root,timeout:28000,windowsHide:true,maxBuffer:4*1024*1024});
assert.equal(sha(parent),parentSHA,'Immutable QA1695 source changed');
let restored=candidate.toString('utf8');
const qa1711BHelperChanges=[
 ["const diagnosticInt=x=>Number.isSafeInteger(x)&&x>=0?x:null;",
 "/** @param {unknown} x @returns {number | null} */\nconst diagnosticInt=x=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=0?x:null;"],
 ["    const rows=[],state=changes[AUTOMATION_STATE_KEY];",
 "    /** @type {Array<Record<string, unknown>>} */\n    const rows=[];\n    const state=changes[AUTOMATION_STATE_KEY];"]
];
for(const [before,after] of qa1711BHelperChanges){
 assert.equal(restored.split(after).length-1,1,'QA1711B exact diagnostic helper shape change must be unique');
 restored=restored.replace(after,before);
}
assert.equal(sha(Buffer.from(restored,'utf8')),'37D65BE2ED4DFB179C2D44685408736559D9974650EB68AB264BA1482B6B32A7',
 'QA1711B must reverse to QA1708B before inherited original Stop, owner and diagnostic proofs');

const qa1708bJournalAnnotations=[
 ["function sanitizeDiagnosticJournalEvent(r) {","/** @param {Record<string, unknown> | null | undefined} r */\nfunction sanitizeDiagnosticJournalEvent(r) {"],
 ["function sanitizeDiagnosticJournalEvents(rows) {","/** @param {unknown} rows */\nfunction sanitizeDiagnosticJournalEvents(rows) {"],
 ["function appendLiveDiagnosticJournal(rows) {","/** @param {Array<Record<string, unknown>>} rows */\nfunction appendLiveDiagnosticJournal(rows) {"],
 ["        const s=r[k];","        const s=/** @type {Record<string, unknown> | null} */ (r[k] ?? null);"]
];
for(const [before,after] of qa1708bJournalAnnotations){
 assert.equal(restored.split(after).length-1,1,'Exactly one added read-only JSDoc record/parameter expected');
 restored=restored.replace(after,before);
}
assert.equal(sha(Buffer.from(restored,'utf8')),'4A6F3F5FC464981C8810CF88A4180D2841D667E69C9305C721E9759BD21DA5EE','QA1708B must reverse exactly to QA1706 before immutable owner/Stop source checks');

const QA1706StopPriorityChanges=[
 ["        const failure = new Error(reason);","        const failure = /** @type {Error & {skipeonStopAdmissionCancelled?: boolean}} */ (new Error(reason));"],
 ["        const marker=priority?.skipeonStopPriorityIntentV1;","        const marker=/** @type {Record<string, unknown> | null} */ (priority?.skipeonStopPriorityIntentV1 ?? null);"],
 ["        const observedNonce=marker?.nonce ?? null;","        const observedNonce=typeof marker?.nonce==='string' ? marker.nonce : null;"],
 ["                const beforeMarker=priorityBefore?.skipeonStopPriorityIntentV1;","                const beforeMarker=/** @type {Record<string, unknown> | null} */ (priorityBefore?.skipeonStopPriorityIntentV1 ?? null);"]
];
for(const [previous,substitute] of QA1706StopPriorityChanges){
 assert.equal(restored.split(substitute).length-1,1,'QA1706 original Stop owner type/nonce binding changed');
 restored=restored.replace(substitute,previous);
}
assert.equal(sha(Buffer.from(restored,'utf8')),'50787CC395296D5591E3E638A0207FFD20E433C293EB50DEADE7002B5E1C602E',
 'QA1706 source must reverse exactly to QA1702 before original owner safety source checks');

const annotationOnlyChanges=[
 ["    const out={type};","    /** @type {Record<string, unknown>} */\n    const out={type};"],
 ["    const kinds={PIPELINE:","    /** @type {Record<string, readonly string[]>} */\n    const kinds={PIPELINE:"],
 ["        const p={status:","        /** @type {Record<string, unknown>} */\n        const p={status:"]
];
for(const [before,after] of annotationOnlyChanges){
 assert.equal(restored.split(after).length-1,1,'QA1702 read-only journal JSDoc not precisely one block');
 restored=restored.replace(after,before);
}
assert.equal(sha(Buffer.from(restored,'utf8')),'DBC5053728B7323CFC8C580349892FB093835D4360C1C527B048D9536CFFDDAC',
 'QA1702 read-only diagnostic type-only source must reverse to QA1698B before original safety source checks');

const changes=[
["        const savedOwner = control[AUTOMATION_STATE_KEY];",
 "        const savedOwner = /** @type {Record<string, unknown> | null} */ (control[AUTOMATION_STATE_KEY]);",1],
["             (Number.isSafeInteger(savedOwner.tabId) && savedOwner.tabId>=0) ||",
 "             (typeof savedOwner.tabId==='number' && Number.isSafeInteger(savedOwner.tabId) && savedOwner.tabId>=0) ||",2],
["            const oldReservation=savedOwner.heldIdleDistinctSuccessorReservation;",
 "            const oldReservation=/** @type {Record<string, unknown> | null} */ (savedOwner.heldIdleDistinctSuccessorReservation ?? null);",1],
["            const oldPrepared=savedOwner.heldIdleDistinctSuccessorPrepared;",
 "            const oldPrepared=/** @type {Record<string, unknown> | null} */ (savedOwner.heldIdleDistinctSuccessorPrepared ?? null);",1],
["            const pending = savedOwner.tabRecreationPending;",
 "            const pending = /** @type {Record<string, unknown>} */ (savedOwner.tabRecreationPending);",1],
["                ['READY', 'RECOVERING'].includes(savedOwner.phase)) {",
 "                typeof savedOwner.phase==='string' && ['READY', 'RECOVERING'].includes(savedOwner.phase)) {",1]
];
for(const [before,after,count] of changes){
 assert.equal(restored.split(after).length-1,count,'No extra or missing source-only typing/guard mutations');
 restored=restored.split(after).join(before);
}
assert.equal(restored,parent.toString('utf8'),'QA1698B contains an unapproved change unrelated to owner type safety');
const m=JSON.parse(fs.readFileSync(path.join(root,'application/SHA256.json'),'utf8'));
assert.equal(m.exactSourceCandidate,'QA1711B');
assert.equal(m.applicationBackgroundSHA256,candidateSHA);
assert.equal(m.files['background.js'],candidateSHA);
assert.equal(m.productionCanAutoDeploy,false);
assert.equal(m.authenticatedSendsCredited,0);
assert.equal(Object.keys(m.files).length,14);
for(const [asset,digest] of Object.entries(m.files)){
 assert.equal(sha(fs.readFileSync(path.join(root,'application',asset))),digest,'Asset drift: '+asset);
}
for(const [lane,digest] of Object.entries({
 ORIGINAL:'D490113A0BEF31A8D1BFAEE787A6650D9F11AA4FDFCA9EA19E52DDC1BCDF281D',
 ADAPTED:'9372478DC7999E7C6FB0A4E89CE1A02F49DF8EEE1E4EA99E9C99B7AD449A995C'
})){
 assert.equal(sha(fs.readFileSync(path.join(root,'tests/g16',lane,'queue_regression_tests.js'))),digest);
}
console.log('QA1711B_EXACT_HELPER_JOURNAL_STOP_PRIORITY_OWNER_SOURCE_REVERSIBLE_PROOF '+JSON.stringify({
 candidateSHA256:candidateSHA,parentSHA256:parentSHA,originalSourceExactlyRecreated:true,
 guardAndTypeChangesOnly:changes.length, originalFrozenG16AssertionsUnchanged:true,
 immutableApplicationFiles:14,noAuthenticatedSend:true,noAutoDeploy:true,release:'BLOCKED'
}));
