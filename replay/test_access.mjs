// Only a genuine Cloudflare Access token on the admin hostname opens the control room and the Friends page; everything else gets 404.
import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { createServer, request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

process.env.LEDGER_OUT = mkdtempSync(join(tmpdir(), 'access-'));
const { createAccess } = await import('./access.mjs');
const { createWebHandler } = await import('./web.mjs');

const pair = () => generateKeyPairSync('rsa', { modulusLength: 2048 });
const good = pair(), other = pair();
const config = { host: 'admin.example.com', team: 'team', aud: 'aud-1', fetchCerts: async () => ({ keys: [{ ...good.publicKey.export({ format: 'jwk' }), kid: 'k1' }] }) };
const b64 = value => Buffer.from(JSON.stringify(value)).toString('base64url');
const token = (claims = {}, { key = good.privateKey, alg = 'RS256', kid = 'k1' } = {}) => {
    const signed = `${b64({ alg, kid })}.${b64({ iss: 'https://team.cloudflareaccess.com', aud: ['aud-1'], exp: Math.floor(Date.now() / 1000) + 600, ...claims })}`;
    return `${signed}.${sign('RSA-SHA256', Buffer.from(signed), key).toString('base64url')}`;
};

const serve = async access => {
    const server = createServer(createWebHandler({ access, admin: (req, res) => res.writeHead(200).end('control room'), health: () => ({ ok: true }) }));
    await new Promise(done => server.listen(0, '127.0.0.1', done));
    const status = (path, host, jwt) => new Promise((done, fail) => request({ port: server.address().port, host: '127.0.0.1', path,
        headers: { host, 'cf-connecting-ip': '203.0.113.9', ...(jwt ? { 'cf-access-jwt-assertion': jwt } : {}) } }, res => { res.resume(); done(res.statusCode); }).on('error', fail).end());
    return { status, close: () => server.close() };
};

const site = await serve(createAccess(config));
for (const path of ['/admin', '/api/friends']) {
    assert.equal(await site.status(path, 'admin.example.com', token()), 200, `${path} opens with a genuine token`);
    assert.equal(await site.status(path, 'ADMIN.Example.com:443', token()), 200, `${path}: case and port of the host do not matter`);
    for (const [why, host, jwt] of [
        ['the public host, even with a genuine token', 'deadlock.tole.lol', token()],
        ['no token', 'admin.example.com', ''],
        ['a forged signature', 'admin.example.com', token({}, { key: other.privateKey })],
        ['another audience', 'admin.example.com', token({ aud: ['aud-2'] })],
        ['another issuer', 'admin.example.com', token({ iss: 'https://evil.cloudflareaccess.com' })],
        ['expired', 'admin.example.com', token({ exp: Math.floor(Date.now() / 1000) - 120 })],
        ['no expiry', 'admin.example.com', token({ exp: undefined })],
        ['another algorithm', 'admin.example.com', token({}, { alg: 'none' })],
        ['an unknown key', 'admin.example.com', token({}, { kid: 'k2' })],
        ['garbage', 'admin.example.com', 'a.b.c'],
    ]) assert.equal(await site.status(path, host, jwt), 404, `${path}: ${why}`);
}
site.close();

// requests arriving together share one certificate fetch, and a failed fetch is logged and lets nobody in
let fetches = 0;
const slow = createAccess({ ...config, fetchCerts: async () => { fetches++; await new Promise(done => setTimeout(done, 50)); return config.fetchCerts(); } });
const asked = () => ({ headers: { host: 'admin.example.com', 'cf-access-jwt-assertion': token() }, socket: { remoteAddress: '127.0.0.1' } });
assert.deepEqual(await Promise.all([slow.allows(asked()), slow.allows(asked()), slow.allows(asked())]), [true, true, true]);
assert.equal(fetches, 1);
console.error = () => {};
assert.equal(await createAccess({ ...config, fetchCerts: async () => { throw new Error('down'); } }).allows(asked()), false);

const off = await serve(createAccess({ ...config, aud: '' }));
assert.equal(await off.status('/admin', 'admin.example.com', token()), 404, 'a missing setting closes this way in');
off.close();
console.log('the owner hostname is guarded');
process.exit(0);
