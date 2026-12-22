// Usage: node header.mjs. Walks through the TV header with the arrow keys on the server that run.sh starts.
import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';

const SERVER = process.env.JELLYFIN_URL || 'http://localhost:18096';
const options = {
    locale: 'en-US', // the 12-hour clock takes the most room in the header
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; Xbox) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36 Edg/140.0.0.0 WebView2 Xbox'
};
const browser = await chromium.launch({ channel: 'chrome' });
const errors = [];

const login = await browser.newContext(options);
const page = await login.newPage();
page.setDefaultTimeout(15000);
await page.goto(`${SERVER}/web/`);
await page.locator('#loginPage #txtManualName, #loginPage .btnManual').first().waitFor({ state: 'attached' });
await page.waitForTimeout(1500);
if (await page.locator('#loginPage .btnManual').isVisible()) await page.locator('#loginPage .btnManual').click();
await page.locator('#txtManualName').fill('Alex');
await page.locator('#txtManualPassword').fill('alexpw');
await page.locator('#loginPage .manualLoginForm button[type=submit]').click();
await page.waitForFunction(() => location.hash.startsWith('#/home'));
const library = await page.evaluate(async () => (await window.ApiClient.getUserViews()).Items.find(i => i.Name === 'Movies').Id);
const storageState = await login.storageState();
await login.close();

async function walk(width, view, music) {
    const context = await browser.newContext({ ...options, storageState, viewport: { width, height: Math.round(width * 9 / 16) } });
    const tv = await context.newPage();
    tv.setDefaultTimeout(15000);
    tv.on('pageerror', e => errors.push(e.message));
    await tv.clock.setFixedTime(new Date('2026-12-22T22:48:00'));
    await tv.goto(`${SERVER}/web/#/${view === 'home' ? 'home' : `movies?topParentId=${library}&collectionType=movies`}`);
    await tv.locator('.psw-header:not(.hide)').waitFor();
    await tv.locator('.headerSyncButton:not(.hide)').waitFor();
    await tv.locator('.emby-tab-button').first().waitFor();
    // The web client shows this button while music plays.
    if (music) await tv.locator('.headerAudioPlayerButton').evaluate(node => node.classList.remove('hide'));
    await tv.waitForTimeout(1500);

    const buttons = [ 'headerSyncButton', ...(music ? [ 'headerAudioPlayerButton' ] : []), 'headerSearchButton', 'psw-header', 'headerUserButton' ];
    const press = async (from, key, times) => {
        await from.focus();
        const path = [];
        for (let i = 0; i < times; i++) {
            await tv.waitForTimeout(250); // focused buttons grow, which moves their edges
            await tv.keyboard.press(key);
            path.push(await tv.evaluate(names => names.find(n => document.activeElement.classList.contains(n))
                || document.activeElement.textContent.trim(), buttons));
        }
        return path;
    };
    const name = `${width}px, ${view}${music ? ', music playing' : ''}`;
    // Below 1600px the tabs have a row of their own under the buttons, so only the way between the buttons is fixed.
    if (width >= 1600) assert.deepEqual(await press(tv.locator('.emby-tab-button').last(), 'ArrowRight', 1), buttons.slice(0, 1), name);
    assert.deepEqual(await press(tv.locator('.headerSyncButton'), 'ArrowRight', buttons.length - 1), buttons.slice(1), name);
    assert.deepEqual(await press(tv.locator('.headerUserButton'), 'ArrowLeft', buttons.length - 1), buttons.slice(0, -1).reverse(), name);
    if (process.env.SHOTS) await tv.screenshot({ path: `${process.env.SHOTS}/header-${width}-${view}${music ? '-music' : ''}.png` });
    await context.close();
    console.log(`[header] ok  every button can be reached: ${name}`);
}

const cases = [ 1920, 1600, 1280 ].flatMap(width => [ 'home', 'movies' ].flatMap(view => [ false, true ].map(music => [ width, view, music ])));
const failures = [];
await Promise.all(Array.from({ length: 4 }, async () => {
    while (cases.length) await walk(...cases.shift()).catch(e => failures.push(e));
}));
await browser.close();
for (const failure of failures) console.error(failure.message);
assert.equal(failures.length, 0, `${failures.length} walks through the header failed`);
assert.deepEqual(errors, []);
