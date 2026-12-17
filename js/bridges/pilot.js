// Runs INSIDE the PILOT frame, using PILOT's own launch-kit generator and your signed-in PILOT account.
const at = p => new URL(`../../../PILOT/js/${p}`, import.meta.url).href;
const [store, kit] = await Promise.all([import(at('core/store.js')), import(at('data/kit.js'))]);

window.__jarvis = {
  async launch({ name, idea, audience, outcome, price }) {
    if (!store.me()) await store.auth.resume();
    if (!store.me()) return { needsLogin: true };
    if (name) await store.createWorkspace(name);
    store.mutate(s => {
      Object.assign(s.profile, { idea, ...(audience ? { audience } : {}), ...(outcome ? { outcome } : {}), ...(price ? { price } : {}) });
      if (name) s.brand.name = name;
    });
    const made = kit.generateLaunchKit();
    store.flush();
    return { made: Array.isArray(made) ? made : made?.made || [] };
  },
};
