// JARVIS page agent. One self-contained script that lets JARVIS see and use ANY web page the way a person does:
// it names every control from its label, tells repeated buttons apart by the row they sit in, sees through
// shadow DOM, respects pop-ups, and works custom drop-downs, checkboxes and rich text boxes.
//
// It is loaded in three places and is the same file in each: the extension (in every tab and frame), the
// desktop companion's browser (injected into each page), and the tests. It never reads password or card boxes.
// Everything goes through globalThis.__jv.run(op, args), which resolves to plain data (never DOM nodes).
(() => {
  const VERSION = 1;
  const G = globalThis;
  if (G.__jv && G.__jv.version >= VERSION) return;

  /* ---------- small helpers ---------- */
  const sp = s => String(s ?? '').replace(/\s+/g, ' ').trim();
  const cut = (s, n) => { s = sp(s); return s.length > n ? `${s.slice(0, n - 1)}…` : s; };
  const norm = s => sp(s).toLowerCase();
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const fail = message => { throw new Error(message); };

  // Boxes this script will never read or type into.
  const SECRET = /(^|[^a-z])(password|passwd|passcode|passphrase|cvv|cvc|ssn|otp|pin)([^a-z]|$)|card.?(number|num|no)([^a-z]|$)|cc-(number|csc|exp)|one-time-code|social.?security|routing.?number|account.?number|(^|[^a-z])iban([^a-z]|$)/i;
  const isSecret = el => {
    if (!el || el.nodeType !== 1) return false;
    if (el.tagName === 'INPUT' && (el.type || '').toLowerCase() === 'password') return true;
    if (!/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) && !el.isContentEditable) return false;
    const bits = [el.getAttribute('autocomplete'), el.name, el.id, el.getAttribute('aria-label'), el.placeholder, el.getAttribute('data-testid')].join(' ').replace(/([a-z])([A-Z])/g, '$1 $2');
    return SECRET.test(bits);
  };

  /* ---------- seeing the page ---------- */
  const everything = () => {
    const out = [];
    const visit = node => {
      for (const el of node.querySelectorAll('*')) { out.push(el); if (el.shadowRoot) visit(el.shadowRoot); if (out.length > 40000) return; }
    };
    visit(document);
    return out;
  };
  const visible = el => {
    if (!el.isConnected) return false;
    if (el.checkVisibility && !el.checkVisibility({ visibilityProperty: true })) return false;
    const r = el.getBoundingClientRect();
    return r.width >= 1 && r.height >= 1;
  };
  const inView = el => { const r = el.getBoundingClientRect(); return r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth; };

  const INTERACTIVE = 'a[href],button,input:not([type=hidden]),select,textarea,summary,[contenteditable=""],[contenteditable=true],[onclick],[tabindex]:not([tabindex^="-"]),'
    + '[role=button],[role=link],[role=tab],[role=menuitem],[role=menuitemcheckbox],[role=menuitemradio],[role=checkbox],[role=radio],[role=switch],[role=option],'
    + '[role=combobox],[role=textbox],[role=searchbox],[role=slider],[role=spinbutton],[role=treeitem],[role=gridcell][tabindex]';

  const labelText = (label, control) => {
    const c = label.cloneNode(true);
    c.querySelectorAll('input,select,textarea,button,option').forEach(n => n.remove());
    return sp(c.textContent);
  };
  const near = el => {
    const a = el.previousElementSibling, b = el.parentElement?.previousElementSibling;
    for (const n of [a, b]) { const t = n && !n.matches?.('input,select,textarea') ? sp(n.innerText) : ''; if (t && t.length <= 40) return t; }
    return '';
  };
  function nameOf(el) {
    const lb = el.getAttribute('aria-labelledby');
    if (lb) {
      const root = el.getRootNode();
      const t = lb.split(/\s+/).map(id => root.getElementById?.(id) || document.getElementById(id)).filter(Boolean).map(n => sp(n.innerText || n.textContent)).join(' ');
      if (t) return cut(t, 80);
    }
    const al = el.getAttribute('aria-label');
    if (al && sp(al)) return cut(al, 80);
    const tag = el.tagName;
    if (/^(INPUT|SELECT|TEXTAREA)$/.test(tag)) {
      const labs = el.labels ? [...el.labels].map(l => labelText(l, el)).filter(Boolean) : [];
      if (labs.length) return cut(labs.join(' '), 80);
      const type = (el.type || '').toLowerCase();
      if (/^(submit|button|reset)$/.test(type) && el.value) return cut(el.value, 80);
      if (type === 'image') return cut(el.alt || el.title || 'image button', 80);
      return cut(el.placeholder || el.title || near(el) || el.name || el.id || '', 80);
    }
    if (tag === 'IMG') return cut(el.alt || el.title || '', 80);
    const t = sp(el.innerText || el.textContent);
    if (t) return cut(t, 80);
    const inner = el.querySelector?.('img[alt],svg title,[aria-label]');
    if (inner) { const v = inner.alt || inner.getAttribute?.('aria-label') || inner.textContent; if (sp(v)) return cut(v, 80); }
    if (tag === 'A' && el.getAttribute('href')) { const last = el.getAttribute('href').split(/[?#]/)[0].split('/').filter(Boolean).pop(); if (last) return cut(decodeURIComponent(last).replace(/[-_]/g, ' '), 60); }
    return cut(el.title || el.getAttribute('data-testid') || el.getAttribute('name') || '', 80);
  }
  function roleOf(el) {
    const r = (el.getAttribute('role') || '').split(' ')[0];
    if (r) return r;
    const t = el.tagName;
    if (t === 'INPUT') {
      const ty = (el.type || 'text').toLowerCase();
      return ({ checkbox: 'checkbox', radio: 'radio', submit: 'button', button: 'button', reset: 'button', image: 'button', range: 'slider', number: 'spinbutton', search: 'searchbox', file: 'file' })[ty] || 'textbox';
    }
    if (t === 'A') return el.hasAttribute('href') ? 'link' : 'clickable';
    if (t === 'BUTTON' || t === 'SUMMARY') return 'button';
    if (t === 'SELECT') return 'combobox';
    if (t === 'TEXTAREA' || el.isContentEditable) return 'textbox';
    if (t === 'OPTION') return 'option';
    return 'clickable';
  }
  function stateOf(el, role) {
    const s = {};
    if (el.disabled || el.getAttribute('aria-disabled') === 'true') s.disabled = true;
    if (/^(checkbox|radio|switch|menuitemcheckbox|menuitemradio)$/.test(role)) s.checked = typeof el.checked === 'boolean' ? el.checked : el.getAttribute('aria-checked') === 'true';
    if (el.hasAttribute('aria-expanded')) s.expanded = el.getAttribute('aria-expanded') === 'true';
    if (el.getAttribute('aria-selected') === 'true' || el.getAttribute('aria-current') === 'page' || el.getAttribute('aria-current') === 'true') s.selected = true;
    if (el.required || el.getAttribute('aria-required') === 'true') s.required = true;
    if (el.getAttribute('aria-invalid') === 'true' || (el.matches?.(':user-invalid'))) s.invalid = true;
    return s;
  }
  function valueOf(el) {
    if (isSecret(el)) return el.value || el.textContent ? '•••' : '';
    if (el.tagName === 'SELECT') return cut([...el.selectedOptions].map(o => o.label || o.text).join(', '), 60);
    if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') return /^(checkbox|radio|button|submit|reset|image|file)$/.test((el.type || '').toLowerCase()) ? '' : cut(el.value, 60);
    if (el.isContentEditable) return cut(el.textContent, 60);
    return '';
  }

  // The row or card a control sits in, so five "Edit" buttons can be told apart.
  const ROW = 'tr,[role=row],li,[role=listitem],article,[class*=card i],[class*=row i],[class*=item i],[class*=posting i],[class*=load i]';
  function ctxOf(el, max = 90) {
    let best = '', n = el.parentElement, up = 0;
    while (n && n !== document.body && n !== document.documentElement && up++ < 7) {
      if (n.matches(ROW)) {
        const t = sp(n.innerText);
        if (t.length > 400) break;
        if (t.length >= 6) best = t;
      }
      n = n.parentElement || (n.getRootNode() instanceof ShadowRoot ? n.getRootNode().host : null);
    }
    return best ? cut(best, max) : '';
  }

  let REFS = new Map(), LAST = null;
  const toplevelModal = () => {
    const found = everything().filter(e => e.matches('dialog[open],[role=dialog],[role=alertdialog],[aria-modal=true]') && visible(e));
    return found.sort((a, b) => (parseInt(getComputedStyle(a).zIndex, 10) || 0) - (parseInt(getComputedStyle(b).zIndex, 10) || 0)).at(-1) || null;
  };

  /** Every control on the page, numbered. `limit` only affects how many `look` prints; any number it printed works. */
  function scan() {
    const all = everything();
    document.querySelectorAll('[data-jv]').forEach(e => e.removeAttribute('data-jv'));
    for (const e of all) if (e.hasAttribute?.('data-jv')) e.removeAttribute('data-jv');
    const seen = new Set(), picks = [];
    const add = (el, target = el, control = el) => { if (!seen.has(target)) { seen.add(target); picks.push({ el: target, control }); } };
    for (const el of all) {
      if (!el.matches(INTERACTIVE)) continue;
      if (el.tagName === 'INPUT' && /^(checkbox|radio)$/.test(el.type) && !visible(el)) {
        const lab = el.labels?.[0] || el.closest('label');
        if (lab && visible(lab)) add(el, lab, el);
        continue;
      }
      if (!visible(el)) continue;
      add(el);
    }
    // Plain elements that only act clickable: the outermost one with a pointer cursor.
    let budget = 2500;
    for (const el of all) {
      if (budget <= 0) break;
      if (seen.has(el) || !/^(DIV|SPAN|LI|TD|IMG|SVG|P|H[1-6]|SECTION|ARTICLE|I|FIGURE)$/i.test(el.tagName)) continue;
      budget--;
      if (!visible(el) || getComputedStyle(el).cursor !== 'pointer') continue;
      const parent = el.parentElement;
      if (parent && getComputedStyle(parent).cursor === 'pointer') continue;
      if (el.closest('a[href],button,[role=button],[role=link]')) continue;
      if ([...seen].some(s => el.contains(s) && s !== el)) continue; // wraps something already listed
      if (!sp(el.innerText || el.getAttribute('aria-label') || el.getAttribute('title') || '')) continue;
      add(el);
    }
    const modal = toplevelModal();
    let list = picks.map(({ el, control }) => {
      const role = roleOf(control === el ? el : control);
      const entry = { el, control, role, name: nameOf(control === el ? el : control) || nameOf(el), state: stateOf(control, role), inView: inView(el) };
      const value = valueOf(control); if (value) entry.value = value;
      if (el.tagName === 'A' && el.href) entry.href = el.href;
      if (control.tagName === 'SELECT') entry.options = [...control.options].slice(0, 14).map(o => cut(o.label || o.text, 40));
      if (el.tagName === 'TR' || control.type === 'file') entry.kind = control.type;
      return entry;
    });
    if (modal) list = list.filter(e => modal.contains(e.el) || (e.el.getRootNode() instanceof ShadowRoot && modal.contains(e.el.getRootNode().host)));
    // Repeated names need the row they sit in to be told apart.
    const counts = new Map();
    for (const e of list) { const k = `${e.role}|${norm(e.name)}`; counts.set(k, (counts.get(k) || 0) + 1); }
    for (const e of list) if (counts.get(`${e.role}|${norm(e.name)}`) > 1 || e.el.closest('tr,[role=row]')) { const c = ctxOf(e.el); if (c && norm(c) !== norm(e.name)) e.ctx = c; }
    list.forEach((e, i) => { e.ref = i + 1; e.el.setAttribute('data-jv', String(e.ref)); });
    REFS = new Map(list.map(e => [e.ref, e]));
    LAST = { list, modal };
    return LAST;
  }

  const pub = e => {
    const o = { ref: e.ref, role: e.role, name: e.name };
    if (e.ctx) o.ctx = e.ctx;
    if (Object.keys(e.state).length) o.state = e.state;
    if (e.value !== undefined) o.value = e.value;
    if (e.href) o.href = e.href;
    if (isSecret(e.control)) o.secret = true;
    if (e.options) o.options = e.options;
    if (!e.inView) o.offscreen = true;
    return o;
  };

  const words = s => norm(s).replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter(Boolean);
  /** How well a control matches what a person asked for, 0 to 100. */
  function score(entry, text, role, within) {
    if (role && entry.role !== role && !(role === 'field' && /^(textbox|searchbox|combobox|spinbutton|checkbox|radio|switch|slider)$/.test(entry.role))) return 0;
    if (within) { const ctx = entry.ctx || ctxOf(entry.el, 400); if (!ctx || !words(within).every(w => norm(ctx).includes(w))) return 0; }
    if (!text) return 10;
    const want = norm(text), name = norm(entry.name), alt = norm(`${entry.name} ${entry.value || ''} ${entry.el.getAttribute?.('placeholder') || ''} ${entry.el.getAttribute?.('title') || ''}`);
    let s = 0;
    if (name === want) s = 100;
    else if (name.startsWith(want)) s = 82;
    else if (name.includes(want)) s = 64;
    else if (alt.includes(want)) s = 52;
    else { const w = words(text); if (w.length) { const hit = w.filter(x => alt.includes(x)).length; s = hit === w.length ? 46 : (hit / w.length) * 30; } }
    if (s && entry.inView) s += 2;
    if (s && entry.state.disabled) s -= 20;
    return s;
  }
  function textHits(text, limit) {
    // The words are on the page but not on a control: give back the nearest thing that can be clicked.
    const want = norm(text), out = [], walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    let n = 0;
    while (walker.nextNode() && n++ < 6000 && out.length < limit) {
      const node = walker.currentNode;
      if (!norm(node.nodeValue).includes(want)) continue;
      const el = node.parentElement;
      if (el && visible(el) && !/^(SCRIPT|STYLE|NOSCRIPT)$/.test(el.tagName)) out.push(el);
    }
    return out;
  }

  function find({ text = '', role = '', within = '', limit = 8 } = {}) {
    const { list } = scan();
    let ranked = list.map(e => ({ e, s: score(e, text, role, within) })).filter(x => x.s > 0).sort((a, b) => b.s - a.s).slice(0, limit);
    const notes = [];
    if (!ranked.length && text && !role && !within) {
      for (const el of textHits(text, 4)) {
        const control = el.closest(INTERACTIVE);
        const hit = control && list.find(x => x.el === control);
        if (hit) { ranked.push({ e: hit, s: 40 }); continue; }
        const ref = Math.max(0, ...REFS.keys()) + 1;
        const entry = { el, control: el, role: 'text', name: cut(el.innerText, 80), state: {}, inView: inView(el), ref };
        el.setAttribute('data-jv', String(ref)); REFS.set(ref, entry); ranked.push({ e: entry, s: 30 });
        notes.push('Found as plain text, not a control. Click it only if it is clickable.');
      }
    }
    return { matches: ranked.map(x => ({ ...pub(x.e), score: Math.round(x.s) })), ...(notes.length ? { note: notes[0] } : {}) };
  }

  function look({ query = '', offset = 0, limit = 120 } = {}) {
    const { list, modal } = scan();
    let shown = list;
    if (query) shown = list.map(e => ({ e, s: score(e, query, '', '') })).filter(x => x.s > 0).sort((a, b) => b.s - a.s).map(x => x.e);
    else if (list.length > limit) shown = [...list.filter(e => e.inView), ...list.filter(e => !e.inView)].slice(0, offset + limit).slice(offset);
    else shown = list.slice(offset, offset + limit);
    const base = modal || document.body;
    const text = cut(base.innerText || '', 3500);
    const heads = [...base.querySelectorAll('h1,h2,h3')].filter(visible).slice(0, 10).map(h => cut(h.innerText, 70));
    const alerts = everything().filter(e => e.matches('[role=alert],[role=status],[aria-live=assertive],[class*=error i],[class*=alert i],[class*=toast i],[class*=snack i]') && !e.matches('input,select,textarea,button,a,html,body') && visible(e) && sp(e.innerText).length > 2 && sp(e.innerText).length < 220).slice(0, 3).map(e => cut(e.innerText, 140));
    // Boxes the browser itself refused ("Please fill out this field"), which never appear in the page text.
    const refused = list.filter(e => e.control.validity && !e.control.validity.valid && (e.control === document.activeElement || e.control.matches?.(':user-invalid')))
      .slice(0, 3).map(e => `${e.name || e.role}: ${cut(e.control.validationMessage, 80)}`);
    alerts.unshift(...refused);
    const max = Math.max(0, document.documentElement.scrollHeight - innerHeight);
    const forms = document.forms.length, tables = document.querySelectorAll('table,[role=table],[role=grid]').length;
    const sig = hash(`${location.href}|${text}|${list.length}|${list.slice(0, 80).map(e => e.name).join('|')}`);
    return { url: location.href, title: document.title, text, headings: heads, ...(alerts.length ? { alerts: alerts.slice(0, 4) } : {}), ...(modal ? { modal: cut(nameOf(modal) || modal.innerText, 60) } : {}),
      elements: shown.map(pub), total: list.length, ...(list.length > offset + shown.length && !query ? { more: list.length - offset - shown.length } : {}),
      scroll: { y: Math.round(scrollY), max: Math.round(max), atEnd: scrollY >= max - 4 }, forms, tables, sig };
  }
  const hash = s => { let h = 5381; for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0; return (h >>> 0).toString(36); };

  /* ---------- finding what to act on ---------- */
  function byRef(ref) {
    if (typeof ref === 'object' && ref) return resolve(ref);
    const e = REFS.get(Number(ref));
    if (!e) fail('Pick an element number from the last look at the page.');
    if (!e.el.isConnected) {
      // The page re-drew itself. Look for the same control again by what it was.
      const again = find({ text: e.name, role: e.role === 'text' ? '' : e.role, within: e.ctx || '', limit: 1 }).matches[0];
      if (!again) fail('That element is gone. Look at the page again.');
      return REFS.get(again.ref);
    }
    return e;
  }
  /** A target described by what it is rather than a number: { role, name, within }. Used by saved recipes. */
  function resolve(t) {
    const m = find({ text: t.name || t.text || '', role: t.role || '', within: t.within || t.ctx || '', limit: 2 }).matches;
    if (!m.length) fail(`I can't see ${t.role || 'anything'} “${t.name || t.text || ''}” on this page.`);
    if (m.length > 1 && m[0].score === m[1].score && !t.first) fail(`More than one “${t.name}” matches. Say which row or section it is in.`);
    return REFS.get(m[0].ref);
  }

  /* ---------- acting like a person ---------- */
  const mouse = (el, type, extra = {}) => {
    const r = el.getBoundingClientRect();
    const init = { bubbles: true, cancelable: true, composed: true, view: G, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, button: 0, buttons: type.endsWith('down') ? 1 : 0, ...extra };
    el.dispatchEvent(type.startsWith('pointer') ? new PointerEvent(type, { ...init, pointerId: 1, pointerType: 'mouse', isPrimary: true }) : new MouseEvent(type, init));
  };
  function covered(el) {
    const r = el.getBoundingClientRect();
    const x = Math.min(innerWidth - 1, Math.max(0, r.left + r.width / 2)), y = Math.min(innerHeight - 1, Math.max(0, r.top + r.height / 2));
    let top = document.elementFromPoint(x, y);
    while (top?.shadowRoot) { const inner = top.shadowRoot.elementFromPoint(x, y); if (!inner || inner === top) break; top = inner; }
    if (!top || top === el || el.contains(top) || top.contains(el)) return null;
    if (el.getRootNode() instanceof ShadowRoot && el.getRootNode().host.contains(top)) return null;
    return top;
  }
  async function click({ ref, double = false, right = false } = {}) {
    const e = byRef(ref), el = e.el;
    if (e.state.disabled) fail(`“${e.name}” is disabled.`);
    el.scrollIntoView({ block: 'center', inline: 'center' });
    await sleep(60);
    const blocker = covered(el);
    if (blocker) fail(`Something is on top of “${e.name}”: ${cut(nameOf(blocker) || blocker.tagName.toLowerCase(), 50)}. Close or dismiss it first.`);
    for (const t of ['pointerover', 'mouseover', 'pointermove', 'mousemove', 'pointerdown', 'mousedown']) mouse(el, t, right ? { button: 2 } : {});
    el.focus?.({ preventScroll: true });
    for (const t of ['pointerup', 'mouseup']) mouse(el, t, right ? { button: 2 } : {});
    if (right) mouse(el, 'contextmenu', { button: 2 });
    else { el.click(); if (double) { el.click(); mouse(el, 'dblclick'); } }
    return { clicked: e.name || e.role };
  }
  const setNative = (el, v) => {
    const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : el.tagName === 'SELECT' ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, v);
  };
  const fire = (el, type, init = {}) => el.dispatchEvent(new (type === 'input' ? InputEvent : Event)(type, { bubbles: true, composed: true, ...init }));
  async function typeInto(el, text, { clear = true, slow = false } = {}) {
    if (isSecret(el)) fail('That is a password or card box. Use a saved login, or type it yourself.');
    el.focus?.({ preventScroll: true });
    if (el.isContentEditable) {
      if (clear) { const sel = getSelection(); const range = document.createRange(); range.selectNodeContents(el); sel.removeAllRanges(); sel.addRange(range); }
      if (!document.execCommand('insertText', false, text)) { el.textContent = clear ? text : el.textContent + text; fire(el, 'input', { inputType: 'insertText', data: text }); }
      return;
    }
    if (!/^(INPUT|TEXTAREA)$/.test(el.tagName)) fail('That is not a text box.');
    if (el.type === 'file') fail('That is a file picker. Ask the user to choose the file.');
    let value = clear ? '' : el.value;
    if (slow && text.length <= 60) {
      setNative(el, value);
      for (const ch of text) {
        el.dispatchEvent(new KeyboardEvent('keydown', { key: ch, bubbles: true, composed: true }));
        value += ch; setNative(el, value); fire(el, 'input', { inputType: 'insertText', data: ch });
        el.dispatchEvent(new KeyboardEvent('keyup', { key: ch, bubbles: true, composed: true }));
        await sleep(12);
      }
    } else { value += text; setNative(el, value); fire(el, 'input', { inputType: 'insertText', data: text }); }
    fire(el, 'change');
  }
  const tabbable = () => everything().filter(e => e.matches('a[href],button,input:not([type=hidden]),select,textarea,[tabindex]:not([tabindex^="-"])') && !e.disabled && visible(e));
  function pressKey(key, el) {
    const target = el || document.activeElement || document.body;
    const codes = { Enter: 13, Tab: 9, Escape: 27, ArrowDown: 40, ArrowUp: 38, ArrowLeft: 37, ArrowRight: 39, Backspace: 8, Delete: 46, Space: 32, PageDown: 34, PageUp: 33, Home: 36, End: 35 };
    if (!(key in codes)) fail(`I can't press “${key}”.`);
    if (/password/i.test(target.type || '') && key === 'Enter') fail('That is a password box. Press Enter yourself.');
    const make = type => new KeyboardEvent(type, { key: key === 'Space' ? ' ' : key, code: key === 'Space' ? 'Space' : key, keyCode: codes[key], which: codes[key], bubbles: true, cancelable: true, composed: true });
    const proceed = target.dispatchEvent(make('keydown'));
    if (key === 'Enter' || key === 'Space') target.dispatchEvent(make('keypress'));
    if (proceed) {
      if (key === 'Enter') {
        if (target.tagName === 'INPUT' && target.form) { try { target.form.requestSubmit(); } catch { target.form.submit?.(); } }
        else if (/^(BUTTON|A|SUMMARY)$/.test(target.tagName) || target.getAttribute?.('role') === 'button') target.click();
      } else if (key === 'Space' && (/^(BUTTON|SUMMARY)$/.test(target.tagName) || /^(checkbox|radio)$/.test(target.type))) target.click();
      else if (key === 'Tab') { const t = tabbable(), i = t.indexOf(target); t[(i + 1) % t.length]?.focus(); }
      else if (key === 'PageDown' || key === 'PageUp') scrollBy({ top: (key === 'PageDown' ? 1 : -1) * innerHeight * 0.85 });
    }
    target.dispatchEvent(make('keyup'));
    return { pressed: key };
  }
  async function chooseOption(e, wanted) {
    // A custom drop-down: open it, then click the option that reads like what was asked for.
    const want = norm(wanted);
    const opts = () => everything().filter(o => o.matches('[role=option],[role=menuitem],[role=menuitemradio],li[data-value],[class*=option i],[class*=menu-item i],[class*=dropdown-item i],li') && visible(o) && sp(o.innerText));
    const pick = () => { const all = opts(); return all.find(o => norm(o.innerText) === want) || all.find(o => norm(o.innerText).startsWith(want)) || all.find(o => norm(o.innerText).includes(want)); };
    let hit = pick();
    if (!hit) { await click({ ref: e.ref }); await sleep(250); hit = pick(); }
    if (!hit && /^(textbox|combobox|searchbox)$/.test(e.role) && /^(INPUT)$/.test(e.control.tagName)) { await typeInto(e.control, wanted, { slow: true }); await sleep(450); hit = pick(); }
    if (!hit) fail(`I couldn't find the option “${wanted}”.`);
    hit.scrollIntoView({ block: 'nearest' });
    for (const t of ['pointerdown', 'mousedown', 'pointerup', 'mouseup']) mouse(hit, t);
    hit.click();
    return { chose: cut(hit.innerText, 60) };
  }
  async function select({ ref, value }) {
    const e = byRef(ref), el = e.control;
    if (el.tagName === 'SELECT') {
      const want = norm(value), opts = [...el.options];
      const o = opts.find(x => norm(x.label || x.text) === want || norm(x.value) === want) || opts.find(x => norm(x.label || x.text).startsWith(want)) || opts.find(x => norm(x.label || x.text).includes(want));
      if (!o) fail(`There is no option “${value}”. Options: ${opts.slice(0, 12).map(x => cut(x.label || x.text, 30)).join(', ')}.`);
      setNative(el, o.value); o.selected = true; fire(el, 'input'); fire(el, 'change');
      return { chose: cut(o.label || o.text, 60) };
    }
    return chooseOption(e, String(value));
  }
  async function check({ ref, checked = true }) {
    const e = byRef(ref);
    if (!/^(checkbox|radio|switch|menuitemcheckbox|menuitemradio)$/.test(e.role)) fail(`“${e.name}” is not a tick box or switch.`);
    const now = typeof e.control.checked === 'boolean' ? e.control.checked : e.control.getAttribute('aria-checked') === 'true';
    if (now !== !!checked) await click({ ref: e.ref });
    return { checked: !!checked };
  }
  function scrollNearest(el) { for (let n = el?.parentElement; n; n = n.parentElement) if (n.scrollHeight > n.clientHeight + 4 && /(auto|scroll)/.test(getComputedStyle(n).overflowY)) return n; return null; }
  function scroll({ dir = 'down', ref } = {}) {
    const holder = ref ? scrollNearest(byRef(ref).el) : null;
    const box = holder || document.scrollingElement || document.documentElement;
    const step = (holder ? holder.clientHeight : innerHeight) * 0.85;
    const to = dir === 'top' ? 0 : dir === 'bottom' ? box.scrollHeight : box.scrollTop + (dir === 'up' ? -step : step);
    if (holder) holder.scrollTo({ top: to }); else scrollTo({ top: to });
    const max = Math.max(0, box.scrollHeight - (holder ? box.clientHeight : innerHeight));
    return { y: Math.round(holder ? box.scrollTop : scrollY), max: Math.round(max), atEnd: (holder ? box.scrollTop : scrollY) >= max - 4 };
  }
  function hover({ ref }) { const e = byRef(ref); e.el.scrollIntoView({ block: 'center' }); for (const t of ['pointerover', 'mouseover', 'pointermove', 'mousemove']) mouse(e.el, t); return { hovered: e.name }; }
  async function waitFor({ text = '', gone = '', ms = 8000 } = {}) {
    const end = Date.now() + Math.min(Math.max(ms, 300), 20000), has = t => norm(document.body.innerText).includes(norm(t));
    for (;;) {
      if (text && has(text)) return { found: true };
      if (gone && !has(gone)) return { gone: true };
      if (!text && !gone && Date.now() > end - Math.min(ms, 20000) + 300) return { waited: true };
      if (Date.now() > end) return { timedOut: true };
      await sleep(150);
    }
  }
  async function fillForm({ fields = {} } = {}) {
    const out = {};
    for (const [label, value] of Object.entries(fields)) {
      const hit = find({ text: label, role: 'field', limit: 1 }).matches[0];
      if (!hit) { out[label] = 'not found'; continue; }
      const e = REFS.get(hit.ref);
      try {
        if (isSecret(e.control)) { out[label] = 'skipped: password and card boxes are yours to fill'; continue; }
        if (/^(checkbox|radio|switch)$/.test(e.role)) { await check({ ref: e.ref, checked: value === true || /^(true|yes|on|1|checked)$/i.test(String(value)) }); out[label] = 'ok'; }
        else if (e.control.tagName === 'SELECT' || /^(combobox)$/.test(e.role) && e.control.tagName !== 'INPUT') { out[label] = (await select({ ref: e.ref, value: String(value) })).chose; }
        else {
          const combo = e.control.getAttribute('role') === 'combobox' || e.control.hasAttribute('list');
          await typeInto(e.control, String(value), { slow: combo });
          out[label] = 'ok';
          if (e.control.getAttribute('role') === 'combobox') { await sleep(300); try { await chooseOption(e, String(value)); } catch { /* the typed text is fine */ } }
        }
      } catch (x) { out[label] = `failed: ${x.message}`; }
    }
    return { filled: out };
  }

  /* ---------- reading ---------- */
  function extract({ what = 'tables', ref, limit = 60 } = {}) {
    const scope = ref ? byRef(ref).el : document.body;
    if (what === 'links') return { links: [...scope.querySelectorAll('a[href]')].filter(visible).slice(0, limit).map(a => ({ text: nameOf(a), href: a.href })) };
    if (what === 'text') return { text: cut(scope.innerText, 8000) };
    if (what === 'form') {
      const fields = [...scope.querySelectorAll('input:not([type=hidden]),select,textarea,[contenteditable=true]')].filter(visible).slice(0, limit)
        .map(f => ({ label: nameOf(f), type: f.tagName === 'SELECT' ? 'select' : (f.type || 'text'), value: valueOf(f), ...(f.required ? { required: true } : {}), ...(f.tagName === 'SELECT' ? { options: [...f.options].slice(0, 14).map(o => cut(o.label || o.text, 30)) } : {}) }));
      return { fields };
    }
    const tables = [...scope.querySelectorAll('table,[role=table],[role=grid]')].filter(visible).slice(0, 6).map(t => {
      const rows = [...t.querySelectorAll('tr,[role=row]')].filter(visible).slice(0, limit + 1).map(r => [...r.querySelectorAll('th,td,[role=cell],[role=columnheader],[role=gridcell]')].map(c => cut(c.innerText, 60)));
      return { header: rows[0] || [], rows: rows.slice(1) };
    });
    return { tables };
  }
  function inspect({ ref } = {}) {
    let e;
    if (ref === undefined) { // no number: whatever has the keyboard right now
      const a = document.activeElement;
      if (!a || a === document.body) return { label: '', role: '', ctx: '', submits: false, download: false, href: '', secret: false, host: location.host };
      e = { el: a, control: a, role: roleOf(a), name: nameOf(a), state: {} };
    } else e = byRef(ref);
    const el = e.control === e.el ? e.el : e.control, form = el.form || el.closest?.('form');
    const search = !!form && (form.getAttribute('role') === 'search' || !!form.querySelector('input[type=search],input[name=q]'));
    const submits = !!form && !search && (el.type === 'submit' || (el.tagName === 'BUTTON' && !el.getAttribute('type')) || el.tagName === 'INPUT');
    const href = e.el.tagName === 'A' ? e.el.href : '';
    return { label: e.name, role: e.role, ctx: e.ctx || ctxOf(e.el, 160), submits, download: e.el.hasAttribute?.('download') || /\.(csv|xlsx?|pdf|zip|docx?|pptx?)(\?|$)/i.test(href), href, secret: isSecret(el), host: location.host };
  }
  function dismiss() {
    const fixed = everything().filter(e => { if (!visible(e)) return false; const p = getComputedStyle(e).position; return (p === 'fixed' || p === 'sticky') && /cookie|consent|privacy|gdpr|we use|accept all|newsletter|subscribe|sign up for|pop-?up/i.test(e.innerText || '') && sp(e.innerText).length < 900; });
    const box = fixed.sort((a, b) => sp(a.innerText).length - sp(b.innerText).length)[0] || toplevelModal();
    if (!box) return { dismissed: false, note: 'No pop-up or banner is in the way.' };
    const buttons = [...box.querySelectorAll('button,a[href],[role=button],input[type=button],input[type=submit]')].filter(visible);
    const label = b => norm(b.getAttribute('aria-label') || b.innerText || b.value || '');
    const prefer = [/^(reject( all)?|decline|deny|refuse|no thanks|no,? thanks|not now|maybe later|skip|continue without|only (necessary|essential)|necessary only|essential only|use necessary)/, /^(close|dismiss|got it|ok(ay)?|×|x|✕|✖)$/, /(close|dismiss)/];
    for (const re of prefer) { const b = buttons.find(x => re.test(label(x))); if (b) { b.click(); return { dismissed: true, pressed: cut(label(b), 40) }; } }
    return { dismissed: false, options: buttons.slice(0, 6).map(b => cut(label(b), 40)), note: 'There is no decline or close button. Accepting is the user’s call.' };
  }

  /* ---------- watching you do it once (extension only) ---------- */
  const REC = { on: false, stop: null };
  function describeTarget(el) {
    const control = el.closest(INTERACTIVE) || el, role = roleOf(control);
    return { role: role === 'clickable' ? '' : role, name: nameOf(control), ...(ctxOf(control, 60) ? { ctx: ctxOf(control, 60) } : {}) };
  }
  function record(on) {
    const chrome_ = G.chrome;
    if (!chrome_?.runtime?.id) fail('Recording only works inside the JARVIS Hands extension.');
    const send = step => chrome_.runtime.sendMessage({ rec: step }, () => void chrome_.runtime.lastError);
    if (!on) { REC.stop?.(); REC.on = false; return { recording: false }; }
    if (REC.on) return { recording: true };
    REC.on = true;
    const typed = new Map();
    const onClick = e => {
      if (!e.isTrusted) return;
      const el = e.target?.closest ? e.target : e.target?.parentElement; if (!el) return;
      const control = el.closest(INTERACTIVE) || el;
      if (/^(INPUT|TEXTAREA|SELECT)$/.test(control.tagName) && !/^(checkbox|radio|submit|button|reset|image)$/.test(control.type || '')) return;
      if (control.tagName === 'SELECT') return;
      if (isSecret(control)) return;
      const t = describeTarget(control);
      send(/^(checkbox|radio)$/.test(control.type) ? { op: 'check', target: t, checked: control.checked } : { op: 'click', target: t });
    };
    const flush = el => { const v = typed.get(el); if (v === undefined) return; typed.delete(el); send({ op: 'type', target: describeTarget(el), value: v }); };
    const onInput = e => {
      const el = e.target; if (!e.isTrusted || !el) return;
      if (isSecret(el)) { if (!typed.has(el)) send({ op: 'secret', target: describeTarget(el), note: 'A password or card box. JARVIS will need a saved login or you.' }); typed.set(el, undefined); typed.delete(el); return; }
      if (el.tagName === 'SELECT') return send({ op: 'select', target: describeTarget(el), value: cut(el.selectedOptions[0]?.label || el.value, 60) });
      typed.set(el, el.isContentEditable ? el.textContent : el.value);
    };
    const onBlur = e => flush(e.target);
    const onKey = e => { if (e.isTrusted && e.key === 'Enter' && e.target?.tagName === 'INPUT' && !isSecret(e.target)) { flush(e.target); send({ op: 'press', key: 'Enter' }); } };
    document.addEventListener('click', onClick, true); document.addEventListener('input', onInput, true); document.addEventListener('focusout', onBlur, true); document.addEventListener('keydown', onKey, true);
    addEventListener('pagehide', () => typed.forEach((_, el) => flush(el)), { once: true });
    REC.stop = () => { typed.forEach((_, el) => flush(el)); document.removeEventListener('click', onClick, true); document.removeEventListener('input', onInput, true); document.removeEventListener('focusout', onBlur, true); document.removeEventListener('keydown', onKey, true); };
    return { recording: true };
  }

  /* ---------- the one entry point ---------- */
  const OPS = {
    look, find, click, select, check, scroll, hover, extract, inspect, dismiss,
    type: async ({ ref, text, clear = true, submit = false, slow = false }) => {
      const e = byRef(ref);
      e.el.scrollIntoView({ block: 'center' });
      await typeInto(e.control, String(text ?? ''), { clear, slow: slow || e.control.getAttribute?.('role') === 'combobox' || e.control.hasAttribute?.('list') });
      if (submit) pressKey('Enter', e.control);
      return { typed: true };
    },
    press: ({ key, ref }) => pressKey(String(key), ref ? byRef(ref).control : null),
    wait: waitFor, fill_form: fillForm,
    page_text: () => ({ url: location.href, title: document.title, selection: String(getSelection() || ''), text: (document.body?.innerText || '').slice(0, 60000) }),
    record: ({ on }) => record(on !== false),
    ping: () => ({ version: VERSION, url: location.href }),
  };
  async function run(op, args = {}) {
    try {
      if (!Object.hasOwn(OPS, op)) fail(`Unknown page action “${op}”.`);
      return await OPS[op](args || {});
    } catch (e) { return { error: String(e?.message || e).slice(0, 300) }; }
  }
  G.__jv = { version: VERSION, run };
  // A page loaded while you are teaching JARVIS a routine keeps watching.
  if (G.chrome?.runtime?.id && G === G.top) { try { G.chrome.runtime.sendMessage({ recq: true }, r => { void G.chrome.runtime.lastError; if (r?.on) record(true); }); } catch { /* extension reloaded */ } }
})();
