// Offline checks for the Discord message. Uses a scratch output folder, never the real database, and sends nothing.
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
process.env.LEDGER_OUT = mkdtempSync(join(tmpdir(), 'ledger-'));
const { isWebhook, matchMessage } = await import('./discord.mjs');
assert.ok(isWebhook('https://discord.com/api/webhooks/123456/aB-c_9'));
for (const bad of ['', 'http://discord.com/api/webhooks/1/a', 'https://evil.example/api/webhooks/1/a', 'https://discord.com.evil.example/api/webhooks/1/a', 'https://discord.com/api/webhooks/1/a?x=1', 'http://127.0.0.1/api/webhooks/1/a']) assert.ok(!isWebhook(bad), bad);
const d = { id: 7, duration: 1830, winner: 'team_1', accounts: { Abrams: 1, Bebop: 2 }, teams: { Abrams: 'team_2', Bebop: 'team_1' }, summary: { Abrams: { kills: 2, deaths: 7, assists: 10 }, Bebop: { kills: 9, deaths: 1, assists: 3 } } };
const text = matchMessage(d, [{ account_id: 1, name: 'Ann' }], 'https://x.test');
assert.equal(text, '**Match 7 is in the ledger** (31 min)\nAnn: Abrams, lost, 2/7/10\nhttps://x.test/?match=7');
assert.equal(matchMessage(d, [{ account_id: 9, name: 'Zed' }]), null, 'no friend in it, nothing to say');
console.log('discord message: all checks passed');
process.exit(0);
