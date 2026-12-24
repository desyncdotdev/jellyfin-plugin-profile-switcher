// Usage: node settings.mjs. Changes the plugin settings on the server that run.sh starts and checks which buttons show.
import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';
import { join } from 'node:path';

const SERVER = process.env.JELLYFIN_URL || 'http://localhost:18096';
const ok = text => console.log(`[settings] ok  ${text}`);

const browser = await chromium.launch({ channel: 'chrome' });
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
page.setDefaultTimeout(15000);
const errors = [];
page.on('pageerror', e => {
    // Jellyfin 12.0 reports this itself when a page closes while it is still loading.
    if (e.message !== 'CancelledError') errors.push(e.message);
});

await page.goto(`${SERVER}/web/`);
await page.locator('#loginPage #txtManualName, #loginPage .btnManual').first().waitFor({ state: 'attached' });
await page.waitForTimeout(1500);
if (await page.locator('#loginPage .btnManual').isVisible()) await page.locator('#loginPage .btnManual').click();
await page.locator('#txtManualName').fill('Alex');
await page.locator('#txtManualPassword').fill('alexpw');
await page.locator('#loginPage .manualLoginForm button[type=submit]').click();
await page.waitForFunction(() => location.hash.startsWith('#/home'));

const boxes = [ 'ShowInTopBarOnTv', 'ShowInTopBar', 'ShowInUserMenu' ];
const settingsPage = async () => {
    await page.goto(`${SERVER}/web/#/configurationpage?name=${encodeURIComponent('Profile Switcher')}`);
    await page.reload();
    // The page fills in the number once it has the settings.
    await page.waitForFunction(() => document.querySelector('#AskAgainMinutes')?.value === '30');
    return Promise.all(boxes.map(id => page.locator(`#${id}`).isChecked()));
};
const save = async values => {
    await settingsPage();
    for (const [ i, id ] of boxes.entries()) {
        if (await page.locator(`#${id}`).isChecked() !== values[i]) await page.locator(`label:has(#${id})`).click();
    }
    const saved = page.waitForResponse(r => r.request().method() === 'POST' && /\/Plugins\/.*\/Configuration/i.test(r.url()));
    await page.locator('#ProfileSwitcherConfigForm button[type=submit]').click();
    assert.ok((await saved).ok());
    assert.deepEqual(await settingsPage(), values);
};
// Which of the places in `boxes` have a button after loading the home page
const shown = async () => {
    const count = async (layout, ready, selectors) => {
        await page.evaluate(l => (l ? localStorage.setItem('layout', l) : localStorage.removeItem('layout')), layout);
        await page.goto(`${SERVER}/web/#/home`);
        await page.reload();
        await page.locator(ready).waitFor({ state: 'attached' });
        await page.waitForTimeout(2500); // the script looks for places to add buttons every second
        return Promise.all(selectors.map(async s => await page.locator(s).count() > 0));
    };
    const tv = await count('tv', '.headerUserButton:not(.hide)', [ '.psw-header' ]);
    return [ ...tv, ...await count(null, '#app-user-menu ul', [ '.psw-toolbar', '.psw-menu' ]) ];
};

// Jellyfin throws an error when it leaves the home page just as the rows are added, so unload the page instead.
await page.goto('about:blank');
await page.goto(`${SERVER}/web/#/dashboard`);
const menuItem = page.locator('[aria-labelledby=plugins-subheader] a', { hasText: 'Profile Switcher' });
assert.match(await menuItem.textContent(), /^switch_account/);
await menuItem.click();
await page.locator('#ProfileSwitcherConfigForm').waitFor();
ok('the dashboard menu opens the settings');

assert.deepEqual(await settingsPage(), [ true, true, true ]);
await page.screenshot({ path: join(process.env.SHOTS || '.', 'settings.png') });
ok('every place is on by default');
for (const values of [ [ true, false, false ], [ false, true, false ], [ false, false, true ], [ false, false, false ] ]) {
    await save(values);
    assert.deepEqual(await shown(), values);
    ok(`${boxes.filter((_, i) => values[i]).join(', ') || 'nothing'} shows on its own`);
}

assert.deepEqual(errors, []);
ok('no page errors');
await browser.close();
