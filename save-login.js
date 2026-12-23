// Opens KEOS in a visible browser, waits for a manual sign-in, then saves the
// session to auth.json.
//
// Usage: node save-login.js
// To save once signed in: press Enter in this terminal, or create the file
// .login-done in this folder from another terminal.
const { chromium } = require('@playwright/test');
const fs = require('fs');
const path = require('path');

const AUTH_FILE = path.join(__dirname, 'auth.json');
const SIGNAL_FILE = path.join(__dirname, '.login-done');
const url = 'https://keos.kaartech.com/';

async function waitForSignal(context) {
  let ready = false;
  let closed = false;
  context.on('close', () => { closed = true; });
  if (process.stdin.isTTY) process.stdin.once('data', () => { ready = true; });

  while (!ready && !fs.existsSync(SIGNAL_FILE)) {
    if (closed || context.pages().length === 0) {
      throw new Error('The browser was closed before the session was saved.');
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
}

async function main() {
  fs.rmSync(SIGNAL_FILE, { force: true }); // ignore a leftover signal

  // Playwright's own Chromium (not installed Chrome). launch() creates an empty
  // temporary profile and deletes it on close.
  const browser = await chromium.launch({ headless: false });
  try {
    const context = await browser.newContext({ viewport: null });
    const page = await context.newPage();
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60_000 });
    console.log('Browser open. Sign in, and leave the window open at the chat screen.');

    await waitForSignal(context);

    // IndexedDB is included because some apps keep login tokens there.
    const state = await context.storageState({ indexedDB: true });
    fs.rmSync(AUTH_FILE, { force: true });
    fs.writeFileSync(AUTH_FILE, JSON.stringify(state, null, 2), { mode: 0o600 });
    console.log(`Saved ${AUTH_FILE}: ${state.cookies.length} cookies, ${state.origins.length} origins with storage.`);

    // Playwright's storage state does not include sessionStorage.
    for (const p of context.pages()) {
      const count = await p.evaluate(() => sessionStorage.length).catch(() => 0);
      if (count) console.warn(`Warning: ${new URL(p.url()).origin} has ${count} sessionStorage items, which are not saved.`);
    }
  } finally {
    fs.rmSync(SIGNAL_FILE, { force: true });
    await browser.close();
  }
}

main().then(
  () => process.exit(0),
  (err) => { console.error(err.message); process.exit(1); },
);
