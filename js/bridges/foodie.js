// Runs INSIDE the FOODIE frame (same origin), so it shares FOODIE's live state.
const at = p => new URL(`../../../FOODIE/js/${p}`, import.meta.url).href;
const [store, planner, grocery] = await Promise.all([import(at('store.js')), import(at('engines/planner.js')), import(at('engines/grocery.js'))]);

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
