// The owner's way into the control room and the Friends page when the site runs on a machine without a screen.
// A second hostname sits behind Cloudflare Access; a request on it counts as the owner's only if the token Access adds is genuine.
// Set ADMIN_HOST, ACCESS_TEAM and ACCESS_AUD to switch it on. With any of them missing, nothing is ever let in this way.
import { createPublicKey, verify } from 'node:crypto';

const SKEW_S = 60, REFETCH_MS = 60e3, RETRY_MS = 5e3, MAX_AGE_MS = 6 * 3600e3;
const hostName = value => String(value || '').toLowerCase().replace(/:\d+$/, '').replace(/\.$/, '');
const part = text => JSON.parse(Buffer.from(text, 'base64url').toString('utf8'));

export function createAccess({ host = process.env.ADMIN_HOST, team = process.env.ACCESS_TEAM, aud = process.env.ACCESS_AUD,
    fetchCerts = async url => (await fetch(url, { signal: AbortSignal.timeout(8000) })).json() } = {}) {
    if (!host || !team || !aud) return { host: '', allows: async () => false };
    const issuer = `https://${team}.cloudflareaccess.com`, wanted = hostName(host);
    let keys = new Map(), loaded = 0, next = 0, loading = null;

    // Access rotates its keys: an unknown key id fetches them again, at most once a minute
    // Keys also age out, so one that was withdrawn does not stay trusted. Requests arriving together share one fetch.
    const load = async () => {
        try {
            const set = await fetchCerts(`${issuer}/cdn-cgi/access/certs`);
            keys = new Map(set.keys.map(k => [k.kid, createPublicKey({ key: k, format: 'jwk' })]));
            loaded = Date.now();
            next = loaded + REFETCH_MS;
        } catch (error) {
            next = Date.now() + RETRY_MS;
            console.error(`access: could not fetch the certificates of team '${team}': ${error.message}`);
        } finally { loading = null; }
    };
    const keyFor = async kid => {
        const old = Date.now() - loaded >= MAX_AGE_MS;
        if (old || !keys.has(kid)) {
            if (!loading && Date.now() >= next) loading = load();
            await loading;
        }
        return Date.now() - loaded < MAX_AGE_MS ? keys.get(kid) : undefined;
    };

    return {
        host: wanted,
        async allows(request) {
            try {
                if (hostName(request.headers.host) !== wanted) return false;
                if (!['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(request.socket.remoteAddress)) return false;   // only through the tunnel on this machine
                const [head, body, signature, extra] = String(request.headers['cf-access-jwt-assertion'] || '').split('.');
                if (!signature || extra !== undefined) return false;
                const { alg, kid } = part(head);
                if (alg !== 'RS256') return false;
                const key = await keyFor(kid);
                if (!key || !verify('RSA-SHA256', Buffer.from(`${head}.${body}`), key, Buffer.from(signature, 'base64url'))) return false;
                const claims = part(body), now = Date.now() / 1000;
                return claims.iss === issuer && [claims.aud].flat().includes(aud) && now < claims.exp + SKEW_S && !(claims.nbf > now + SKEW_S);
            } catch { return false; }
        },
    };
}
