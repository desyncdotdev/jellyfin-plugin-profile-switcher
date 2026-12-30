/*
 * Profile Switcher client. Runs in <head>, before the Jellyfin web client starts.
 *
 * Written in ES5 without fetch or Promise: LG TVs run browsers as old as Chrome 38.
 */
(function () {
    'use strict';

    if (window.ProfileSwitcher) return;

    var CREDENTIALS = 'jellyfin_credentials'; // where the web client keeps the current login
    var PROFILES = 'profileSwitcher.profiles'; // localStorage: { serverId: { userId: profile } }
    var PENDING = 'profileSwitcher.pending'; // sessionStorage: the switch to apply after the reload
    var ASKED = 'profileSwitcher.asked'; // sessionStorage: set once the picker has shown in this window

    var tag = document.currentScript;
    var askMode = (tag && tag.getAttribute('data-ask')) || 'Tv';
    var askAgainMinutes = parseInt((tag && tag.getAttribute('data-ask-again')) || '0', 10);
    var buttonPlaces = ((tag && tag.getAttribute('data-buttons')) || '').split(' '); // any of: tv-bar, bar, menu

    /* ---------- Storage ---------- */

    function read(storage, key) {
        try {
            return JSON.parse(storage.getItem(key)) || {};
        } catch (err) {
            return {};
        }
    }

    function write(storage, key, value) {
        storage.setItem(key, JSON.stringify(value));
    }

    // The web client uses the server it connected to last.
    function lastServer(credentials) {
        return (credentials.Servers || []).slice().sort(function (a, b) {
            return (b.DateLastAccessed || 0) - (a.DateLastAccessed || 0);
        })[0] || null;
    }

    function currentServer() {
        return lastServer(read(localStorage, CREDENTIALS));
    }

    function remembersLogin() {
        return localStorage.getItem('enableAutoLogin') !== 'false';
    }

    function currentUserId() {
        var server = currentServer();
        return server && server.AccessToken && remembersLogin() ? server.UserId : null;
    }

    function getProfiles() {
        var server = currentServer();
        var saved = (server && read(localStorage, PROFILES)[server.Id]) || {};
        return Object.keys(saved).map(function (id) {
            return saved[id];
        }).sort(function (a, b) {
            return (a.name || '').localeCompare(b.name || '');
        });
    }

    function saveProfile(serverId, profile) {
        var all = read(localStorage, PROFILES);
        all[serverId] = all[serverId] || {};
        all[serverId][profile.id] = profile;
        write(localStorage, PROFILES, all);
    }

    // Only removes the login it was asked about, so a newer login of the same user stays.
    function forgetProfile(serverId, profile) {
        var all = read(localStorage, PROFILES);
        var saved = all[serverId] && all[serverId][profile.id];
        if (saved && saved.token === profile.token) {
            delete all[serverId][profile.id];
            write(localStorage, PROFILES, all);
        }
    }

    /* ---------- Server calls ---------- */

    function baseUrl() {
        return location.href.split(/[?#]/)[0].replace(/\/web\/[^\/]*$/i, '');
    }

    function request(method, path, token, done) {
        var xhr = new XMLHttpRequest();
        xhr.open(method, baseUrl() + path);
        xhr.timeout = 8000;
        xhr.setRequestHeader('Authorization', 'MediaBrowser Token="' + encodeURIComponent(token) + '"');
        xhr.onloadend = function () {
            var body = null;
            try {
                body = JSON.parse(xhr.responseText);
            } catch (err) { /* no JSON body */ }
            done(xhr.status, body);
        };
        xhr.send();
    }

    // Checks that a saved login still works, and refreshes its name and picture.
    function refreshProfile(serverId, profile, done) {
        request('GET', '/Users/Me', profile.token, function (status, user) {
            if (status === 200 && user && user.Id) {
                profile.name = user.Name;
                profile.imageTag = user.PrimaryImageTag || null;
                saveProfile(serverId, profile);
            } else if (status === 401) {
                deadTokens[profile.token] = true;
                forgetProfile(serverId, profile);
            }
            if (done) done(status);
        });
    }

    /* ---------- Remembering logins ---------- */

    var deadTokens = {};

    function rememberCurrentLogin() {
        var server = currentServer();
        if (!server || !server.Id || !currentUserId() || deadTokens[server.AccessToken]) return;

        var saved = (read(localStorage, PROFILES)[server.Id] || {})[server.UserId];
        if (saved && saved.token === server.AccessToken) return;

        var profile = {
            id: server.UserId,
            name: (saved && saved.name) || '',
            imageTag: (saved && saved.imageTag) || null,
            token: server.AccessToken
        };
        saveProfile(server.Id, profile);
        refreshProfile(server.Id, profile);
    }

    /* ---------- Switching ---------- */

    /*
     * The webOS app puts its TV integration (window.NativeShell) into the page once, on the first load.
     * Keep it so that it can be put back after the reload.
     */
    function captureShell() {
        var scripts = document.querySelectorAll('script:not([src])');
        for (var i = 0; i < scripts.length; i++) {
            var text = scripts[i].textContent;
            if (window.AppInfo && text.indexOf('window.NativeShell =') !== -1) {
                var css = '';
                var styles = document.querySelectorAll('body > style, style[data-profile-switcher-shell]');
                for (var j = 0; j < styles.length; j++) css += styles[j].textContent + '\n';
                return { appInfo: window.AppInfo, deviceInfo: window.DeviceInfo, js: text, css: css };
            }
        }
        return null;
    }

    function restoreShell(shell) {
        if (!shell || window.NativeShell) return;

        window.AppInfo = shell.appInfo;
        window.DeviceInfo = shell.deviceInfo;

        var script = document.createElement('script');
        script.textContent = shell.js;
        document.head.appendChild(script);

        var style = document.createElement('style');
        style.setAttribute('data-profile-switcher-shell', '');
        style.textContent = shell.css;
        document.head.appendChild(style);
    }

    /*
     * A full reload keeps one user's cached pages from showing up for the next. The login itself is
     * swapped after the reload, when the web client is not running and cannot write its own copy back.
     * Without a profile, the web client opens its sign-in page.
     */
    function reloadAs(profile) {
        write(sessionStorage, PENDING, {
            serverId: currentServer().Id,
            userId: profile ? profile.id : null,
            shell: captureShell()
        });
        history.replaceState(null, '', location.pathname + location.search + '#/home');
        location.reload();
    }

    function applyPendingSwitch() {
        if (!sessionStorage.getItem(PENDING)) return false;
        var pending = read(sessionStorage, PENDING);
        sessionStorage.removeItem(PENDING);

        restoreShell(pending.shell);

        var credentials = read(localStorage, CREDENTIALS);
        var profile = (read(localStorage, PROFILES)[pending.serverId] || {})[pending.userId];
        (credentials.Servers || []).forEach(function (server) {
            if (server.Id === pending.serverId) {
                server.UserId = profile ? profile.id : null;
                server.AccessToken = profile ? profile.token : null;
            }
        });
        write(localStorage, CREDENTIALS, credentials);
        if (profile) localStorage.setItem('enableAutoLogin', 'true');
        return true;
    }

    /* ---------- Picker ---------- */

    var overlay = null;
    var removing = false;
    var busy = false;
    var focusBefore = null;
    var lastFocus = null;

    var CSS = [
        '.psw{position:fixed;top:0;right:0;bottom:0;left:0;z-index:100000;overflow:auto;background:#101010;color:#fff;',
        'font-family:inherit;text-align:center;cursor:default}',
        '.psw *{box-sizing:border-box}',
        '.psw-in{display:-webkit-flex;display:flex;-webkit-flex-direction:column;flex-direction:column;',
        '-webkit-justify-content:center;justify-content:center;min-height:100%;padding:4vh 5vw}',
        '.psw h1{margin:0 0 5vh;font-size:44px;font-size:calc(22px + 1.8vw);font-weight:400}',
        '.psw-list{margin:0 -12px}',
        '.psw button{font:inherit;color:inherit;background:none;border:0;cursor:pointer;outline:0;-webkit-tap-highlight-color:transparent}',
        '.psw-card{display:inline-block;vertical-align:top;width:200px;width:calc(104px + 7vw);margin:0 12px 24px;padding:0}',
        '.psw-pic{display:block;position:relative;width:100%;padding-top:100%;border-radius:8px;background:#303030 center/cover no-repeat;',
        'box-shadow:0 0 0 0 #fff;transition:box-shadow .12s,transform .12s}',
        '.psw-pic span{position:absolute;top:50%;left:0;width:100%;margin-top:-.6em;line-height:1.2;font-size:64px;font-size:calc(36px + 2.4vw)}',
        '.psw-name{display:block;margin-top:14px;font-size:20px;font-size:calc(14px + .5vw);line-height:1.3;color:#b8b8b8;',
        'overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
        '.psw-card:focus .psw-pic,.psw-card:hover .psw-pic{box-shadow:0 0 0 4px #fff;transform:scale(1.04)}',
        '.psw-card:focus .psw-name,.psw-card:hover .psw-name{color:#fff}',
        '.psw-now .psw-name{color:#00a4dc}',
        '.psw-removing .psw-pic{opacity:.55}',
        '.psw-msg{min-height:1.5em;margin:1vh 0 2vh;font-size:18px;font-size:calc(13px + .4vw);color:#ffb4a8}',
        '.psw .psw-act{margin:0 8px 8px;padding:10px 22px;border-radius:4px;background:#292929;font-size:18px;font-size:calc(13px + .4vw)}',
        '.psw .psw-act:focus,.psw .psw-act:hover{background:#fff;color:#101010}',
        '@media (prefers-reduced-motion:reduce){.psw-pic{transition:none}}'
    ].join('');

    var COLORS = ['#00617f', '#7b3fa0', '#a8442a', '#2e6b3a', '#8a5a00', '#3b4fa3'];

    function el(name, className, text) {
        var node = document.createElement(name);
        if (className) node.className = className;
        if (text) node.textContent = text;
        return node;
    }

    function button(className, onClick) {
        var node = el('button', className);
        node.type = 'button';
        node.addEventListener('click', onClick);
        return node;
    }

    function profileCard(profile, isCurrent) {
        var name = profile.name || 'Unknown';
        var card = button('psw-card' + (isCurrent ? ' psw-now' : ''), function () {
            if (removing) remove(profile);
            else choose(profile);
        });
        card.setAttribute('data-id', profile.id);
        card.setAttribute('aria-label', (removing ? 'Remove ' : '') + name + (isCurrent ? ', current profile' : ''));

        var picture = el('span', 'psw-pic');
        if (removing) {
            picture.appendChild(el('span', '', '\u2715'));
        } else if (!profile.imageTag) {
            picture.appendChild(el('span', '', name.charAt(0).toUpperCase()));
        }
        if (profile.imageTag) {
            picture.style.backgroundImage = 'url("' + baseUrl() + '/UserImage?userId=' + encodeURIComponent(profile.id)
                + '&tag=' + encodeURIComponent(profile.imageTag) + '")';
        } else {
            picture.style.backgroundColor = COLORS[parseInt(profile.id.slice(-4), 16) % COLORS.length] || COLORS[0];
        }
        card.appendChild(picture);
        card.appendChild(el('span', 'psw-name', name));
        return card;
    }

    function render(message) {
        if (!overlay) return;
        var active = document.activeElement;
        var focusId = active && overlay.contains(active) ? active.getAttribute('data-id') : currentUserId();
        var profiles = getProfiles();
        var userId = currentUserId();
        if (!profiles.length) removing = false;

        var inner = el('div', 'psw-in' + (removing ? ' psw-removing' : ''));
        inner.appendChild(el('h1', '', removing ? 'Remove a profile' : 'Who\u2019s watching?'));

        var list = el('div', 'psw-list');
        profiles.forEach(function (profile) {
            list.appendChild(profileCard(profile, profile.id === userId));
        });
        if (!removing) {
            var add = button('psw-card', function () {
                reloadAs(null);
            });
            add.setAttribute('data-id', 'add');
            var plus = el('span', 'psw-pic');
            plus.appendChild(el('span', '', '+'));
            add.appendChild(plus);
            add.appendChild(el('span', 'psw-name', 'Add profile'));
            list.appendChild(add);
        }
        inner.appendChild(list);

        var note = el('div', 'psw-msg', message);
        note.setAttribute('role', 'status');
        inner.appendChild(note);

        var actions = el('div');
        if (profiles.length) {
            var manage = button('psw-act', function () {
                removing = !removing;
                render();
            });
            manage.textContent = removing ? 'Done' : 'Remove a profile';
            manage.setAttribute('data-id', 'manage');
            actions.appendChild(manage);
        }
        inner.appendChild(actions);

        overlay.innerHTML = '';
        overlay.appendChild(inner);

        var buttons = getButtons();
        var target = buttons.filter(function (node) {
            return node.getAttribute('data-id') === focusId;
        })[0] || buttons[0];
        target.focus();
    }

    function open() {
        var server = currentServer();
        if (overlay || !server) return;

        rememberCurrentLogin();
        removing = false;
        busy = false;
        focusBefore = document.activeElement;
        sessionStorage.setItem(ASKED, '1');

        if (!document.getElementById('psw-style')) {
            var style = el('style', '', CSS);
            style.id = 'psw-style';
            document.head.appendChild(style);
        }
        overlay = el('div', 'psw');
        overlay.setAttribute('role', 'dialog');
        overlay.setAttribute('aria-modal', 'true');
        overlay.setAttribute('aria-label', 'Who\u2019s watching?');
        // Next to <body> rather than in it: <body> may not exist yet, and the web client owns its contents.
        document.documentElement.appendChild(overlay);
        render();

        getProfiles().forEach(function (profile) {
            var before = JSON.stringify(profile);
            refreshProfile(server.Id, profile, function (status) {
                if (status === 401 || (status === 200 && JSON.stringify(profile) !== before)) render();
            });
        });
    }

    function close() {
        if (!overlay) return;
        document.documentElement.removeChild(overlay);
        overlay = null;
        if (focusBefore && focusBefore !== document.body && document.contains(focusBefore)) focusBefore.focus();
        focusBefore = null;
    }

    function choose(profile) {
        if (busy) return;
        if (profile.id === currentUserId()) {
            close();
            return;
        }
        busy = true;
        refreshProfile(currentServer().Id, profile, function (status) {
            busy = false;
            if (!overlay) return;
            if (status === 200) {
                reloadAs(profile);
            } else if (status === 401) {
                render(profile.name + ' was signed out. Choose Add profile to sign in again.');
            } else {
                render('Could not reach the server. Try again.');
            }
        });
    }

    function remove(profile) {
        if (busy) return;
        busy = true;
        var serverId = currentServer().Id;
        var wasCurrent = profile.id === currentUserId();
        request('POST', '/Sessions/Logout', profile.token, function (status) {
            busy = false;
            if ((status < 200 || status >= 300) && status !== 401) {
                render('Could not reach the server. Try again.');
                return;
            }
            deadTokens[profile.token] = true;
            forgetProfile(serverId, profile);
            if (wasCurrent) reloadAs(null);
            else render();
        });
    }

    /* ---------- Remote control and keyboard ---------- */

    function getButtons() {
        return Array.prototype.slice.call(overlay.querySelectorAll('button'));
    }

    function moveFocus(action) {
        var buttons = getButtons();
        var index = buttons.indexOf(document.activeElement);
        if (index === -1) {
            buttons[0].focus();
            return;
        }
        var from = buttons[index].getBoundingClientRect();

        if (action === 'left' || action === 'right') {
            var next = buttons[index + (action === 'left' ? -1 : 1)];
            if (next && Math.abs(next.getBoundingClientRect().top - from.top) < 5) next.focus();
            return;
        }

        var best = null;
        var bestScore = Infinity;
        buttons.forEach(function (node) {
            var to = node.getBoundingClientRect();
            var distance = action === 'up' ? from.top - to.top : to.top - from.top;
            if (distance < 5) return;
            var score = distance * 10 + Math.abs((to.left + to.right) - (from.left + from.right));
            if (score < bestScore) {
                bestScore = score;
                best = node;
            }
        });
        if (best) best.focus();
    }

    /*
     * Key codes sent by remotes and controllers: browser arrow keys, the LG and Samsung remote keys, and
     * the Xbox/UWP gamepad codes that the web client's keyboard navigation uses.
     */
    var KEY_ACTIONS = {
        37: 'left', 140: 'left', 205: 'left', 214: 'left',
        38: 'up', 138: 'up', 203: 'up', 211: 'up',
        39: 'right', 141: 'right', 206: 'right', 213: 'right',
        40: 'down', 139: 'down', 204: 'down', 212: 'down',
        13: 'select', 32: 'select', 195: 'select',
        27: 'back', 461: 'back', 10009: 'back', 196: 'back'
    };

    /*
     * Registered before the web client's own handlers, so the page underneath never sees a key while the
     * picker is open: Jellyfin would move focus on its hidden page, go back, or control playback.
     * Keys without an action are only hidden, not cancelled, so Tab and browser shortcuts such as F5 keep
     * working.
     */
    window.addEventListener('keydown', function (e) {
        if (!overlay) return;
        e.stopImmediatePropagation();
        var action = KEY_ACTIONS[e.keyCode];
        if (!action || e.ctrlKey || e.altKey || e.metaKey) return;
        e.preventDefault();

        if (action === 'left' || action === 'up' || action === 'right' || action === 'down') {
            moveFocus(action);
        } else if (action === 'select') {
            // A held select must not choose a profile right after the key that opened the picker.
            if (!e.repeat && overlay.contains(document.activeElement)) document.activeElement.click();
        } else if (action === 'back') {
            if (removing) {
                removing = false;
                render();
            } else {
                close();
            }
        }
    }, true);

    // The web client focuses its own page when it finishes loading or closes a menu. Take the focus back.
    window.addEventListener('focus', function (e) {
        if (!overlay || !(e.target instanceof Element)) return;
        if (overlay.contains(e.target)) {
            lastFocus = e.target;
        } else {
            e.stopImmediatePropagation();
            (overlay.contains(lastFocus) ? lastFocus : getButtons()[0]).focus();
        }
    }, true);

    // Open menus in the web client answer this event by pulling the focus back to themselves.
    window.addEventListener('focusin', function (e) {
        if (overlay) e.stopImmediatePropagation();
    }, true);

    /* ---------- Buttons in the web client ---------- */

    /*
     * On wide TV screens the web client gives the header tabs a focusable box of 55% of the screen, far wider than
     * the tabs. The switch button pushes the buttons next to it under that box, and moving right from there then
     * jumps back to the tabs. Fit the box to its tabs, and cap it so that long rows of tabs stay clear too.
     */
    var HEADER_CSS = '@media (min-width:100em){.layout-tv .skinHeader .sectionTabs{'
        + 'width:-webkit-fit-content;width:fit-content;max-width:35%}}';

    function showsButton(place) {
        return buttonPlaces.indexOf(place) !== -1;
    }

    function addButtons() {
        var tvLayout = document.documentElement.classList.contains('layout-tv');

        // TV and legacy layouts
        var userButton = document.querySelector('.skinHeader .headerUserButton');
        if (userButton && showsButton(tvLayout ? 'tv-bar' : 'bar') && !document.querySelector('.psw-header')) {
            var headerButton = button('headerButton headerButtonRight paper-icon-button-light psw-header', open);
            headerButton.title = 'Switch profile';
            headerButton.setAttribute('aria-label', 'Switch profile');
            // The web client's themes highlight focused header buttons with this class, which it sets only in the TV layout.
            if (tvLayout) headerButton.classList.add('show-focus');
            var icon = el('span', 'material-icons switch_account');
            icon.setAttribute('aria-hidden', 'true');
            headerButton.appendChild(icon);
            userButton.parentNode.insertBefore(headerButton, userButton);
            if (!document.getElementById('psw-header-style')) {
                var headerStyle = el('style', '', HEADER_CSS);
                headerStyle.id = 'psw-header-style';
                document.head.appendChild(headerStyle);
            }
        }
        var existing = document.querySelector('.psw-header');
        if (existing && userButton) {
            var hide = userButton.classList.contains('hide');
            if (existing.classList.contains('hide') !== hide) existing.classList.toggle('hide');
        }

        // Modern layout: copy the look of the user button, which has no padding because its picture fills it
        var avatarButton = document.querySelector('[aria-controls=app-user-menu]');
        if (avatarButton && showsButton('bar') && !avatarButton.parentNode.querySelector('.psw-toolbar')) {
            var toolbarButton = button(avatarButton.className + ' psw-toolbar', open);
            toolbarButton.title = 'Switch profile';
            toolbarButton.setAttribute('aria-label', 'Switch profile');
            toolbarButton.style.padding = '12px';
            var toolbarIcon = el('span', 'material-icons switch_account');
            toolbarIcon.setAttribute('aria-hidden', 'true');
            toolbarButton.appendChild(toolbarIcon);
            avatarButton.parentNode.style.whiteSpace = 'nowrap';
            avatarButton.parentNode.insertBefore(toolbarButton, avatarButton);
        }

        // Modern layout: copy the look of an existing entry in the user menu
        var menu = document.querySelector('#app-user-menu ul');
        if (menu && showsButton('menu') && menu.children.length && !menu.querySelector('.psw-menu')) {
            var model = menu.querySelector('li, a');
            if (model) {
                var item = el('li', model.className + ' psw-menu');
                item.setAttribute('role', 'menuitem');
                item.tabIndex = -1;
                var modelIcon = model.querySelector('.MuiListItemIcon-root');
                var itemIcon = el('div', modelIcon ? modelIcon.className : '');
                itemIcon.appendChild(el('span', 'material-icons switch_account'));
                itemIcon.firstChild.setAttribute('aria-hidden', 'true');
                item.appendChild(itemIcon);
                item.appendChild(el('span', '', 'Switch profile'));
                item.addEventListener('click', function () {
                    var backdrop = document.querySelector('#app-user-menu .MuiBackdrop-root');
                    if (backdrop) backdrop.click();
                    open();
                });
                item.addEventListener('keydown', function (e) {
                    if (e.keyCode === 13 || e.keyCode === 32) {
                        e.preventDefault();
                        item.click();
                    }
                });
                menu.insertBefore(item, menu.firstChild);
            }
        }

        // Sign-in page
        var quickConnect = document.querySelector('#loginPage .btnQuick');
        if (quickConnect && !document.querySelector('.psw-login') && getProfiles().length) {
            var loginButton = button('raised cancel block emby-button psw-login', open);
            loginButton.appendChild(el('span', '', 'Choose a saved profile'));
            quickConnect.parentNode.insertBefore(loginButton, quickConnect);
        }
    }

    /* ---------- Start ---------- */

    function isTv() {
        return /web0s|webos|tizen|smart-?tv|netcast|xbox/i.test(navigator.userAgent)
            || (localStorage.getItem('layout') || '').indexOf('tv') === 0
            || document.documentElement.classList.contains('layout-tv');
    }

    function asksByItself() {
        return askMode === 'All' || (askMode === 'Tv' && isTv());
    }

    function worthAsking() {
        return getProfiles().length > (currentUserId() ? 1 : 0);
    }

    var switched = applyPendingSwitch();
    rememberCurrentLogin();

    if (!switched && asksByItself() && worthAsking() && (!sessionStorage.getItem(ASKED) || !currentUserId())) {
        open();
    }

    var hiddenAt = 0;
    document.addEventListener('visibilitychange', function () {
        if (document.hidden) {
            hiddenAt = Date.now();
            return;
        }
        var away = hiddenAt ? Date.now() - hiddenAt : 0;
        hiddenAt = 0;
        if (askAgainMinutes > 0 && away >= askAgainMinutes * 60000
            && asksByItself() && worthAsking() && !document.querySelector('video')) {
            open();
        }
    });

    // The web client has no hook for "signed in" or "header drawn" that is available this early.
    setInterval(function () {
        rememberCurrentLogin();
        addButtons();
    }, 1000);

    window.ProfileSwitcher = { open: open };
})();
