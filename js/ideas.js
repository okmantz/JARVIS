// Business ideas for "create several businesses" without any AI: service and digital ideas with low start-up cost.
export const IDEAS = [
  ['mobile car detailing', 'car auto vehicle local service'], ['pressure washing', 'home local outdoor service clean'], ['lawn care for busy homeowners', 'home local outdoor lawn yard'], ['move-out cleaning', 'home local clean rental'],
  ['bookkeeping for trades', 'finance money online office'], ['AI automation setup for small businesses', 'ai tech automation online software'], ['short-form video editing for realtors', 'video content online marketing real estate'], ['websites for local restaurants', 'web tech online food marketing'],
  ['meal prep coaching for shift workers', 'food health fitness coaching'], ['online German tutoring for travellers', 'language teaching education online german'], ['resume rewrites for career changers', 'writing career online jobs'], ['ghostwriting for founders', 'writing content online books'],
  ['freight dispatch support for owner-operators', 'logistics freight trucking transport'], ['lead generation for insurance agents', 'sales insurance marketing leads'], ['trading journal templates and review', 'trading finance digital product'], ['mobile notary', 'legal local service office'],
  ['junk removal', 'local service moving home'], ['pet waste cleanup', 'pet dog local service'], ['photo booth rental', 'events party local creative'], ['printable planners shop', 'digital product creative shop online'],
];
export function pickIdeas(theme = '', count = 3, taken = [], rng = Math.random) {
  const words = theme.toLowerCase().match(/[a-z]{3,}/g) || [];
  const used = taken.map(t => t.toLowerCase());
  const ranked = IDEAS.filter(([i]) => !used.includes(i.toLowerCase()))
    .map(([idea, tags]) => [idea, words.filter(w => `${idea} ${tags}`.toLowerCase().includes(w)).length * 10 + rng()])
    .sort((a, b) => b[1] - a[1]);
  const matched = ranked.filter(r => r[1] >= 10).map(r => r[0]);
  if (!words.length || matched.length >= count) return (words.length ? matched : ranked.map(r => r[0])).slice(0, count);
  const variants = ['for busy families', 'for small businesses', 'for first-timers'].map(v => `${theme} ${v}`);
  return [...matched, ...variants].slice(0, count);
}
