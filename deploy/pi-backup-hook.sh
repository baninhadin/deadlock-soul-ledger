#!/bin/sh
# Nightly snapshot of ledger.db for the Pi's backup job. The Pi gives us STAGE (where to put it) and DATE.
# VACUUM INTO makes a consistent copy while the app is running; it is made inside the container (the host has no Node or sqlite3) and then copied out.
# The snapshot holds the admin password hash and the Discord webhook, so it is as private as the database itself.
# rich/ and matches/ are NOT here: they are write-once folders on the hard disk and are mirrored to Google Drive by the PC job.
set -eu
DATE="${DATE:-$(date +%F)}"
mkdir -p "$STAGE/soul-ledger"
docker exec soul-ledger node --disable-warning=ExperimentalWarning -e "
const { DatabaseSync } = require('node:sqlite'), fs = require('node:fs');
fs.mkdirSync('/app/out/snapshots', { recursive: true });
const target = '/app/out/snapshots/ledger-$DATE.db';
fs.rmSync(target, { force: true });
const db = new DatabaseSync('/app/out/ledger.db');
db.exec(\"VACUUM INTO '\" + target + \"'\");
const check = new DatabaseSync(target, { readOnly: true });
if (check.prepare('PRAGMA integrity_check').get().integrity_check !== 'ok') { console.error('snapshot failed its integrity check'); process.exit(1); }
console.log('snapshot ok, ' + check.prepare('SELECT COUNT(*) n FROM matches').get().n + ' matches');
"
# docker cp and the delete both go through the container, so it does not matter which user this hook runs as
docker cp "soul-ledger:/app/out/snapshots/ledger-$DATE.db" "$STAGE/soul-ledger/ledger-$DATE.db"
docker exec soul-ledger rm -f "/app/out/snapshots/ledger-$DATE.db" || true
