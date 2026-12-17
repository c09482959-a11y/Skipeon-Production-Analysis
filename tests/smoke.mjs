import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createHash } from 'node:crypto';
import puppeteer from 'puppeteer-core';

const requiredChrome = '159.0.8154.107';
const executablePath = process.env.CHROME_BIN;
assert.ok(executablePath, 'Pinned Chrome for Testing binary required');

const extensionPath = resolve('fixtures/controlled_extension');
const files = ['manifest.json', 'worker.js', 'popup.html', 'popup.js', 'content.js'];
const inventory = Object.fromEntries(files.map(name => {
  const data = readFileSync(resolve(extensionPath, name));
  return [name, createHash('sha256').update(data).digest('hex')];
}));

const server = createServer((_req, response) => {
  response.writeHead(200, {'content-type': 'text/html; charset=utf-8'});
  response.end('<!doctype html><title>controlled fixture</title><p id="fixture">safe local page</p>');
});
await new Promise((accept, reject) => server.listen(0, '127.0.0.1', error => error ? reject(error) : accept()));
const port = server.address().port;
let browser;
try {
  browser = await puppeteer.launch({
    executablePath,
    headless: true,
    args: [
      '--no-first-run',
      '--disable-default-apps',
      '--disable-extensions-except=' + extensionPath,
      '--load-extension=' + extensionPath
    ]
  });
  const browserVersion = await browser.version();
  assert.ok(browserVersion.includes(requiredChrome), 'Chrome version is not pinned: ' + browserVersion);
  const worker = await browser.waitForTarget(
    target => target.type() === 'service_worker' &&
      target.url().startsWith('chrome-extension://'),
    {timeout: 45000}
  );
  const extensionId = new URL(worker.url()).hostname;
  assert.match(extensionId, /^[a-p]{32}$/);

  const popup = await browser.newPage();
  await popup.goto('chrome-extension://' + extensionId + '/popup.html');
  assert.equal(await popup.$eval('#title', el => el.textContent), 'Synthetic MV3 infrastructure check');
  await popup.click('#ping');
  await popup.waitForFunction(() => document.querySelector('#status')?.textContent === 'QA_SYNTHETIC_PONG', {timeout: 15000});

  const controlled = await browser.newPage();
  await controlled.goto('http://127.0.0.1:' + port + '/');
  await controlled.waitForFunction(() =>
    document.documentElement.dataset.syntheticFixtureContentScript === 'active', {timeout: 10000});
  assert.equal(await controlled.$eval('#fixture', el => el.textContent), 'safe local page');

  console.log(JSON.stringify({
    qualification: 'SYNTHETIC_INFRASTRUCTURE_ONLY_NOT_APPLICATION_G16',
    browser: browserVersion, extensionId, realMV3ServiceWorker: true,
    popupPagePing: true, actualContentScriptOnTestOwnedPage: true,
    authenticatedChatGPTSendCount: 0, sourceFileSHA256: inventory
  }));
} finally {
  await browser?.close();
  await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
}
