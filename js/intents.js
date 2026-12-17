import * as browse from './browse.js';
// Natural phrasing for the things your apps do: movies, food, music, businesses, the screen, email, other sites.
// Pure text matching (no DOM, no network, no AI), checked before the general rules.
import { findSite, SITE_NAMES } from './webapps.js';

const tidy = s => String(s || '').replace(/\s+/g, ' ').replace(/^[\s,.:;'"-]+|[\s,.:;!?'"-]+$/g, '').trim();
const WORDS = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, ten: 10, several: 3, multiple: 3, some: 3, 'a few': 3, 'a couple': 2 };
const number = v => v == null ? 0 : WORDS[String(v).toLowerCase()] ?? (+v || 0);

// Sentences that start like this are about something else, even if they mention a movie or dinner.
const OTHER = /^(?:remind|note|take (?:a )?note|make (?:a )?note|remember|forget|add|schedule|email|text|draft|send|post|slack|discord|telegram|translate|log|every|each|when|whenever|research|deep research|search|google|look up|spent|save|type|click|write|tweet|linkedin|whatsapp|reply|trigger|set|track|delete|remove|call)\b/i;

const MOVIE_WORD = /\b(movies?|films?|flicks?|series|tv shows?|shows|(?:a|good|new|another) show|to watch|we watch|i watch|movie night)\b/i;
const ASKING = /\b(what|which|any|some(?:thing)?|recommend|suggest|find|pick|choose|give|show|need|want|looking|mood|got|ideas?|recommendations?|best|top|good|great|tonight|me a|us a|can we|should)\b/i;
const SLOT = /\b(breakfast|lunch|dinner|supper|snack|dessert)\b/i;
const DIETS = ['vegetarian', 'vegan', 'pescatarian', 'keto', 'gluten-free', 'dairy-free', 'high-protein', 'low-carb'];

export function movieIntent(s) {
  let m;
  if ((m = s.match(/^(?:(?:find|show|recommend|suggest|give)(?: me| us)? )?(?:something|(?:a |some )?(?:movies?|films?|shows?|series)) (?:like|similar to) (.+)$/i)) || (m = s.match(/^(?:movies?|films?|shows?) (?:like|similar to) (.+)$/i)))
    return { intent: 'movie_like', args: { title: tidy(m[1]), shows: /\b(shows?|series)\b/i.test(s.slice(0, m[0].length - m[1].length)) } };
  if ((m = s.match(/^(?:tell me about|info on|details (?:on|about)|who (?:directed|stars in|is in)|where can i (?:watch|stream)|is .* streaming|how long is|what(?:'s| is) the rating (?:of|for))(?: the)?(?: movie| film| show)? (.+)$/i)) && /\b(movie|film|show|watch|stream|direct|stars|long is)\b/i.test(s))
    return { intent: 'movie_info', args: { title: tidy(m[1]) } };
  if (/^(?:show|open|what(?:'s| is) (?:on|in))(?: me)? (?:my )?watch ?list$/i.test(s)) return { intent: 'movie_saved', args: {} };
  if (!MOVIE_WORD.test(s) || !ASKING.test(s)) return null;
  if (/^(?:open|launch|start|play|edit|make|create)\b/i.test(s)) return null;
  return { intent: 'movie_pick', args: { query: s, shows: /\b(shows?|series)\b/i.test(s) && !/\b(movies?|films?)\b/i.test(s), count: number(s.match(/\b(\d{1,2}|three|five|ten)\s+(?:good |great )?(?:movies|films|shows)/i)?.[1]) || 4 } };
}

export function foodIntent(s) {
  let m;
  const diets = DIETS.filter(d => s.toLowerCase().includes(d));
  const budget = +(s.match(/\$\s?(\d+)/)?.[1] || 0) || null;
  const people = +(s.match(/for (\d+)(?: people)?\b(?! ?(?:days?|minutes?|mins?))/i)?.[1] || 0) || null;
  if (/\b(meal ?plans?|meal ?prep)\b/i.test(s) && /\b(make|create|build|generate|plan|need|want|give|do|new|meal ?prep)\b/i.test(s) && !/^(?:show|open|log)\b/i.test(s)) {
    const days = /\b(today|tonight)\b/i.test(s) ? 1 : /\bweekend\b/i.test(s) ? 2 : Math.min(14, +(s.match(/(\d+)[- ]?days?/i)?.[1] || 0) || (/\btwo weeks\b/i.test(s) ? 14 : 7));
    return { intent: 'meal_plan', args: { days, budget, people, diets } };
  }
  if ((m = s.match(/^(?:plan )(?:(?:my|our|this week'?s?|next week'?s?|the week'?s?) )?(?:meals|dinners|food)\b/i))) return { intent: 'meal_plan', args: { days: 7, budget, people, diets } };
  if ((m = s.match(/^(?:(?:show|give|get|find)(?: me)? (?:a |the )?recipe (?:for|of)|recipe (?:for|of)|how (?:do i|do you|to) (?:make|cook|bake)) (.+)$/i))
    || (m = s.match(/^(?:show|give|find|get)(?: me)? (?:a |an |the )?(.+?) recipe$/i))) return { intent: 'recipe', args: { query: tidy(m[1]) } };
  if ((m = s.match(/(?:what can (?:i|we) (?:make|cook)|(?:recipes?|something|meals?|dinner|lunch|breakfast)(?: ideas?)?) (?:with|using|out of) (.+)$/i)))
    return { intent: 'dinner_ideas', args: { slot: s.match(SLOT)?.[1]?.toLowerCase() || 'dinner', query: tidy(m[1]), diets } };
  const asks = /\b(what(?:'s| is| should| can| do| are)?|ideas?|recommend|suggest|give|find|help me (?:decide|pick)|i(?:'m| am) hungry|pick|choose|need|want|quick|easy|healthy)\b/i.test(s);
  if ((SLOT.test(s) && asks && /\b(make|cook|have|eat|fix|for|ideas?|recipes?|dinner|lunch|breakfast)\b/i.test(s)) || /^(?:i(?:'m| am) hungry|what should (?:i|we) (?:cook|eat|make to eat)(?: tonight| today)?)$/i.test(s)) {
    if (/^(?:show|open|log|add)\b/i.test(s) && !/\b(ideas?|recipes?)\b/i.test(s)) return null;
    return { intent: 'dinner_ideas', args: { slot: (s.match(SLOT)?.[1] || 'dinner').toLowerCase(), query: tidy(s.match(/\b(chicken|beef|pasta|salmon|shrimp|tofu|pork|turkey|rice|soup|salad|tacos?|curry|eggs?)\b/i)?.[1]), quick: /\b(quick|fast|easy)\b/i.test(s), diets } };
  }
  return null;
}

export function musicIntent(s) {
  let m;
  let pl;
  if ((pl = s.match(/^(?:play|put on|start) (?:my |the )?(.+?) playlist(?: (?:on|in) rhythm)?$/i)) || (pl = s.match(/^(?:play|put on|start) (?:my |the )?playlist (?:called |named )?(.+?)(?: (?:on|in) rhythm)?$/i))) return { intent: 'music_playlist', args: { name: pl[1] } };
  if (/^(?:play|resume)(?: (?:the |some |my )?(?:music|song|it))?$/i.test(s)) return { intent: 'music_control', args: { op: 'resume' } };
  if (/^(?:pause|stop)(?: (?:the |my )?(?:music|song|track))$/i.test(s)) return { intent: 'music_control', args: { op: 'pause' } };
  if ((m = s.match(/^(?:play|put on|throw on|queue up|listen to|i (?:want|wanna|would like) (?:to )?(?:hear|listen to))(?: me)?(?: some| the song| the track| a song by| songs? by| music by)? (.+?)(?: (?:on|in|with) (?:rhythm|jarvis))?$/i))) {
    if (/\b(youtube|spotify|video|game|chess|movie|show)\b/i.test(m[1]) || /^(?:in|to|on) /i.test(m[1])) return null;
    return { intent: 'music_play', args: { query: tidy(m[1]).replace(/^(?:some |a little )/i, '').replace(/ music$/i, '') } };
  }
  if ((m = s.match(/^(?:what(?:'s| is) (?:popular|trending|hot) (?:in music|on the charts)|(?:top|trending) (?:songs|music|charts)|show(?: me)? the (?:music )?charts)$/i))) return { intent: 'music_charts', args: {} };
  return null;
}

const BUSINESS_THEMES = /\b(?:about|around|in|for|based on|with)\s+(.+)$/i;
export function businessIntent(s) {
  let m;
  if (/^(?:continue|resume|finish)(?: (?:my|the))? business(?: builder| setup| plan)?$|^continue building(?: my business)?$/i.test(s)) return { intent: 'business_resume', args: {} };
  // No idea given yet: walk through it together.
  if (/^(?:(?:i (?:want|need|would like) to|help me|can we|let'?s|walk me through(?: how to)?|how (?:do|can) i) )?(?:create|start|build|launch|make|set ?up|starting|creating)(?: me)?(?: a| my)?(?: new| own| small| online)? (?:business|company|side hustle|startup)(?: (?:from scratch|with me|step by step|together))?$|^(?:business builder|new business|help me with (?:a|my) business)$/i.test(s)) return { intent: 'business_guide', args: {} };
  if ((m = s.match(/^(?:create|start|build|launch|make|give me|come up with|generate)(?: me)? (\d{1,2}|two|three|four|five|several|multiple|some|a few|a couple)(?: of)?(?: different| new)? (?:small |online |local |service )?(?:businesses|business ideas|ventures|companies|side hustles)\b(.*)$/i)))
    return { intent: 'business_many', args: { count: Math.min(5, number(m[1]) || 3), theme: tidy(m[2].match(BUSINESS_THEMES)?.[1]) } };
  if ((m = s.match(/^(?:i want to|i(?:'d| would) like to|help me) (?:start|build|launch|open) (?:a |an |my )?(.+?)(?: business| company)?$/i)) && /\b(business|company|agency|shop|store|service|brand|hustle)\b/i.test(s))
    return { intent: 'business_create', args: { idea: tidy(m[1]) } };
  return null;
}

export function screenIntent(s) {
  if (/^(?:(?:start |turn on )?(?:shar(?:e|ing)|watch(?:ing)?|see(?:ing)?) my screen|(?:start|turn on) screen ?(?:share|sharing|vision)|look at my screen)$/i.test(s)) return { intent: 'screen_share', args: {} };
  if (/^(?:stop|turn off) (?:shar(?:e|ing)|watch(?:ing)?)(?: my)? screen(?: share| sharing)?$|^(?:stop|turn off) screen ?(?:share|sharing|vision)$/i.test(s)) return { intent: 'screen_stop', args: {} };
  if (/\b(?:on (?:my|the) screen|my screen|am i looking at|(?:this|current) (?:page|tab|website|site|article|screen)|do you see|can you see)\b/i.test(s) && !/\b(type|click|press|open|close|switch|save|add|send)\b/i.test(s.split(/\s+/)[0]))
    return { intent: 'screen_ask', args: { question: s } };
  return null;
}

export function mailIntent(s) {
  let m;
  if ((m = s.match(/^(?:draft|write) (?:a )?reply to message ([\w-]+)$/i))) return { intent: 'reply_one', args: { id: m[1] } };
  if ((m = s.match(/^(?:reply|respond) to (?!all\b)(.+?)(?: (?:saying|that|with)[:,]? (.+))?$/i))) return { intent: 'reply_one', args: { who: tidy(m[1]).replace(/(?:'s)? (?:e-?mail|message)$/i, ''), say: tidy(m[2]) } };
  if (/^(?:(?:monitor|watch) (?:my )?(?:e-?mail|inbox)|connect (?:my )?(?:e-?mail|gmail|inbox))$/i.test(s)) return { intent: 'mail_connect', args: {} };
  return null;
}

export function webIntent(s) {
  let m, site;
  if ((m = s.match(/^(?:new|create|make|start)(?: me)?(?: a| an)?(?: new| blank)? (google doc|google sheet|google slides?|google form|doc|spreadsheet|slide deck|meeting|github repo|notion page|canva (?:design|presentation|doc|video|logo|flyer)|instagram post|tweet)$/i)) && (site = findSite(m[1], 'create')))
    return { intent: 'web_new', args: { id: site.id, what: m[1].toLowerCase() } };
  if ((m = s.match(/^(?:open|go to) (.+?) and (?:type|write|ask|search(?: for)?|enter|say) (.+)$/i)) && (site = findSite(m[1])))
    return { intent: 'web_type', args: { id: site.id, text: tidy(m[2]) } };
  if ((m = s.match(/^(?:type|write|ask|enter) (.+) (?:in|into|on) ([a-z0-9 .+]+)$/i)) && !/ tab$/i.test(s) && (site = findSite(m[2])))
    return { intent: 'web_type', args: { id: site.id, text: tidy(m[1]) } };
  if ((m = s.match(/^ask (chat ?gpt|claude|gemini|perplexity|copilot|grok) (.+)$/i)) && (site = findSite(m[1]))) return { intent: 'web_type', args: { id: site.id, text: tidy(m[2]) } };
  if ((m = s.match(/^(?:search|look up|find)(?: on)? ([a-z0-9 .+]+?) for (.+)$/i)) && (site = findSite(m[1], 'search'))) return { intent: 'web_search', args: { id: site.id, query: tidy(m[2]) } };
  if ((m = s.match(/^(?:search|look up|find) (?:for )?(.+?) (?:on|in) ([a-z0-9 .+]+)$/i)) && (site = findSite(m[2], 'search'))) return { intent: 'web_search', args: { id: site.id, query: tidy(m[1]) } };
  if ((m = s.match(/^(?:open|launch|go to|pull up|bring up)(?: my| the)? (.+?)(?: app| website)?$/i)) && SITE_NAMES.has(m[1].toLowerCase()) && !/^(?:foodie|movie night|rhythm|eden|pilot|sovereign)$/i.test(m[1]))
    return { intent: 'open', args: { name: findSite(m[1]).name, url: findSite(m[1]).url } };
  return null;
}

/** Returns {intent, args} or null. */
export function ownIntent(s) {
  let m;
  if (/^(?:show|open|where (?:is|are))(?: me)?(?: my| the)? (?:outputs?|drafts?|email drafts?|saved (?:emails|drafts|work|stuff))\??$/i.test(s)) return { intent: 'navigate', args: { view: 'outputs' } };
  if (/^(?:show|open)(?: me)?(?: my| the| your)? (?:knowledge|brain)(?: map| base| page)?$|^(?:train|teach) (?:you|jarvis)$/i.test(s)) return { intent: 'navigate', args: { view: 'knowledge' } };
  if (/^(?:(?:how (?:do|can) i |help me )?(?:set ?up|install|download|get|add)(?: the)? (?:jarvis )?hands(?: extension)?)\??$/i.test(s)) return { intent: 'hands_setup', args: {} };
  if ((m = s.match(/^when (?:you hear|i say) ["“']?(.+?)["”']?,? i (?:mean|meant|am saying|'m saying) ["“']?(.+?)["”']?$/i))) return { intent: 'fix_word', args: { wrong: tidy(m[1]), right: tidy(m[2]) } };
  if ((m = s.match(/^(?:study|learn(?: from)?|read and remember|train (?:yourself )?on) ((?:https?:\/\/)?[\w-]+(?:\.[\w-]+)+(?:\/\S*)?)$/i))) return { intent: 'teach_url', args: { url: m[1] } };
  if ((m = s.match(/^(?:learn|study|teach yourself|add to your (?:knowledge|brain)|train on)(?: that| this)?[:,]? (.{12,})$/i)) && !/^(?:spanish|french|german|italian|chess|about|how to (?:speak|play))\b/i.test(m[1])) return { intent: 'teach', args: { text: tidy(m[1]) } };
  if ((m = s.match(/^what do you know about (?!me\b|my )(.+?)\??$/i))) return { intent: 'know_about', args: { topic: tidy(m[1]) } };
  return null;
}

/** Several steps on a website, a sign-in, or (once a window is open) a single "click" or "scroll". */
export function browseIntent(s) {
  if (/^(?:continue|carry on|keep going|i(?:'m| am) (?:logged|signed) in|done signing in)$/i.test(s)) return browse.waiting() ? { intent: 'browse_continue', args: {} } : null;
  const multi = /^(?:go to|open|visit|browse(?: to)?|navigate to|pull up) .+?(?:,| and then| then| and) (?:then )?(?:search|look up|look for|find|click|type|fill|scroll|log ?in|sign ?in|read|summari[sz]e|press|select|add)\b/i.test(s);
  const login = /^(?:log ?in|sign ?in)(?: ?to| into| on) /i.test(s);
  const inWindow = browse.active() && /^(?:scroll (?:down|up)|go back|click |tap |press enter|type |fill |read (?:it|this|the page)|summari[sz]e (?:this|the) page|open the first)/i.test(s);
  if (!multi && !login && !inWindow) return null;
  const steps = browse.plan(s);
  return steps ? { intent: 'browse', args: { steps } } : null;
}

export function smart(text) {
  const s = tidy(text).replace(/^(?:hey |ok |okay )/i, '');
  if (!s) return null;
  const own = ownIntent(s); if (own) return own;
  const drive = browseIntent(s); if (drive) return drive;
  const mail = mailIntent(s); if (mail) return mail;
  const web = webIntent(s); if (web && (web.intent === 'web_type' || (web.intent === 'web_new' && /^new /i.test(s)))) return web;
  const screen = screenIntent(s); if (screen) return screen;
  if (OTHER.test(s)) return null;
  return businessIntent(s) || foodIntent(s) || movieIntent(s) || musicIntent(s);
}

/** Weaker matches, tried only after the general rules (so "search my drive" still searches your Drive). */
export function fallback(text) {
  const w = webIntent(tidy(text));
  return w && w.intent !== 'web_type' ? w : null;
}
