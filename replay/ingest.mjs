// The deadlock-api-ingest tool on this PC reads each match's replay key out of the running game within a couple of minutes of its end and writes it to a file
// next to the upload it sends to deadlock-api. Reading that file gives the key at once, instead of waiting for deadlock-api to hand it back (which can take
// minutes to hours, and sometimes returns only the metadata key). The key is a plain Valve link built from the cluster, the match and the replay salt.
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

export const SALT_FILE = process.env.INGEST_SALTS || (process.env.APPDATA ? join(process.env.APPDATA, 'deadlock-api-ingest', 'fetched-salts.jsonl') : '');
const DEADLOCK_APP = 1422450;

/** the replay link for one line of the file, or '' if the line carries no replay salt */
export const replayLink = entry => entry?.replay_salt && entry.cluster_id && entry.match_id
    ? `http://replay${entry.cluster_id}.valve.net/${DEADLOCK_APP}/${entry.match_id}_${entry.replay_salt}.dem.bz2` : '';

let cache = { stamp: '', links: new Map() };

/** the replay link the ingest tool saved for this match, or '' */
export function ingestKey(id, file = SALT_FILE) {
    try {
        if (!file || !existsSync(file)) return '';
        const stat = statSync(file), stamp = `${file}:${stat.size}:${stat.mtimeMs}`;
        if (cache.stamp !== stamp) {
            const links = new Map();
            for (const line of readFileSync(file, 'utf8').split('\n')) {
                if (!line.includes('"replay_salt":') || line.includes('"replay_salt":null')) continue;
                try { const entry = JSON.parse(line), link = replayLink(entry); if (link) links.set(String(entry.match_id), link); } catch { /* a half-written last line */ }
            }
            cache = { stamp, links };
        }
        return cache.links.get(String(id)) || '';
    } catch { return ''; }
}
