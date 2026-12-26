// Follows the game's console.log (the game writes it when started with -condebug) and reports when a match starts and ends.
// The game prints one line per lobby event, for example:
//   12/09 23:59:32 Lobby 174260005359675265 for Match 151398445 created
//   12/09 23:59:35 Lobby 174260005359675265 for Match 151398445 destroyed
// A new game session starts a fresh file, so a file that gets shorter means "start again from the top".
import { closeSync, existsSync, openSync, readSync, statSync } from 'node:fs';

// GAME_LOG points elsewhere when the site runs on another machine than the game and a copy of the log is sent to it
export const GAME_LOG = process.env.GAME_LOG || 'C:\\Program Files (x86)\\Steam\\steamapps\\common\\Deadlock\\game\\citadel\\console.log';
const LINE = /^(\d{2})\/(\d{2}) (\d{2}):(\d{2}):(\d{2}) Lobby (\d+) for Match (\d+) (created|destroyed)\s*$/;

/** One log line to { at, lobby, matchId, kind } or null. The log has no year, so a date far in the future means last year. */
export function parseLobbyLine(line, now = new Date()) {
    const m = LINE.exec(line);
    if (!m) return null;
    let at = new Date(now.getFullYear(), Number(m[1]) - 1, Number(m[2]), Number(m[3]), Number(m[4]), Number(m[5]));
    if (at - now > 2 * 86400e3) at = new Date(at.getFullYear() - 1, at.getMonth(), at.getDate(), at.getHours(), at.getMinutes(), at.getSeconds());
    return { at, lobby: m[6], matchId: Number(m[7]), kind: m[8] };
}

/**
 * Turns the stream of created/destroyed events into matches:
 *   started(match)  when a lobby appears for a match
 *   ended(match)    when it disappears; `real` is false for the 2-second blip the game makes at launch when it
 *                   reconnects to the lobby of your previous match (that match is finished, its end time unknown)
 */
export function matchTracker({ started, ended }) {
    const open = new Map();
    return ({ at, matchId, kind }) => {
        if (kind === 'created') {
            open.set(matchId, at);
            started({ matchId, startedAt: at });
            return;
        }
        const begun = open.get(matchId);
        open.delete(matchId);
        const minutes = begun ? (at - begun) / 60000 : 0;
        // a real match lasts a quarter of an hour at least; anything very short is the launch blip or a bot match that was left at once
        ended({ matchId, startedAt: begun || at, endedAt: at, real: minutes >= 8, minutes });
    };
}

/** Polls the log file and calls onLine for every new line. Returns { stop }. */
export function followFile(path, onLine, { pollMs = 5000 } = {}) {
    let position = 0, rest = '';
    const read = () => {
        if (!existsSync(path)) return;
        const size = statSync(path).size;
        if (size < position) { position = 0; rest = ''; }
        if (size === position) return;
        const fd = openSync(path, 'r');
        try {
            const buffer = Buffer.alloc(size - position);
            readSync(fd, buffer, 0, buffer.length, position);
            position = size;
            const lines = (rest + buffer.toString('utf8')).split(/\r?\n/);
            rest = lines.pop();                       // the last piece may be half a line
            for (const line of lines) onLine(line);
        } finally { closeSync(fd); }
    };
    read();
    const timer = setInterval(() => { try { read(); } catch { /* the game may hold the file for a moment: try again next time */ } }, pollMs);
    timer.unref?.();
    return { stop: () => clearInterval(timer) };
}
