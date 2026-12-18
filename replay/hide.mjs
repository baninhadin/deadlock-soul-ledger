// Leave a player out of the public site: no search hit, their matches are not listed for them, and their name is masked inside matches.
//   node replay/hide.mjs <account id or steam profile link>          hide
//   node replay/hide.mjs <account id or steam profile link> --undo   show again
//   node replay/hide.mjs --list                                       how many are hidden
import { getMeta, setMeta } from './store.mjs';
import { accountIdFrom } from './search.mjs';

const args = process.argv.slice(2);
const hidden = new Set((getMeta('hiddenAccounts', []) || []).map(String));
if (args.includes('--list') || !args.length) {
    console.log(`${hidden.size} hidden: ${[...hidden].join(', ') || 'nobody'}`);
} else {
    const id = accountIdFrom(args.find(a => !a.startsWith('--')).trim());
    if (!id) { console.error('That is not an account id or a Steam profile link (steamcommunity.com/profiles/...).'); process.exit(1); }
    if (args.includes('--undo')) hidden.delete(id); else hidden.add(id);
    setMeta('hiddenAccounts', [...hidden]);
    console.log(`${args.includes('--undo') ? 'shown again' : 'hidden'}: ${id}. The site notices within about 15 seconds.`);
}
process.exit(0);
