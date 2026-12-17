// Fills in everything that can be worked out without asking, so there is as little to set up as possible.
import { state, save, getSecret } from './store.js';
import * as google from './google.js';

/** “America/Chicago” is a good first guess at a city. It can be changed any time. */
export function cityFromZone(zone) {
  const [region, ...rest] = String(zone || '').split('/');
  if (!['America', 'Europe', 'Asia', 'Africa', 'Australia', 'Pacific'].includes(region) || !rest.length) return '';
  const city = rest.at(-1).replace(/_/g, ' ');
  return ({ 'Indiana': 'Indianapolis', 'Knox': '', 'Center': '', 'Beulah': '', 'New Salem': '' })[city] ?? city;
}
const US_ZONES = /^(?:America\/(?:New_York|Chicago|Denver|Phoenix|Los_Angeles|Anchorage|Detroit|Boise|Indiana\/|Kentucky\/|North_Dakota\/|Juneau|Sitka|Nome)|Pacific\/Honolulu)/;

export function guessDefaults(s = state.settings, zone = Intl.DateTimeFormat().resolvedOptions().timeZone) {
  if (s.guessed) return false;
  s.guessed = true;
  if (!s.city) s.city = cityFromZone(zone);
  if (!US_ZONES.test(zone || '') && s.units === 'f' && zone) s.units = 'c';
  return true;
}

/** config.json in the repo can hold the public settings once, so no device has to type them in. */
const PUBLIC = ['googleClientId', 'bridgeUrl', 'relayUrl', 'liveRepo', 'sovereignUrl', 'appsBase', 'ntfyServer'];
export function applyConfig(config, s = state.settings) {
  let changed = false;
  for (const k of PUBLIC) if (typeof config?.[k] === 'string' && /^(?:https:\/\/|[\w.-]+(?:\/[\w.-]+)?$)/.test(config[k]) && !s[k]) { s[k] = config[k]; changed = true; }
  return changed;
}

export async function autoSetup() {
  let changed = guessDefaults();
  try { changed = applyConfig(await (await fetch('config.json', { cache: 'no-cache' })).json()) || changed; } catch { /* optional file */ }
  if (changed) save(true);
}

/**
 * Google sign-ins from a browser app last an hour. If you have connected before, ask Google once per visit
 * to renew without showing anything. If it needs you, it comes straight back and we leave it alone.
 */
export function renewGoogle() {
  const s = state.settings;
  if (!s.googleLinked || !s.googleClientId || google.connected() || getSecret('bridge') || !navigator.onLine) return false;
  try {
    if (sessionStorage.getItem('jarvis.renew')) return false;
    sessionStorage.setItem('jarvis.renew', '1');
    google.connect({ quiet: true, back: location.hash });
    return true;
  } catch { return false; }
}
