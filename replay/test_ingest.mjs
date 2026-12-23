import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ingestKey, replayLink } from './ingest.mjs';

assert.equal(replayLink({ match_id: 159448669, cluster_id: 154, replay_salt: 10701001 }), 'http://replay154.valve.net/1422450/159448669_10701001.dem.bz2');
assert.equal(replayLink({ match_id: 1, cluster_id: 154, replay_salt: null }), '', 'a line with only the metadata salt gives no replay link');
const file = join(mkdtempSync(join(tmpdir(), 'ingest-')), 'fetched-salts.jsonl');
writeFileSync(file, [
    '{"match_id":22005369,"cluster_id":389,"metadata_salt":985539566,"replay_salt":null,"username":"x","source":"gc"}',
    '{"match_id":159448669,"cluster_id":154,"metadata_salt":null,"replay_salt":10701001,"username":"x","source":"memory"}',
    '{"match_id":159429729,"cluster_id":142,"metadata_salt":1550218798,"replay_salt":103650408,"username":"x","source":"memory"}',
    '{"match_id":159999999,"clu',
].join('\n'));
assert.equal(ingestKey(159448669, file), 'http://replay154.valve.net/1422450/159448669_10701001.dem.bz2');
assert.equal(ingestKey('159429729', file), 'http://replay142.valve.net/1422450/159429729_103650408.dem.bz2');
assert.equal(ingestKey(22005369, file), '', 'metadata only');
assert.equal(ingestKey(159999999, file), '', 'a half-written last line is ignored');
assert.equal(ingestKey(1, join(tmpdir(), 'no-such-file.jsonl')), '', 'no ingest tool, no key, no error');
console.log('ingest keys work');
