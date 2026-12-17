// What a business needs, by type. Pure data and text builders: no DOM, no network.

export const TYPES = {
  home: { label: 'Home or local service', match: /clean|lawn|detail|wash|junk|haul|paint|pressure|window|pool|handy|plumb|electric|hvac|roof|landscap|moving|pest|gutter|snow|pet ?sit|dog|groom/i,
    price: 149, unit: 'per job', deliverables: ['Quote within 24 hours', 'The booked service, done to a written checklist', 'Before and after photos', 'Invoice and receipt', 'Follow-up and review request within 48 hours'],
    stages: ['Lead in', 'Quoted', 'Booked', 'Work done', 'Paid', 'Review asked'], channels: ['Google Business Profile', 'neighbourhood Facebook groups and Nextdoor', 'door hangers around each job'] },
  agency: { label: 'Agency or done-for-you service', match: /agency|marketing|seo|ads|social media|design|web|video edit|content|automation|consult|bookkeep|copywrit|virtual assist|lead gen|recruit/i,
    price: 1500, unit: 'per month', deliverables: ['Kickoff call and written scope', 'Audit of where the client is today', '30-day plan', 'The agreed work each week', 'Weekly update and monthly results report'],
    stages: ['Lead in', 'Discovery call', 'Proposal sent', 'Onboarding', 'Delivering', 'Monthly report'], channels: ['personal outreach on LinkedIn and email', 'a short audit offered free', 'referrals from current clients'] },
  coaching: { label: 'Coaching or education', match: /coach|course|teach|tutor|train|mentor|lesson|academy|education|trading|fitness|language/i,
    price: 497, unit: 'per program', deliverables: ['Welcome pack and goals form', 'A written curriculum', 'Weekly live session or lesson', 'Worksheets and resources', 'Progress check at the end'],
    stages: ['Lead in', 'Application', 'Call', 'Enrolled', 'In program', 'Testimonial asked'], channels: ['a free lesson or checklist', 'short videos answering one question each', 'direct messages to people who engage'] },
  product: { label: 'Physical or digital product', match: /sell|shop|store|product|candle|cloth|apparel|jewel|print|merch|ecom|food|bak|app|software|saas|template|ebook|book/i,
    price: 39, unit: 'per order', deliverables: ['The product, checked against a quality list', 'Packaging or download link', 'Order confirmation and tracking', 'Simple returns policy', 'Follow-up asking for a review'],
    stages: ['Visitor', 'Added to cart', 'Ordered', 'Fulfilled', 'Delivered', 'Review asked'], channels: ['short product videos', 'a marketplace or local market for first sales', 'a small paid social test'] },
  other: { label: 'Service business', match: /./, price: 250, unit: 'per project', deliverables: ['A written scope', 'The work, on an agreed date', 'One round of changes', 'Handover notes', 'Follow-up and referral request'],
    stages: ['Lead in', 'Call', 'Quoted', 'Working', 'Paid', 'Follow-up'], channels: ['people you already know', 'direct outreach', 'one online community where buyers gather'] },
};
export const typeOf = idea => Object.entries(TYPES).find(([, t]) => t.match.test(idea))[0];

export const IDEAS = ['Mobile car detailing', 'Pressure washing', 'AI automation agency for local businesses', 'Social media management for restaurants', 'Freight brokerage consulting for small shippers', 'Online trading education', 'Residential cleaning', 'Resume writing service'];

export function structureAdvice(answer) {
  const a = String(answer).toLowerCase();
  const partners = /partner|co-?founder|two of us|we\b|friend|wife|husband/.test(a) && !/no partner|solo|just me|myself/.test(a);
  const risk = /risk|damage|injur|property|vehicle|tools|food|advice|money|yes|client'?s|health/.test(a) && !/no risk|low risk|not really/.test(a);
  const profit = /\b(?:100k|[1-9]\d{2},?000|six figures)\b/.test(a);
  const pick = partners ? 'Multi-member LLC with a written operating agreement' : risk ? 'Single-member LLC plus liability insurance' : 'Sole proprietorship to test, then an LLC once it earns';
  return { pick, why: [partners ? 'Partners need ownership, roles, pay and exit terms in writing before money arrives.' : null,
    risk ? 'An LLC separates business debts from your own, and insurance covers what an LLC does not.' : partners ? null : 'It costs little and is the fastest way to find out whether people will pay.',
    profit ? 'At this level ask an accountant whether S-corporation tax treatment saves you money.' : null].filter(Boolean) };
}

export const structureDoc = (v, s) => `# ${v.name}: business structure

**Recommended:** ${s.pick}

${s.why.map(x => `- ${x}`).join('\n')}

## Set it up
1. Check the name is free with your state's business filing office and as a web domain.
2. File the formation (LLC) or a trade name (sole proprietor) with your state.
3. Get a free EIN from irs.gov.
4. Open a separate business bank account.
5. Check city or county licences and sales tax registration.
6. Get liability insurance quotes before the first job.
7. Set aside 25 to 30 percent of profit for taxes and ask about quarterly estimates.

## Roles to cover (all you at first)
- Sales: answer leads, quote, follow up
- Delivery: do the work to the checklist
- Money: invoices, expenses, taxes
- Marketing: one channel, every week

This is general information, not legal or tax advice. Rules differ by state; confirm with a professional.
`;

export const deliverablesDoc = (v, items, t) => `# ${v.name}: deliverables

**Offer:** ${v.offer} at $${v.price} ${t.unit}

## What the customer receives
${items.map((x, i) => `${i + 1}. ${x}`).join('\n')}

## Stages every customer moves through
${t.stages.join(' -> ')}

## What is not included
- Work outside the written scope (quoted separately)
- Changes after sign-off beyond one round
`;

export function sops(v, items, t) {
  return [
    { title: 'New lead', steps: ['Reply within 5 minutes during business hours', 'Ask what they need, where and by when', `Record them in the CRM at "${t.stages[0]}"`, 'Book a call or send a quote the same day', 'Follow up on day 1, 3 and 7'] },
    { title: 'Sales call or quote', steps: ['Ask what is happening now and what they want instead', 'Repeat it back in their words', `Present ${v.offer} at $${v.price} ${t.unit}`, 'Stop talking and let them answer', 'Send scope, price and payment link in writing'] },
    { title: 'Onboarding', steps: ['Take payment or deposit before starting', 'Send a welcome message with dates and what you need from them', 'Collect access, addresses and preferences', 'Put every date on the calendar'] },
    { title: 'Delivery', steps: [...items.map(x => `Complete: ${x}`), 'Check the work against this list before handing over'] },
    { title: 'Close out and follow up', steps: ['Send the invoice or receipt', 'Ask if anything is not right, and fix it', 'Ask for a review and a referral', 'Schedule a check-in for 30 days'] },
    { title: 'Weekly money and marketing', steps: ['Log income and expenses', 'Count leads, calls, sales', `Spend one block on ${t.channels[0]}`, 'Move tax money to savings'] },
  ];
}
export const sopDoc = (v, list) => `# ${v.name}: standard operating procedures\n\n${list.map(s => `## ${s.title}\n${s.steps.map((x, i) => `${i + 1}. ${x}`).join('\n')}`).join('\n\n')}\n`;

export const funnelDoc = (v, t) => `# ${v.name}: funnel

1. **Traffic:** ${t.channels.join('; ')}
2. **Free offer page:** ${v.leadMagnet}
3. **Thank-you page:** tell them what happens next and offer a call
4. **Follow-up:** day 0 delivers the free item; day 1 shares one useful tip; day 3 answers the biggest objection; day 7 asks for the sale
5. **Sales step:** ${v.cta}
6. **Offer:** ${v.offer}, $${v.price} ${t.unit}
7. **After the sale:** review request, referral request, upsell

## Numbers to watch
Visitors, opt-in rate (aim 20 to 40 percent), calls booked, close rate, cost per customer
`;

export function launchPlan(v, t, start, daily) {
  const rows = [[0, 'Choose the name and file the business'], [1, 'Open a business bank account'], [2, 'Publish the website and connect the lead form'], [3, `Set up ${t.channels[0]}`],
    [4, 'Send 20 outreach messages'], [7, 'Talk to 10 potential customers'], [9, 'Publish the funnel and test it on your own phone'],
    ...(daily > 0 ? [[10, `Start a $${daily} a day ad test`], [17, 'Review ad results and keep or kill']] : [[10, 'Send 20 more outreach messages']]),
    [14, 'Deliver for the first customer'], [16, 'Ask for a review and a referral'], [30, 'Review the first 30 days and set next month']];
  return rows.map(([day, title]) => { const d = new Date(start); d.setDate(d.getDate() + day); d.setHours(9, 0, 0, 0); return { title: `${v.name}: ${title}`, at: d.getTime() }; });
}
