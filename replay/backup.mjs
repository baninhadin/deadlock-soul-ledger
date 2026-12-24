// Daily backup of everything that cannot be rebuilt: the database and the read matches (Valve deletes replays after ~30 days).
// Goes to BACKUP_DIR, or the 'backupMirror' setting's sibling 'backupDir' (a plain folder on this PC), or out\backups as a last resort.
// If a 'backupMirror' folder is set (Google Drive), everything new is copied there too, so the sync client uploads it.
// The database is copied with VACUUM INTO, which is safe while the site is running. Match files never change once written,
// so only new or replaced ones are copied. The newest 14 database snapshots are kept.
import { copyFileSync, existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync } from 'node:fs';
import { copyFile } from 'node:fs/promises';
import { join } from 'node:path';
import { MATCHES, OUT, RICH, db, getMeta, setMeta } from './store.mjs';

const KEEP = 14;
const BACKUP_VERSION = 2;               // 2: the full extracts are backed up too (a backup made by version 1 is run again once)
const EVERY_MS = 23 * 3600e3;          // checked hourly, so a PC that was off at 04:00 still backs up when it wakes

// an empty 'backupDir' setting means no file backup at all (the Pi: its own nightly job snapshots the database, and the big folders are mirrored from outside)
export const backupDir = () => { const set = process.env.BACKUP_DIR ?? getMeta('backupDir', null); return set === null || set === undefined ? join(OUT, 'backups') : String(set); };
const mirrorDir = () => process.env.BACKUP_MIRROR || getMeta('backupMirror') || '';

/** Copies whatever is new or different in size from `from` into `to`, one file at a time (a half-copied file never has its final name). */
async function mirrorTree(from, to) {
    let copied = 0;
    mkdirSync(to, { recursive: true });
    for (const entry of readdirSync(from, { withFileTypes: true })) {
        const source = join(from, entry.name), target = join(to, entry.name);
        if (entry.isDirectory()) { copied += await mirrorTree(source, target); continue; }
        if (existsSync(target) && statSync(target).size === statSync(source).size) continue;
        await copyFile(source, `${target}.part`);
        renameSync(`${target}.part`, target);
        copied++;
    }
    return copied;
}

export function runBackup() {
    const dir = backupDir();
    mkdirSync(join(dir, 'matches'), { recursive: true });
    const day = new Date().toLocaleDateString('sv-SE');
    const snapshot = join(dir, `ledger-${day}.db`);
    // one snapshot a day: a sync client (OneDrive) may be holding today's file, and it would not change anyway
    if (!existsSync(snapshot)) db.exec(`VACUUM INTO '${snapshot.replace(/'/g, "''")}'`);
    let copied = 0, total = 0;
    for (const name of readdirSync(MATCHES).filter(n => n.endsWith('.v3.json.br'))) {
        total++;
        const from = join(MATCHES, name), to = join(dir, 'matches', name);
        if (!existsSync(to) || statSync(to).size !== statSync(from).size || statSync(to).mtimeMs < statSync(from).mtimeMs) { copyFileSync(from, to); copied++; }
    }
    const old = readdirSync(dir).filter(n => /^ledger-\d{4}-\d{2}-\d{2}\.db$/.test(n)).sort().slice(0, -KEEP);
    for (const name of old) rmSync(join(dir, name), { force: true });
    const result = { ok: true, at: Date.now(), dir, snapshot: `ledger-${day}.db`, matches: total, copied, pruned: old.length };
    setMeta('lastBackup', result);
    return result;
}

/** The full extracts (several MB each, a few GB in all), copied one at a time so the site keeps answering. The small slices are rebuilt from them, so they are not copied. */
export async function backupRich(dir = backupDir()) {
    mkdirSync(join(dir, 'rich'), { recursive: true });
    let copied = 0, total = 0;
    for (const name of readdirSync(RICH).filter(n => n.endsWith('.v4.json.br'))) {
        total++;
        const from = join(RICH, name), to = join(dir, 'rich', name);
        if (existsSync(to) && statSync(to).size === statSync(from).size) continue;
        await copyFile(from, `${to}.part`);
        await copyFile(`${to}.part`, to);                              // a half-copied file is never mistaken for a finished one
        rmSync(`${to}.part`, { force: true });
        copied++;
    }
    return { total, copied };
}

export function startBackups(log) {
    if (!backupDir()) { log('backup: switched off (backupDir is empty)'); return; }
    const attempt = async () => {
        if (!backupDir()) return;                            // switched off while running
        const last = getMeta('lastBackup');
        // a different folder than last time (settings changed, or a test) means this folder has not been backed up yet
        if (last?.ok && last.dir === backupDir() && last.v === BACKUP_VERSION && Date.now() - last.at < EVERY_MS) return;
        try {
            const r = runBackup();
            const rich = await backupRich(r.dir);
            if (mirrorDir()) {
                // the old daily snapshots are pruned here, so prune them there too
                for (const name of existsSync(mirrorDir()) ? readdirSync(mirrorDir()).filter(n => /^ledger-\d{4}-\d{2}-\d{2}\.db$/.test(n)).sort().slice(0, -KEEP) : []) rmSync(join(mirrorDir(), name), { force: true });
                r.mirrored = await mirrorTree(r.dir, mirrorDir());
            }
            setMeta('lastBackup', { ...r, v: BACKUP_VERSION, rich: rich.total, richCopied: rich.copied });
            log(`backup ok${r.mirrored === undefined ? '' : ` (${r.mirrored} files mirrored to ${mirrorDir()})`}: ${r.matches} matches (${r.copied} new), ${rich.total} full extracts (${rich.copied} new) and ${r.snapshot} -> ${r.dir}`);
        } catch (error) {
            setMeta('lastBackup', { ok: false, at: Date.now(), dir: backupDir(), error: String(error.message).slice(0, 200) });
            log(`backup FAILED: ${error.message}`);
        }
    };
    setTimeout(attempt, 2 * 60e3).unref();
    setInterval(attempt, 3600e3).unref();
}
