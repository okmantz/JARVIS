// Connectors added later: ntfy, Finnhub, Home Assistant, Trello, Linear.
import { state, save, getSecret } from './store.js';

async function json(url, opts = {}, name = 'the service') {
  let res;
  try { res = await fetch(url, { ...opts, signal: AbortSignal.timeout(12000) }); }
  catch { throw new Error(`I couldn't reach ${name}. Check the address and that it allows this site.`); }
  if (!res.ok) throw new Error(`${name} answered ${res.status}. Check your key.`);
  const text = await res.text();
  return text ? JSON.parse(text) : {};
}

/* Home Assistant */
const ha = () => ({ url: (state.settings.haUrl || '').replace(/\/+$/, ''), token: getSecret('homeassistant') });
export const haReady = () => !!(ha().url && ha().token);
const haCall = (path, body) => json(`${ha().url}/api/${path}`, { method: body ? 'POST' : 'GET', headers: { Authorization: `Bearer ${ha().token}`, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }, 'Home Assistant');
export const haTest = async () => (await haCall('states')).length;
export async function haSwitch(name, on) {
  const states = await haCall('states');
  const fold = s => String(s).toLowerCase().replace(/\b(?:the|my|lights?|lamp)\b/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
  const want = fold(name), allowed = /^(light|switch|fan|scene|script|input_boolean|media_player)\./;
  const hits = states.filter(s => allowed.test(s.entity_id) && (fold(s.attributes.friendly_name || s.entity_id).includes(want)));
  if (!hits.length) throw new Error(`Home Assistant has nothing called “${name}”.`);
  const lights = /\blights?\b/i.test(name) ? hits.filter(h => h.entity_id.startsWith('light.')) : [];
  const use = lights.length ? lights : hits.slice(0, 1);
  await haCall(`services/homeassistant/turn_${on ? 'on' : 'off'}`, { entity_id: use.map(h => h.entity_id) });
  return use.map(h => h.attributes.friendly_name || h.entity_id);
}

/* Trello */
const trelloAuth = () => `key=${encodeURIComponent(getSecret('trelloKey'))}&token=${encodeURIComponent(getSecret('trelloToken'))}`;
export const trelloReady = () => !!(getSecret('trelloKey') && getSecret('trelloToken'));
export async function trelloLists() {
  const boards = await json(`https://api.trello.com/1/members/me/boards?fields=name&lists=open&${trelloAuth()}`, {}, 'Trello');
  return boards.flatMap(b => (b.lists || []).map(l => ({ id: l.id, name: `${b.name} / ${l.name}` })));
}
export async function trelloAdd(title) {
  if (!state.settings.trelloList) { const [first] = await trelloLists(); if (!first) throw new Error('Make a list in Trello first.'); state.settings.trelloList = first.id; save(); }
  const card = await json(`https://api.trello.com/1/cards?idList=${encodeURIComponent(state.settings.trelloList)}&name=${encodeURIComponent(title)}&${trelloAuth()}`, { method: 'POST' }, 'Trello');
  return card.shortUrl;
}

/* Linear */
const gql = async (query, variables) => {
  const r = await json('https://api.linear.app/graphql', { method: 'POST', headers: { Authorization: getSecret('linear'), 'content-type': 'application/json' }, body: JSON.stringify({ query, variables }) }, 'Linear');
  if (r.errors) throw new Error(r.errors[0].message);
  return r.data;
};
export const linearTeams = async () => (await gql('{ teams { nodes { id name } } }')).teams.nodes;
export async function linearIssue(title) {
  const [team] = await linearTeams();
  if (!team) throw new Error('No Linear team found.');
  const d = await gql('mutation($input: IssueCreateInput!) { issueCreate(input: $input) { issue { url identifier } } }', { input: { teamId: team.id, title } });
  return d.issueCreate.issue;
}
