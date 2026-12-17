// Runs INSIDE the PILOT frame, using PILOT's own launch-kit generator and your signed-in PILOT account.
const at = p => new URL(`../../../PILOT/js/${p}`, import.meta.url).href;
const [store, kit] = await Promise.all([import(at('core/store.js')), import(at('data/kit.js'))]);

window.__jarvis = {
  async launch({ name, idea, audience, outcome, price, structure, deliverables = [], sops = [], stages = [], tagline }) {
    if (!store.me()) await store.auth.resume();
    if (!store.me()) return { needsLogin: true };
    if (name) await store.createWorkspace(name);
    store.mutate(s => {
      Object.assign(s.profile, { idea, ...(audience ? { audience } : {}), ...(outcome ? { outcome } : {}), ...(price ? { price } : {}) });
      if (name) s.brand.name = name;
    });
    const result = kit.generateLaunchKit();
    const made = Array.isArray(result) ? [...result] : [...(result?.made || [])];
    const uid = p => `${p}_${Math.random().toString(36).slice(2, 10)}`;
    store.mutate(s => {
      if (tagline) s.brand.tagline = tagline;
      if (stages.length && s.delivery?.workflows && !s.delivery.workflows.some(w => w.name === `${name} delivery`)) {
        s.delivery.workflows.unshift({ id: uid('wf'), name: `${name} delivery`, stages });
        made.push(`Delivery workflow: ${stages.length} stages`);
      }
      if (deliverables.length && s.delivery?.catalog && !s.delivery.catalog.length) {
        s.delivery.catalog.push({ id: uid('ct'), name: `${name} package`, type: 'service', price: price || 0 });
        made.push('Service in your catalog');
      }
      for (const p of sops) s.tasks.push({ id: uid('t'), title: `SOP ${p.title}: ${p.steps.join('; ')}`.slice(0, 400), due: Date.now() + 864e5, done: false, contactId: '', type: 'todo', created: Date.now() });
      if (sops.length) made.push(`${sops.length} procedures added as tasks`);
      if (structure) s.tasks.push({ id: uid('t'), title: `Set up the business: ${structure}`, due: Date.now() + 2 * 864e5, done: false, contactId: '', type: 'todo', created: Date.now() });
    });
    store.flush();
    return { made };
  },
};
