// Autopilot: commands that run on a schedule while Jarvis is open. A missed run happens at next open.
import { state, save, uid } from './store.js';
import { dayKey } from './core.js';

export const DAYS = { day: [0, 1, 2, 3, 4, 5, 6], weekday: [1, 2, 3, 4, 5], weekend: [0, 6] };
const NAMES = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
export function parseJob(text) {
  const m = String(text).match(/^(?:every|each)\s+(day|morning|evening|night|weekday|weekend|sunday|monday|tuesday|wednesday|thursday|friday|saturday)\s+(?:at\s+)?(\d{1,2})(?::(\d{2}))?\s*(a\.?m\.?|p\.?m\.?)?\s*,?\s+(?:run|do)\s+(.+)$/i);
  if (!m) return null;
  let h = +m[2]; const ap = (m[4] || '')[0]?.toLowerCase(), word = m[1].toLowerCase();
  if (ap === 'p' && h < 12) h += 12; if (ap === 'a' && h === 12) h = 0;
  if (!ap && h < 12 && /evening|night/.test(word)) h += 12;
  if (h > 23 || +(m[3] || 0) > 59) return null;
  const days = DAYS[word] || (NAMES.includes(word) ? [NAMES.indexOf(word)] : DAYS.day);
  return { command: m[5].trim(), hour: h, min: +(m[3] || 0), days };
}
export const describe = j => `${String(j.hour % 12 || 12)}:${String(j.min).padStart(2, '0')} ${j.hour < 12 ? 'am' : 'pm'}, ${j.days.length === 7 ? 'daily' : j.days.map(d => NAMES[d].slice(0, 3)).join(' ')} — ${j.command}`;
export function due(job, now = new Date()) {
  if (!job.on || !job.days.includes(now.getDay()) || job.last === dayKey(now.getTime())) return false;
  return now.getHours() * 60 + now.getMinutes() >= job.hour * 60 + job.min;
}
export function add(job) {
  const j = { id: uid(), on: true, ...job };
  if (due(j)) j.last = dayKey(Date.now()); // don't fire the moment it is created
  state.jobs.push(j); save(); return j;
}
let running = false;
/** run(command) must not show dialogs; anything that needs a yes goes to approvals instead. */
export async function tick(run) {
  if (running) return;
  running = true;
  try {
    for (const j of state.jobs.filter(j => due(j))) { j.last = dayKey(Date.now()); save(true); await run(j.command, j); }
  } finally { running = false; }
}
