// The 50 states and DC, plus the ways people actually say them. Pure data, no browser APIs.
export const STATES = {
  AL: 'alabama', AK: 'alaska', AZ: 'arizona', AR: 'arkansas', CA: 'california', CO: 'colorado', CT: 'connecticut', DE: 'delaware', DC: 'district of columbia',
  FL: 'florida', GA: 'georgia', HI: 'hawaii', ID: 'idaho', IL: 'illinois', IN: 'indiana', IA: 'iowa', KS: 'kansas', KY: 'kentucky', LA: 'louisiana', ME: 'maine',
  MD: 'maryland', MA: 'massachusetts', MI: 'michigan', MN: 'minnesota', MS: 'mississippi', MO: 'missouri', MT: 'montana', NE: 'nebraska', NV: 'nevada',
  NH: 'new hampshire', NJ: 'new jersey', NM: 'new mexico', NY: 'new york', NC: 'north carolina', ND: 'north dakota', OH: 'ohio', OK: 'oklahoma', OR: 'oregon',
  PA: 'pennsylvania', RI: 'rhode island', SC: 'south carolina', SD: 'south dakota', TN: 'tennessee', TX: 'texas', UT: 'utah', VT: 'vermont', VA: 'virginia',
  WA: 'washington', WV: 'west virginia', WI: 'wisconsin', WY: 'wyoming',
};
/** Longest names first, so "west virginia" is not read as "virginia". */
export const STATE_LIST = Object.entries(STATES).sort((a, b) => b[1].length - a[1].length);
export const stateName = code => STATES[String(code || '').toUpperCase()] || '';
export const titleCase = s => String(s).replace(/\b[a-z]/g, c => c.toUpperCase());

// How speech recognition writes a state when it isn't sure. Only trusted next to another place (see freightcmd's fuzzy matching).
export const STATE_NICKNAMES = {
  cali: 'CA', calli: 'CA', kali: 'CA', callie: 'CA', calif: 'CA', califor: 'CA', kelly: 'CA', county: 'CA', colly: 'CA', cally: 'CA', calipher: 'CA', 'california\'s': 'CA', californian: 'CA',
  'cal': 'CA', penn: 'PA', 'penn sylvania': 'PA', jersey: 'NJ', 'new jersy': 'NJ', 'nevadah': 'NV', 'neva da': 'NV', 'tex': 'TX', 'texes': 'TX', 'tennesse': 'TN', 'tenn': 'TN', 'kentuckey': 'KY', 'illinoy': 'IL',
  'ariz': 'AZ', 'mass': 'MA', 'conn': 'CT', 'wash': 'WA', 'okla': 'OK', 'oke': 'OK', 'wisc': 'WI', 'minn': 'MN', 'mich': 'MI', 'ark': 'AR', 'ore': 'OR', 'colo': 'CO', 'fla': 'FL', 'ala': 'AL', 'miss': 'MS',
  'carolina': '', // ambiguous: needs north or south
};
/** Letters said one by one ("s c", "o k", "see a") and the letter names speech recognition writes instead. */
export const LETTER_WORDS = { a: 'a', ay: 'a', eh: 'a', b: 'b', bee: 'b', be: 'b', c: 'c', see: 'c', sea: 'c', si: 'c', d: 'd', dee: 'd', e: 'e', f: 'f', ef: 'f', g: 'g', gee: 'g', h: 'h', aitch: 'h', i: 'i', eye: 'i', j: 'j', jay: 'j',
  k: 'k', kay: 'k', okay: 'k', l: 'l', el: 'l', m: 'm', em: 'm', n: 'n', en: 'n', o: 'o', oh: 'o', p: 'p', pee: 'p', q: 'q', queue: 'q', r: 'r', are: 'r', s: 's', ess: 's', t: 't', tee: 't', tea: 't', u: 'u', you: 'u',
  v: 'v', vee: 'v', w: 'w', x: 'x', y: 'y', why: 'y', z: 'z', zee: 'z', zed: 'z' };
