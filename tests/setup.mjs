// Finishes the setup wizard of a new Jellyfin server and adds the users the tests sign in with.
const SERVER = process.env.JELLYFIN_URL || 'http://localhost:18096';

async function call(path, body, token) {
    const response = await fetch(SERVER + path, {
        method: body === undefined ? 'GET' : 'POST',
        headers: {
            'Content-Type': 'application/json',
            Authorization: `MediaBrowser Client="Setup", Device="Setup", DeviceId="setup", Version="1"${token ? `, Token="${token}"` : ''}`
        },
        body: body && JSON.stringify(body)
    });
    const text = await response.text();
    if (!response.ok) throw new Error(`${path} answered ${response.status}: ${text}`);
    return text.startsWith('{') ? JSON.parse(text) : text;
}

await call('/Startup/Configuration', { UICulture: 'en-US', MetadataCountryCode: 'US', PreferredMetadataLanguage: 'en' });
await call('/Startup/User');
await call('/Startup/User', { Name: 'Alex', Password: 'alexpw' });
await call('/Startup/Complete', null);
const { AccessToken } = await call('/Users/AuthenticateByName', { Username: 'Alex', Pw: 'alexpw' });
for (const name of ['Robin', 'Kids']) {
    await call('/Users/New', { Name: name, Password: `${name.toLowerCase()}pw` }, AccessToken);
}
// A library whose page has many header tabs
await call('/Library/VirtualFolders?name=Movies&collectionType=movies&refreshLibrary=false', { LibraryOptions: {} }, AccessToken);
