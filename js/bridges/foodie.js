// Runs INSIDE the FOODIE frame (same origin), so it shares FOODIE's live state.
const at = p => new URL(`../../../FOODIE/js/${p}`, import.meta.url).href;
const [store, planner, grocery, units, pantry, images] = await Promise.all(['store.js', 'engines/planner.js', 'engines/grocery.js', 'lib/units.js', 'data/ingredients.js', 'lib/images.js'].map(p => import(at(p))));
await images.loadPhotoIndex();

const absolute = u => new URL(u, document.baseURI).href;
function card(r, slot = '') {
  const system = store.state.profile.units === 'metric' ? 'metric' : 'us';
  const d = r.d || {}, n = d.nut || {}, photo = images.photoFor(r.id);
  const ingredients = r.i.map(([id, qty]) => id.startsWith('~') ? `${qty} ${id.slice(1)}` : pantry.INGREDIENTS[id] ? `${units.fmtQty(pantry.INGREDIENTS[id], qty, system)} ${pantry.INGREDIENTS[id].name}` : id);
  return {
    type: 'recipe', id: r.id, title: r.n, image: photo ? absolute(photo.thumb) : '', note: photo?.credit?.a || '', icon: r.e || '🍽️',
    sub: [slot, r.c, d.time && `${d.time} min`, `serves ${r.s}`].filter(Boolean).join(' · '),
    facts: [n.kcal && `${Math.round(n.kcal)} kcal`, n.pro && `${Math.round(n.pro)} g protein`, n.carb && `${Math.round(n.carb)} g carbs`, n.fat && `${Math.round(n.fat)} g fat`, d.cost && `about $${d.cost.toFixed(2)} a serving`].filter(Boolean),
    chips: [d.easy && 'Easy', d.diets?.vegetarian && 'Vegetarian', d.diets?.vegan && 'Vegan', d.diets?.glutenFree && 'Gluten free', d.diets?.highProtein && 'High protein'].filter(Boolean),
    sections: [{ h: 'Ingredients', items: ingredients }, { h: 'Steps', items: r.st || [], ordered: true }, ...(r.tip ? [{ h: 'Tip', text: r.tip }] : [])],
  };
}
const words = q => String(q).toLowerCase().split(/[^a-z]+/).filter(w => w.length > 2 && !['and', 'with', 'the', 'some', 'for'].includes(w));
const textOf = r => `${r.n} ${r.c} ${r.t} ${r.i.map(([id]) => pantry.INGREDIENTS[id]?.name || id).join(' ')}`.toLowerCase();

function summary(plan, list) {
  return {
    name: plan.name,
    days: plan.days.map(d => ({ date: d.date, meals: Object.entries(d.slots).map(([slot, m]) => ({ slot, title: store.recipeById(m.rid)?.n || m.rid })) })),
    items: list ? grocery.listToText(list, store.state.profile.units, { includeChecked: true }).split('\n').map(x => x.trim()).filter(Boolean) : [],
    cost: Math.round(planner.planCost(plan)?.total || 0) || null,
    warnings: plan.warnings || [],
  };
}

window.__jarvis = {
  ideas({ slot = 'dinner', query = '', quick = false, diets = [], count = 3, avoid = [], liked = [] } = {}) {
    const prefs = planner.defaultPrefs(store.state.profile);
    prefs.diets = [...new Set([...prefs.diets, ...diets.filter(x => x === 'vegetarian' || x === 'vegan' || x === 'keto' || x === 'pescatarian')])];
    const all = store.allRecipes();
    let pool = all.filter(r => (r.slots || []).includes(slot === 'supper' ? 'dinner' : slot) && planner.eligible(r, prefs) && !avoid.includes(r.id));
    if (!pool.length) pool = all.filter(r => (r.slots || []).includes('dinner') && planner.eligible(r, prefs));
    if (diets.includes('gluten-free')) pool = pool.filter(r => r.d.diets.glutenFree);
    if (diets.includes('dairy-free')) pool = pool.filter(r => r.d.diets.dairyFree);
    if (quick) pool = pool.filter(r => r.d.time <= 30);
    const w = words(query);
    let exact = true;
    if (w.length) { const hit = pool.filter(r => w.every(x => textOf(r).includes(x))); if (hit.length) pool = hit; else { exact = false; pool = pool.filter(r => w.some(x => textOf(r).includes(x))).length ? pool.filter(r => w.some(x => textOf(r).includes(x))) : pool; } }
    const picks = pool.map(r => [r, Math.random() + (liked.includes(r.id) ? .35 : 0) + (images.photoFor(r.id) ? .5 : 0)]).sort((a, b) => b[1] - a[1]).slice(0, count).map(x => x[0]);
    return { exact, cards: picks.map(r => card(r, slot)) };
  },
  recipe(query) {
    const w = words(query), all = store.allRecipes();
    const ranked = all.map(r => [r, w.filter(x => r.n.toLowerCase().includes(x)).length * 3 + w.filter(x => textOf(r).includes(x)).length - r.n.length / 500]).filter(x => x[1] >= w.length * 3 - 1).sort((a, b) => b[1] - a[1]);
    return ranked.slice(0, 2).map(([r]) => card(r));
  },
  planCards() {
    const plan = store.activePlan();
    return plan ? plan.days.slice(0, 7).map(d => { const m = d.slots.dinner || Object.values(d.slots).at(-1); const r = m && store.recipeById(m.rid); return r ? card(r, new Date(`${d.date}T12:00`).toLocaleDateString([], { weekday: 'long' })) : null; }).filter(Boolean) : [];
  },
  mealPlan({ days = 7, diets = [], budget = null, people = null } = {}) {
    const prefs = planner.defaultPrefs(store.state.profile);
    Object.assign(prefs, { days, diets: [...new Set([...prefs.diets, ...diets])] });
    if (budget) prefs.budget = budget;
    if (people) prefs.household = people;
    const plan = planner.generatePlan(prefs), list = grocery.newList(plan, store.state);
    store.commit(s => { s.plans.unshift(plan); s.activePlanId = plan.id; s.lists.unshift(list); s.activeListId = list.id; });
    return summary(plan, list);
  },
  shoppingList() {
    const s = store.state, plan = store.activePlan(), list = s.lists.find(l => l.id === s.activeListId);
    return plan ? summary(plan, list) : null;
  },
};
