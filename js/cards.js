// Picture cards in the conversation: films, recipes, songs, businesses, emails, screenshots.
import { h, markdown, plain } from './util.js';
import { icon } from './icons.js';

const GLYPH = { media: 'film', recipe: 'meal', track: 'music', business: 'business', mail: 'mail' };

const safeImage = u => /^(https:\/\/|http:\/\/(localhost|127\.0\.0\.1)|data:image\/|blob:)/i.test(u || '') || (u && new URL(u, location.href).origin === location.origin);

const md = src => { const el = h('div', { class: 'md' }); el.innerHTML = markdown(src); return el; }; // markdown() escapes first

/** act: {command(text), rate(kind,id,up), track(id,q), open(view), app(cardData, action)} */
const scrub = v => typeof v === 'string' ? plain(v) : v;
export function cardEl(card, act) {
  const c = { ...card, title: scrub(card.title), sub: scrub(card.sub), text: scrub(card.text), facts: card.facts?.map(scrub), chips: card.chips?.map(scrub),
    sections: card.sections?.map(s => ({ ...s, h: scrub(s.h), text: scrub(s.text), items: s.items?.map(scrub) })) };
  const picture = h('div', { class: 'card-art' }, icon(GLYPH[c.type] || 'command'));
  if (safeImage(c.image)) {
    const img = h('img', { src: c.image, alt: '', loading: 'lazy', referrerpolicy: 'no-referrer' });
    img.addEventListener('error', () => img.remove());
    picture.append(img);
  }
  if (c.note) picture.title = c.note;
  const buttons = (c.actions || []).map(a => {
    if (a.url && /^(https?:|mailto:|tel:)/i.test(a.url)) return h('a', { class: 'btn small', href: a.url, target: '_blank', rel: 'noopener noreferrer' }, a.name);
    if (a.cmd) return h('button', { class: 'small', onclick: () => act.command(a.cmd) }, a.name);
    if (a.track) return h('button', { class: 'small primary', onclick: () => act.track(a.track, a.q) }, a.name);
    if (a.view) return h('button', { class: 'small primary', onclick: () => act.open(a.view) }, a.name);
    if (a.copy) return h('button', { class: 'small', onclick: () => navigator.clipboard.writeText(a.copy) }, a.name);
    return null;
  });
  if (c.rate) for (const [up, sign, label] of [[true, 'up', 'More like this'], [false, 'down', 'Not for me']]) {
    buttons.push(h('button', { class: 'small thumb-btn', title: label, 'aria-label': label, onclick: e => { act.rate(c.rate.kind, c.rate.id, up); e.currentTarget.parentElement.querySelectorAll('.thumb-btn').forEach(b => b.setAttribute('aria-pressed', String(b === e.currentTarget))); } }, icon(sign)));
  }
  const sections = (c.sections || []).map(s => h('div', { class: 'card-section' }, h('h5', {}, s.h),
    s.items ? h(s.ordered ? 'ol' : 'ul', {}, s.items.map(x => h('li', {}, x))) : s.md ? md(s.text) : h('p', {}, s.text)));
  return h('article', { class: `result ${c.type}` },
    picture,
    h('div', { class: 'card-body' },
      h('div', { class: 'card-head' }, h('h4', {}, c.title), c.badge && h('span', { class: 'badge' }, c.badge)),
      c.sub && h('div', { class: 'card-sub' }, c.sub),
      c.facts?.length ? h('div', { class: 'card-facts' }, c.facts.map(f => h('b', {}, f))) : null,
      c.text && h('p', { class: 'card-text' }, c.text),
      c.chips?.length ? h('div', { class: 'card-chips' }, c.chips.map(x => h('span', {}, x))) : null,
      sections.length ? h('details', { open: c.type === 'games' }, h('summary', {}, c.more || (c.type === 'recipe' ? 'Ingredients and steps' : 'All details')), sections) : null,
      h('div', { class: 'actions' }, buttons)));
}
