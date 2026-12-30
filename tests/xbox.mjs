// Usage: node xbox.mjs. Drives the picker with Xbox controller keys as trusted events on the server that run.sh starts.
import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';

const SERVER = process.env.JELLYFIN_URL || 'http://localhost:18096';
const ok = text => console.log(`[xbox] ok  ${text}`);
const browser = await chromium.launch({ channel: 'chrome' });
const context = await browser.newContext({
    viewport: { width: 1920, height: 1080 },
    locale: 'en-US',
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; Xbox) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36 Edg/140.0.0.0 WebView2 Xbox'
});
const errors = [];
const watch = page => page.on('pageerror', e => {
    // Jellyfin 12.0 reports this itself when a page closes while it is still loading.
    if (e.message !== 'CancelledError') errors.push(e.message);
});

const page = await context.newPage();
watch(page);
page.setDefaultTimeout(15000);
const cdp = await context.newCDPSession(page);

const press = async (client, code, key, repeat = false) => {
    await client.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', windowsVirtualKeyCode: code, key, autoRepeat: repeat });
    await client.send('Input.dispatchKeyEvent', { type: 'keyUp', windowsVirtualKeyCode: code, key });
};
const waitForUser = async (target, name) => {
    const end = Date.now() + 15000;
    for (;;) {
        const user = await target.evaluate(async () => (await window.ApiClient.getCurrentUser(false)).Name).catch(() => null);
        if (user === name) break;
        if (Date.now() > end) assert.fail(`expected ${name} to be signed in, got ${user}`);
        await target.waitForTimeout(200);
    }
    await target.waitForFunction(() => location.hash.startsWith('#/home'));
};
const signIn = async (target, name) => {
    const manual = target.locator('#loginPage .btnManual');
    await target.locator('#loginPage #txtManualName, #loginPage .btnManual').first().waitFor({ state: 'attached' });
    await target.waitForTimeout(1500);
    if (await manual.isVisible()) await manual.click();
    await target.locator('#txtManualName').fill(name);
    await target.locator('#txtManualPassword').fill(`${name.toLowerCase()}pw`);
    await target.locator('#loginPage .manualLoginForm button[type=submit]').click();
    await waitForUser(target, name);
    await target.waitForFunction(n => Object.values(JSON.parse(localStorage['profileSwitcher.profiles'] || '{}'))
        .some(s => Object.values(s).some(profile => profile.name === n)), name);
};
const focus = async (target, selector) => {
    // The home page takes the focus once when its cards load, so try again if that happens in between.
    for (let i = 0; i < 10; i++) {
        await target.locator(selector).focus();
        await target.waitForTimeout(400);
        if (await target.locator(selector).evaluate(node => document.activeElement === node)) return;
    }
    assert.fail(`${selector} could not keep the focus`);
};
const waitForFocus = async (target, label) => {
    await target.waitForFunction(label => {
        const node = document.activeElement;
        if (!node) return false;
        const name = node.querySelector('.psw-name');
        return (name ? name.textContent.trim() : node.textContent.trim()) === label;
    }, label);
};
const dpad = { 203: 'GamepadDPadUp', 204: 'GamepadDPadDown', 205: 'GamepadDPadLeft', 206: 'GamepadDPadRight' };
const stick = { 211: 'GamepadLeftThumbUp', 212: 'GamepadLeftThumbDown', 213: 'GamepadLeftThumbRight', 214: 'GamepadLeftThumbLeft' };
const move = async (code, label) => {
    await press(cdp, code, dpad[code] || stick[code]);
    await waitForFocus(page, label);
};

await page.goto(`${SERVER}/web/`);
await signIn(page, 'Alex');
assert.equal(await page.locator('.psw').count(), 0);
ok('first sign-in shows no picker and is remembered');

await page.locator('.psw-header:not(.hide)').click();
await page.locator('.psw').waitFor();
await page.locator('.psw-card', { hasText: 'Add profile' }).click();
await signIn(page, 'Robin');
ok('Add profile signs in Robin');

await page.locator('.psw-header:not(.hide)').waitFor();
await focus(page, '.psw-header');
await press(cdp, 195, 'GamepadA');
await page.locator('.psw').waitFor();
await waitForFocus(page, 'Robin');
ok('A on the header opens the picker with the current profile focused');

await press(cdp, 195, 'GamepadA', true);
assert.equal(await page.locator('.psw').count(), 1);
await waitForFocus(page, 'Robin');
ok('a repeated A keydown leaves the picker open');

assert.deepEqual(await page.locator('.psw-card .psw-name').allTextContents(), [ 'Alex', 'Robin', 'Add profile' ]);
assert.equal(await page.locator('.psw-act').textContent(), 'Remove a profile');
const positions = await page.evaluate(() => {
    const cards = Array.from(document.querySelectorAll('.psw-card'), node => node.getBoundingClientRect());
    const action = document.querySelector('.psw-act').getBoundingClientRect();
    return { cardBottom: Math.max(...cards.map(rect => rect.bottom)), actionTop: action.top };
});
assert.ok(positions.actionTop > positions.cardBottom, 'Remove a profile sits below the cards');
ok('profiles sort by name, with Add profile and Remove a profile below');

for (const [ code, label ] of [ [ 205, 'Alex' ], [ 206, 'Robin' ], [ 206, 'Add profile' ], [ 204, 'Remove a profile' ], [ 203, 'Robin' ] ]) {
    await move(code, label);
}
ok('D-pad left, right and down move the focus, and up returns to the cards');

for (const [ code, label ] of [ [ 214, 'Alex' ], [ 213, 'Robin' ], [ 212, 'Remove a profile' ], [ 211, 'Robin' ] ]) {
    await move(code, label);
}
ok('the thumbstick codes move the focus the same way');

const hidden = await page.evaluate(() => {
    const seen = [];
    const listener = e => seen.push(e.keyCode);
    document.addEventListener('keydown', listener);
    const send = code => {
        const event = new KeyboardEvent('keydown', { keyCode: code, bubbles: true, cancelable: true });
        if (event.keyCode !== code) Object.defineProperty(event, 'keyCode', { value: code });
        return document.activeElement.dispatchEvent(event);
    };
    const unhandled = send(116);
    const handled = send(37);
    document.removeEventListener('keydown', listener);
    return { unhandled, handled, seen };
});
assert.equal(hidden.unhandled, true);
assert.equal(hidden.handled, false);
assert.deepEqual(hidden.seen, []);
await waitForFocus(page, 'Alex');
ok('unhandled keys are hidden from Jellyfin but not cancelled; handled keys are cancelled');

await press(cdp, 195, 'GamepadA');
await waitForUser(page, 'Alex');
assert.equal(await page.locator('.psw').count(), 0);
ok('A on Alex switches without a password');

await page.locator('.psw-header:not(.hide)').click();
await page.locator('.psw').waitFor();
await waitForFocus(page, 'Alex');
await move(204, 'Remove a profile');
await press(cdp, 195, 'GamepadA');
await page.locator('.psw-removing').waitFor();
assert.equal(await page.locator('.psw h1').textContent(), 'Remove a profile');
ok('A enters remove mode from Remove a profile');

await press(cdp, 196, 'GamepadB');
await page.locator('.psw-removing').waitFor({ state: 'detached' });
assert.equal(await page.locator('.psw').count(), 1);
assert.equal(await page.locator('.psw h1').textContent(), 'Who\u2019s watching?');
ok('B leaves remove mode without closing the picker');

await press(cdp, 196, 'GamepadB');
await page.locator('.psw').waitFor({ state: 'detached' });
ok('B closes the picker');

const second = await context.newPage();
watch(second);
second.setDefaultTimeout(15000);
const cdp2 = await context.newCDPSession(second);
await second.goto(`${SERVER}/web/`);
await second.locator('.psw').waitFor();
await waitForFocus(second, 'Alex');
ok('a fresh window shows the picker on its own');

await press(cdp2, 206, 'GamepadDPadRight');
await waitForFocus(second, 'Robin');
await press(cdp2, 195, 'GamepadA');
await waitForUser(second, 'Robin');
assert.equal(await second.locator('.psw').count(), 0);
ok('D-pad and A switch profiles in the fresh window');

assert.deepEqual(errors, []);
ok('no page errors');
await browser.close();
