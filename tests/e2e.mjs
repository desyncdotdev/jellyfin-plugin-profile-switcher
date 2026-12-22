// Usage: node e2e.mjs <desktop|webos>. run.sh starts the server it expects.
// WEBOS_FRONTEND points at the frontend folder of a jellyfin-webos checkout.
import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

const mode = process.argv[2];
const SERVER = process.env.JELLYFIN_URL || 'http://localhost:18096';
const SHOTS = process.env.SHOTS || '.';
const ok = text => console.log(`[${mode}] ok  ${text}`);

const browser = await chromium.launch({
    channel: 'chrome',
    args: mode === 'webos' ? [ '--disable-web-security', '--disable-site-isolation-trials', '--disable-features=IsolateOrigins,site-per-process,LocalNetworkAccessChecks' ] : []
});
const context = await browser.newContext({
    viewport: mode === 'webos' ? { width: 1920, height: 1080 } : { width: 1280, height: 800 },
    ...(mode === 'webos' && { userAgent: 'Mozilla/5.0 (Web0S; Linux/SmartTV) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/87.0.4280.88 Safari/537.36 WebAppManager' })
});
const page = await context.newPage();
page.setDefaultTimeout(15000);
const errors = [];
page.on('pageerror', e => {
    // Jellyfin 12.0 reports this itself when a page closes while it is still loading.
    if (e.message !== 'CancelledError') errors.push(e.message);
});

let app; // the frame the web client runs in
let shellServer;
let messages;

const picker = () => app.locator('.psw');
const card = name => app.locator('.psw-card', { hasText: name });
const shot = name => page.screenshot({ path: join(SHOTS, `${mode}-${name}.png`) });
const signedInAs = async () => app.evaluate(async () => (await window.ApiClient.getCurrentUser(false)).Name);
const waitForUser = async name => {
    const end = Date.now() + 15000;
    for (;;) {
        const user = await signedInAs().catch(() => null);
        if (user === name) break;
        if (Date.now() > end) assert.fail(`expected ${name} to be signed in, got ${user}`);
        await page.waitForTimeout(200);
    }
    await app.waitForFunction(() => location.hash.startsWith('#/home'));
};
const signIn = async name => {
    const manual = app.locator('#loginPage .btnManual');
    await app.locator('#loginPage #txtManualName, #loginPage .btnManual').first().waitFor({ state: 'attached' });
    await page.waitForTimeout(1500);
    if (await manual.isVisible()) await manual.click();
    await app.locator('#txtManualName').fill(name);
    await app.locator('#txtManualPassword').fill(`${name.toLowerCase()}pw`);
    await app.locator('#loginPage .manualLoginForm button[type=submit]').click();
    await waitForUser(name);
    await app.waitForFunction(n => Object.values(JSON.parse(localStorage['profileSwitcher.profiles'] || '{}'))
        .some(s => Object.values(s).some(p => p.name === n)), name);
};
const openPicker = async () => {
    await app.locator(mode === 'webos' ? '.psw-header' : '.psw-toolbar').click();
    await picker().waitFor();
};

if (mode === 'webos') {
    const root = process.env.WEBOS_FRONTEND;
    // Stands in for the TV system library; the rest of the app is the real thing.
    const tv = `window.webOS = { deviceInfo: cb => setTimeout(() => cb({ modelName: 'TEST', screenWidth: 1920, screenHeight: 1080 }), 50),
        fetchAppInfo: cb => cb({ version: '1.2.2' }), platformBack() {}, service: { request: () => ({ cancel() {} }) } };`;
    shellServer = createServer(async (req, res) => {
        const path = req.url.split('?')[0];
        if (path.endsWith('webOSTV.js')) return res.end(tv);
        if (path.endsWith('webOSTV-dev.js')) return res.end('');
        try {
            const body = await readFile(join(root, path === '/' ? 'index.html' : path));
            res.setHeader('Content-Type', { js: 'text/javascript', css: 'text/css', html: 'text/html' }[path.split('.').pop()] || (path === '/' ? 'text/html' : 'application/octet-stream'));
            res.end(body);
        } catch { res.statusCode = 404; res.end(); }
    }).listen(0);
    const shellUrl = `http://localhost:${shellServer.address().port}/`;
    const launch = async p => {
        await p.goto(shellUrl);
        if (await p.locator('#baseurl').isVisible()) {
            await p.locator('#baseurl').fill(SERVER);
            await p.locator('#connect').click();
        }
        for (;;) {
            const frame = p.frames().find(f => f.url().startsWith(SERVER));
            if (frame) return frame;
            await p.waitForTimeout(50);
        }
    };
    app = await launch(page);
    messages = launch;
} else {
    app = page;
    await page.goto(`${SERVER}/web/`);
}

await signIn('Alex');
assert.equal(await picker().count(), 0);
ok('first sign-in shows no picker and is remembered');

const deviceId = await app.evaluate(() => window.ApiClient.deviceId());
if (mode === 'webos') {
    assert.equal(await app.evaluate(() => window.NativeShell.AppHost.appName()), 'Jellyfin for WebOS');
    await app.locator('.psw-header').waitFor();
    await shot('home');
    const focusStyle = async selector => {
        // The home page takes the focus once when its cards have loaded, so try again if that happens in between.
        for (let i = 0; i < 5; i++) {
            await app.locator(selector).focus();
            await page.waitForTimeout(500);
            if (await app.locator(selector).evaluate(node => document.activeElement === node)) break;
        }
        return app.locator(selector).evaluate(node => {
            const { color, transform } = getComputedStyle(node);
            return { focused: document.activeElement === node, color, transform };
        });
    };
    const searchFocus = await focusStyle('.headerSearchButton');
    assert.equal(searchFocus.focused, true);
    assert.notEqual(searchFocus.transform, 'none');
    assert.deepEqual(await focusStyle('.psw-header'), searchFocus);
    await shot('header-focus');
    ok('the header button is highlighted like the ones next to it');
}

if (mode === 'desktop') {
    for (const [ name, width ] of [ [ 'phone', 390 ], [ 'home', 1280 ] ]) {
        await page.setViewportSize({ width, height: 800 });
        // The page can still move while it adapts to the new size, so measure both at once and wait for them to settle.
        const measure = () => page.evaluate(() => [ '.psw-toolbar', '[aria-controls=app-user-menu]' ]
            .map(selector => document.querySelector(selector)?.getBoundingClientRect().toJSON()));
        const isBeside = ([ icon, avatar ]) => icon && avatar && icon.width > 0
            && icon.right <= avatar.left && avatar.right <= width
            && Math.abs(icon.top + icon.bottom - avatar.top - avatar.bottom) < 4;
        const end = Date.now() + 10000;
        let boxes = await measure();
        while (!isBeside(boxes) && Date.now() < end) {
            await page.waitForTimeout(100);
            boxes = await measure();
        }
        assert.ok(isBeside(boxes), `the buttons are not side by side at ${width}px: ${JSON.stringify(boxes)}`);
        await shot(name);
    }
    ok('the switch button sits next to the user button');
}

await openPicker();
await card('Add profile').click();
await signIn('Robin');
ok('Add profile signs in a second user');

await openPicker();
assert.equal(await app.locator('.psw-card').count(), 3);
assert.match(await app.evaluate(() => document.activeElement.textContent), /Robin/);
await shot('picker');
await page.keyboard.press('ArrowLeft');
assert.match(await app.evaluate(() => document.activeElement.textContent), /Alex/);
await page.keyboard.press('Enter');
await waitForUser('Alex');
ok('arrow keys and OK switch to Alex without a password');

assert.equal(await app.evaluate(() => window.ApiClient.deviceId()), deviceId);
if (mode === 'webos') {
    const shell = await app.evaluate(() => ({ name: window.NativeShell?.AppHost.appName(), exit: window.NativeShell?.AppHost.supports('exit'), tv: document.documentElement.classList.contains('layout-tv') }));
    assert.deepEqual(shell, { name: 'Jellyfin for WebOS', exit: true, tv: true });
    ok('TV integration survives a switch');
    await openPicker();
    await card('Robin').click();
    await waitForUser('Robin');
    assert.equal(await app.evaluate(() => window.NativeShell?.AppHost.appName()), 'Jellyfin for WebOS');
    ok('TV integration survives a second switch');

    const second = await context.newPage();
    app = await messages(second);
    await picker().waitFor();
    ok('opening the app again asks who is watching');
    await second.waitForTimeout(4000);
    assert.equal(await app.evaluate(() => !!document.activeElement.closest('.psw')), true);
    ok('focus stays on the picker while Jellyfin loads underneath');
    await second.screenshot({ path: join(SHOTS, 'webos-start.png') });
    await second.keyboard.press('Enter');
    await picker().waitFor({ state: 'detached' });
    assert.equal(await signedInAs(), 'Robin');
    ok('choosing the current profile continues straight away');
} else {
    await openPicker();
    await page.keyboard.press('Escape');
    await picker().waitFor({ state: 'detached' });
    ok('Escape closes the picker');

    await page.locator('[aria-controls=app-user-menu]').click();
    await page.locator('.psw-menu').click();
    await picker().waitFor();
    await page.keyboard.press('Escape');
    await picker().waitFor({ state: 'detached' });
    ok('the user menu opens the picker too');

    // Signing out ends that login on the server, so the profile leaves the picker.
    await page.locator('[aria-controls=app-user-menu]').click();
    await page.locator('#app-user-menu li', { hasText: 'Sign Out' }).click();
    await page.locator('.psw-login').click();
    await card('Alex').waitFor({ state: 'detached' });
    ok('a signed-out user leaves the picker');
    await shot('signed-out');
    await card('Robin').click();
    await waitForUser('Robin');
    ok('the other user can still be chosen from the sign-in page');

    const token = await page.evaluate(() => window.ApiClient.accessToken());
    await openPicker();
    await page.locator('.psw-act').click();
    await card('Robin').click();
    await page.locator('#loginPage').waitFor();
    const status = (await fetch(`${SERVER}/Users/Me`, { headers: { Authorization: `MediaBrowser Token="${token}"` } })).status;
    assert.equal(status, 401);
    ok('removing a profile signs it out on the server');
}

assert.deepEqual(errors, []);
ok('no page errors');
await browser.close();
shellServer?.close();
