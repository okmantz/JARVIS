// Many ways of saying the same thing. Everyday phrasings are turned into the wording the skills understand.

const FILLER = /^(?:(?:um+|uh+|er|so|okay|ok|hey|alright|all right|well|yeah|actually|please|jarvis)[ ,]+)+/i;
const POLITE = /^(?:(?:can|could|would|will) you (?:please |kindly )?|i (?:need|want|would like|'d like) you to |i(?:'d| would) love (?:for you )?to have you |would you mind |do me a favou?r and |go ahead and |please )/i;
const TAIL = /[ ,]+(?:please|for me|thanks|thank you|would you|will you)[?.!]*$/i;
const DAY = '(today|tonight|tomorrow|this week|this weekend|next week|on (?:monday|tuesday|wednesday|thursday|friday|saturday|sunday))';

const mealNow = (hour = new Date().getHours()) => hour < 11 ? 'breakfast' : hour < 15 ? 'lunch' : 'dinner';

// [pattern, replacement]. Every pattern is anchored so it never rewrites the inside of a note or a message.
export const REPHRASE = [
  // food
  [/^(?:what (?:should|can|could|do|will|shall) (?:i|we) (?:(?:have |get |got )?(?:to )?(?:eat|cook)|(?:make|fix|have|get)(?= (?:for (?:food|breakfast|lunch|dinner|supper)|to eat))|(?:make|cook)(?= (?:with|using|out of)))|what (?:is there|do (?:i|we) have) (?:to eat|for (?:food|breakfast|lunch|dinner|supper))|what(?:'s| is| should be)? (?:for (?:food|breakfast|lunch|dinner|supper)|to eat)|(?:any |some )?(?:food|meal|dinner|lunch|breakfast|supper) (?:ideas?|suggestions?|recommendations?)|(?:i(?:'m| am) )?(?:so |really )?(?:hungry|starving)|feed me|help me (?:figure out|decide) what to eat|i (?:don'?t|do not) know what to (?:eat|cook|make))\b(.*)$/i,
    (m, s, hour) => /\b(?:with|using|out of) /i.test(m[1]) ? null : `what should i cook for ${(s.match(/\b(breakfast|lunch|dinner|snack|dessert)\b/i)?.[1] || (/supper/i.test(s) ? 'dinner' : mealNow(hour))).toLowerCase()}`],
  // films and shows
  [/^(?:(?:i(?:'m| am) )?(?:so |really )?bored|find (?:me )?something (?:good )?(?:to watch|on tv)|i (?:want|wanna|need) (?:to watch something|something to watch)|put something (?:good )?on(?: the)?(?: tv)?|anything (?:good )?(?:to watch|on tv)|movie (?:ideas?|suggestions?|recommendations?))(?: tonight)?[?.!]*$/i, () => 'what should i watch'],
  // weather
  [/^(?:(?:what(?:'s| is)|how(?:'s| is)) (?:it |the sky )?(?:like |looking )?(?:outside|out there|out)|is it nice (?:out|outside))( (?:today|tomorrow))?[?.!]*$/i, m => `what's the weather${m[1] || ''}`],
  [/^(?:do i need (?:a )?(?:sweater|hoodie|sunscreen|shorts))\b(.*)$/i, () => `what's the weather`],
  // calendar
  [new RegExp(`^(?:what (?:do i|have i) (?:have|got)(?: (?:going on|planned|coming up|scheduled|happening))?|am i (?:busy|free)|do i have (?:any(?:thing)? )?(?:plans|meetings|appointments|events|going on|coming up|planned|scheduled)?|what(?:'s| is) (?:on my plate|happening|going on|planned|coming up) for me|anything (?:coming up|planned|on my schedule))(?: ${DAY})?[?.!]*$`, 'i'), m => `show my calendar${m[1] ? ` ${m[1]}` : ''}`],
  [/^(?:what do i (?:need|have) to (?:do|get done|finish)|what(?:'s| is) (?:left|still) (?:to do|on my list)|(?:my )?to[- ]?do(?:s| list)|what are my (?:chores|priorities))(?: today| this week)?[?.!]*$/i, () => 'show my tasks'],
  // reminders
  [/^(?:don'?t let me forget|make sure (?:that )?i(?: remember to)?|(?:can you )?ping me|give me a (?:heads up|nudge)|i (?:need|have) to remember)(?: to| about)? (.+)$/i, m => `remind me to ${m[1]}`],
  [/^(?:i (?:have|got) (?:a |an )?)((?:meeting|appointment|call|interview|class|lunch|dinner|flight)\b.*\b(?:at \d|tomorrow|on |next ).*)$/i, m => `schedule ${m[1]}`],
  [/^(?:put|pencil|write) (.+?) (?:on|in|into) my (?:calendar|schedule|planner)\b(.*)$/i, m => `schedule ${m[1]}${m[2]}`],
  [/^(?:i (?:need|have|got|want) to) (buy|get|pick up|grab) (.+?)(?: (?:from the store|at the store))?$/i, m => `add ${m[2]} to my shopping list`],
  [/^(?:we(?:'re| are)|i(?:'m| am)) (?:out of|running low on) (.+)$/i, m => `add ${m[1]} to my shopping list`],
  // news and mail
  [/^(?:what(?:'s| is) (?:going on|happening|new) in the world|catch me up|what did i miss|anything (?:big )?in the news)[?.!]*$/i, () => `what's the news`],
  [/^(?:(?:did|has) (?:any(?:one|body)) (?:e-?mailed?|written|messaged) (?:me|to me)|any(?:thing)? (?:new )?(?:in )?my inbox)[?.!]*$/i, () => 'check my email'],
  // music
  [/^(?:(?:put|throw) (?:on )?some (?:tunes|music)(?: on)?|i (?:want|need|wanna hear) (?:some )?music|play (?:me )?something(?: good)?)[?.!]*$/i, () => 'play today’s hits'],
  // business
  [/^(?:(?:i (?:want|need|wanna)|help me|teach me how) (?:to )?(?:make (?:some )?(?:extra )?money|start (?:making money|a side hustle|my own thing)|be my own boss)|i need a side hustle|let'?s (?:start|build) (?:a )?(?:business|company))[?.!]*$/i, () => 'create a business'],
  // research
  [/^(?:find (?:out )?(?:everything|all) (?:you can )?(?:about|on)|dig (?:up (?:info|information) (?:on|about)|into)|investigate|do (?:a )?(?:deep dive|deep research|thorough research) (?:on|into|about)|deep dive (?:on|into)) (.+)$/i, m => `research ${m[1]}`],
];

/** Removes "um, could you please" so the request underneath is what gets matched. */
export function trimPoliteness(text) {
  let s = String(text || '').trim();
  for (let i = 0; i < 3; i++) s = s.replace(FILLER, '').replace(POLITE, '').replace(TAIL, '');
  return s.trim() || String(text || '').trim();
}
export function rephrase(text, now = new Date()) {
  const s = trimPoliteness(text);
  if (/^(?:note|take (?:a )?note|remember|email|text|send|post|tweet|slack|discord|telegram|translate|type|write|say|when(?:ever)? i)\b/i.test(s)) return s;
  for (const [re, to] of REPHRASE) {
    const m = s.match(re);
    if (!m) continue;
    const out = to(m, s, now.getHours());
    if (out) return out.trim();
  }
  return s;
}
