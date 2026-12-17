// Plain-English understanding for live data, folders, alerts, chess, languages, Bible study and setup.
// Pure text matching (no network, no DOM), checked before the older rules.
import { factQuestion } from './knowledge.js';

const t = s => (s || '').replace(/^[\s,"'“”]+|[\s,.!?"'“”]+$/g, '').trim();

const LEAGUE_WORDS = [
  [/\b(?:wnba|women'?s pro basketball)\b/, ['wnba']], [/\bwomen'?s (?:college basketball|ncaa)\b/, ['ncaaw']],
  [/\b(?:college (?:basketball|hoops)|ncaab|march madness|ncaa basketball)\b/, ['ncaab']], [/\b(?:nba)\b/, ['nba']],
  [/\b(?:basketball|hoops)\b/, ['nba', 'ncaab', 'wnba']],
  [/\b(?:college football|ncaaf|cfb|bowl games?)\b/, ['ncaaf']], [/\bnfl\b/, ['nfl']], [/\bfootball\b/, ['nfl', 'ncaaf']],
  [/\b(?:mlb|baseball)\b/, ['mlb']], [/\b(?:nhl|hockey)\b/, ['nhl']], [/\b(?:premier league|epl)\b/, ['epl']], [/\bmls\b/, ['mls']], [/\bla ?liga\b/, ['laliga']],
  [/\bchampions league\b/, ['ucl']], [/\bbundesliga\b/, ['bundesliga']], [/\bliga mx\b/, ['ligamx']], [/\bsoccer\b/, ['epl', 'mls', 'ucl', 'laliga']],
];
const NICKNAMES = {
  nba: 'hawks,celtics,nets,hornets,bulls,cavaliers,cavs,mavericks,mavs,nuggets,pistons,warriors,rockets,pacers,clippers,lakers,grizzlies,heat,bucks,timberwolves,wolves,pelicans,knicks,thunder,magic,76ers,sixers,suns,trail blazers,blazers,kings,spurs,raptors,jazz,wizards',
  nfl: 'falcons,ravens,bills,bears,bengals,browns,cowboys,broncos,lions,packers,texans,colts,jaguars,chiefs,raiders,chargers,rams,dolphins,vikings,patriots,saints,giants,jets,eagles,steelers,49ers,niners,seahawks,buccaneers,bucs,titans,commanders',
  mlb: 'braves,marlins,mets,phillies,nationals,cubs,reds,brewers,pirates,diamondbacks,rockies,dodgers,padres,orioles,red sox,yankees,rays,blue jays,white sox,guardians,tigers,royals,twins,astros,angels,athletics,mariners,texas rangers',
  nhl: 'bruins,sabres,red wings,canadiens,senators,lightning,maple leafs,leafs,hurricanes,blue jackets,devils,islanders,flyers,penguins,capitals,blackhawks,avalanche,dallas stars,predators,blues,canucks,golden knights,kraken,flames,oilers,sharks,ducks',
};
export function teamIn(s) {
  const hay = ` ${s.toLowerCase().replace(/[?.!,']/g, ' ')} `;
  for (const [league, list] of Object.entries(NICKNAMES)) for (const n of list.split(',')) if (hay.includes(` ${n} `)) return { league, team: n.replace(/^(?:texas|dallas) /, '') };
  return null;
}
const leaguesIn = s => LEAGUE_WORDS.find(([re]) => re.test(s))?.[1] || null;
const DAY = /\b(today|tonight|tomorrow|yesterday|last night|this weekend|the weekend|this week|next week|monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/;
export const dayWord = s => { const d = s.toLowerCase().match(DAY)?.[1]; return !d ? '' : d === 'tonight' ? 'today' : d === 'last night' ? 'yesterday' : d === 'the weekend' || d === 'this weekend' ? 'weekend' : d === 'this week' || d === 'next week' ? 'week' : d; };

export const BOOKS = 'genesis,exodus,leviticus,numbers,deuteronomy,joshua,judges,ruth,1 samuel,2 samuel,1 kings,2 kings,1 chronicles,2 chronicles,ezra,nehemiah,esther,job,psalms,psalm,proverbs,ecclesiastes,song of solomon,isaiah,jeremiah,lamentations,ezekiel,daniel,hosea,joel,amos,obadiah,jonah,micah,nahum,habakkuk,zephaniah,haggai,zechariah,malachi,matthew,mark,luke,john,acts,romans,1 corinthians,2 corinthians,galatians,ephesians,philippians,colossians,1 thessalonians,2 thessalonians,1 timothy,2 timothy,titus,philemon,hebrews,james,1 peter,2 peter,1 john,2 john,3 john,jude,revelation,revelations'.split(',');
const ordinals = s => s.replace(/\b(first|1st) (?=samuel|kings|chron|corin|thess|timothy|peter|john)/g, '1 ').replace(/\b(second|2nd) (?=samuel|kings|chron|corin|thess|timothy|peter|john)/g, '2 ').replace(/\b(third|3rd) (?=john)/g, '3 ');
const BOOK_RE = new RegExp(`^(?:the )?(?:book of |gospel of )?(${[...BOOKS].sort((a, b) => b.length - a.length).join('|')})(?: chapter)?(?: \\d{1,3}(?:(?::| verses? | )\\d{1,3}(?:(?:-| through | to )\\d{1,3})?)?)?$`);
export const isRef = s => BOOK_RE.test(ordinals(s.toLowerCase().trim()));

export const LANGUAGES = { spanish: 'es', french: 'fr', german: 'de', italian: 'it', polish: 'pl', russian: 'ru', chinese: 'zh', mandarin: 'zh', japanese: 'ja', korean: 'ko', arabic: 'ar', swahili: 'sw' };
const LANG = `(${Object.keys(LANGUAGES).join('|')})`;
const code = n => LANGUAGES[n.toLowerCase()];

const PIECE = 'king|queen|rook|bishop|knight|pawn|night';
export const MOVE_RE = new RegExp(`^(?:(?:move|play)\\s+)?(?:(?:${PIECE})(?:\\s+(?:on\\s+)?[a-h][1-8])?\\s+(?:to|takes|captures)\\s+(?:${PIECE}|[a-h] ?[1-8])(?:\\s+on\\s+[a-h][1-8])?|(?:${PIECE})\\s+[a-h] ?[1-8]|[a-h][1-8]\\s*(?:to|-)?\\s*[a-h][1-8]|castle(?:s)?(?: (?:king|queen) ?side| short| long)?|O-O(?:-O)?|[KQRBN][a-h1-8]?x?[a-h][1-8][+#]?|[a-h]x[a-h][1-8](?:=?[QRBN])?[+#]?|[a-h][1-8](?:=?[QRBN])?[+#]?)$`, 'i');

const COINS = { bitcoin: 'bitcoin', btc: 'bitcoin', ethereum: 'ethereum', eth: 'ethereum', solana: 'solana', sol: 'solana', dogecoin: 'dogecoin', doge: 'dogecoin', xrp: 'ripple', cardano: 'cardano', litecoin: 'litecoin' };
export const coinId = s => COINS[String(s).toLowerCase()] || '';
const num = s => { const m = String(s).replace(/[$,\s]/g, '').match(/^(\d+(?:\.\d+)?)(k|m)?$/i); return m ? +m[1] * ({ k: 1e3, m: 1e6 }[m[2]?.toLowerCase()] || 1) : NaN; };

const RULES = [
  /* ----- research folders ----- */
  ['folder_list', /^(?:show|list|open|what are)(?: me)?(?: all)?(?: of)? (?:my |the )?(?:research )?folders$/i],
  ['folder_new', /^(?:create|make|add|start|new)(?: me)?(?: a| an)?(?: new)?(?: research| docs?)? folder(?: (?:called|named|for|about|on))? (.+?)(?: (?:inside|under|in) (?:the |my )?(.+?)(?: folder)?)?$/i, m => ({ name: t(m[1]), parent: t(m[2]) })],
  ['folder_rename', /^rename (?:the |my )?(?:folder (.+?)|(.+?) folder) to (.+)$/i, m => ({ name: t(m[1] || m[2]), to: t(m[3]) })],
  ['folder_delete', /^(?:delete|remove|trash) (?:the |my )?(?:folder (.+)|(.+?) folder)$/i, m => ({ name: t(m[1] || m[2]) })],
  ['folder_open', /^(?:open|show(?: me)?|what'?s in) (?:the |my )?(.+?) (?:research )?folder$/i, m => ({ name: t(m[1]) })],
  ['folder_move', /^(?:move|file|put|add|save) (?:the |my )?(.+?) (?:in ?to|to|in|under) (?:the |my )?(.+?) folder$/i, m => ({ what: t(m[1]), folder: t(m[2]) })],
  ['folder_research', /^(?:research|look into|dig into) (.+?) (?:and (?:save|file|put) (?:it )?)?(?:in ?to|in|under) (?:the |my )?(.+?) folder$/i, m => ({ topic: t(m[1]), folder: t(m[2]) })],
  ['folder_sort', /^(?:organi[sz]e|sort|tidy|clean up) (?:all )?(?:of )?(?:my |the )?(?:research|folders)$/i],

  /* ----- alerts ----- */
  ['alerts_show', /^(?:show|list|open|check|read)(?: me)?(?: all)? (?:my )?(?:alerts|notifications)$|^(?:do i have )?(?:any )?(?:new )?notifications$/i],
  ['alert_delete', /^(?:delete|remove|cancel|turn off|stop) (?:the |my )?(.+?) alerts?$/i, m => ({ what: t(m[1]) })],
  ['alert_price', /^(?:alert|notify|tell|warn|ping|text)(?: me)? (?:when|if) (?:the price of )?(.+?) (?:is |goes |gets |drops |falls |rises |moves |hits )?(above|over|past|below|under|to|reaches|hits) (\$?[\d,.]+ ?[km]?)(?: dollars)?$/i,
    m => { const target = num(m[3]); const name = t(m[1]).replace(/^(?:the )?(?:stock )?/i, '').replace(/ (?:stock|price|shares)$/i, '');
      return Number.isFinite(target) && !/temperature|temp\b|weather|outside/i.test(name) ? { name, target, direction: /below|under/i.test(m[2]) ? 'below' : /above|over|past|rises/i.test(m[0]) ? 'above' : /drops|falls/i.test(m[0]) ? 'below' : 'above' } : null; }],
  ['alert_warning', /^(?:(?:alert|notify|warn|tell)(?: me)?(?: (?:of|about|if|when))?|turn on|set up|enable) (?:there(?:'s| is) )?(?:any )?severe weather(?: alerts?| warnings?)?(?: (?:in|for|near) (.+))?$/i, m => ({ city: t(m[1]) })],
  ['alert_weather', /^(?:alert|notify|warn|tell|ping)(?: me)? (?:when|if) (?:it(?:'s| is| will| is going to)? ?)?(?:going to |gonna )?(rain|snow)s?(?: tomorrow)?(?: in (.+))?$/i, m => ({ what: m[1].toLowerCase(), city: t(m[2]) })],
  ['alert_weather', /^(?:alert|notify|warn|tell|ping)(?: me)? (?:when|if) (?:the )?(?:temperature|temp|it)(?: is| gets| goes| drops| rises)? ?(above|over|below|under) (-?\d+)(?: degrees)?(?: (?:in) (.+))?$/i, m => ({ what: /below|under/i.test(m[1]) ? 'below' : 'above', value: +m[2], city: t(m[3]) })],
  ['alert_news', /^(?:alert|notify|tell|ping)(?: me)? (?:when(?:ever)? (?:there(?:'s| is) )?(?:any )?news (?:about|on|mentions?)|about news (?:about|on)|(?:of|about) any news (?:about|on)) (.+)$/i, m => ({ query: t(m[1]) })],
  ['alert_news', /^(?:watch|follow|track|monitor) (?:the )?news (?:about|on|for) (.+)$/i, m => ({ query: t(m[1]) })],
  ['alert_web', /^(?:watch|monitor) (https?:\/\/\S+|[\w-]+\.[a-z]{2,}\S*)(?: for changes)?$/i, m => ({ url: m[1] })],
  ['alert_briefing', /^(?:send|give|notify)(?: me)? (?:a |my )?(?:daily )?briefing (?:every ?day |daily |each (?:day|morning) )?at (\d{1,2})(?::(\d{2}))? ?([ap])?\.?m?\.?(?: every ?day| daily)?$/i,
    m => { let h = +m[1] % 24; if (m[3]?.toLowerCase() === 'p' && h < 12) h += 12; if (m[3]?.toLowerCase() === 'a' && h === 12) h = 0; return { time: `${String(h).padStart(2, '0')}:${m[2] || '00'}` }; }],
  ['alert_game', /^(?:alert|notify|tell|ping)(?: me)? (?:when|about) (?:the )?(.+?)(?: game)?(?: (?:starts?|begins?|is (?:on|over)|ends?|finishes|plays?|games))?$|^(?:turn on|set up|add) (?:game )?alerts? for (?:the )?(.+)$/i,
    m => { const hit = teamIn(m[1] || m[2]); return hit ? { ...hit } : null; }],

  /* ----- bible ----- */
  ['bible_votd', /^(?:(?:give me |show me |read me )?(?:the |a )?(?:verse of the day|daily verse|bible verse))$/i],
  ['bible_study', /^(?:(?:give|teach|lead|walk)(?: me)? )?(?:(?:a |today'?s |the |my )?(?:daily )?bible (?:study|lesson)|study the bible)(?: (?:on|about|for|of|through) (.+))?$/i, m => ({ topic: t(m[1]) })],
  ['bible_study', /^(?:study|teach me about|explain) (.+?) (?:in|from) the bible$/i, m => ({ topic: t(m[1]) })],
  ['bible_about', /^what (?:does|do) (?:the )?(?:bible|scripture) (?:say|teach) (?:about|on) (.+)$/i, m => ({ topic: t(m[1]) })],
  ['bible_search', /^(?:search|find in) (?:the )?(?:bible|scripture)(?: for)? (.+)$|^(?:find|search for) (?:the )?(?:bible )?verses? (?:about|on|with) (.+)$/i, m => ({ words: t(m[1] || m[2]) })],
  ['bible_xref', /^(?:(?:show|give)(?: me)? )?cross[- ]?references? (?:for|of|to) (.+)$/i, m => isRef(t(m[1])) ? { ref: ordinals(t(m[1]).toLowerCase()) } : null],
  ['bible_read', /^(?:(?:read|open|show|quote|recite)(?: me)?|what does) (.+?)(?: say)?(?: (?:in|from) (?:the )?(kjv|king james|asv|bsb))?$/i, m => isRef(t(m[1])) && (/\d/.test(m[1]) || /^(?:read|quote|recite)/i.test(m[0])) ? { ref: ordinals(t(m[1]).toLowerCase()), version: /king|kjv/i.test(m[2] || '') ? 'kjv' : (m[2] || '').toLowerCase() } : null],
  ['bible_read', /^([1-3]? ?[a-z]+(?: of solomon)? \d{1,3}:\d{1,3}(?:-\d{1,3})?)$/i, m => isRef(m[1]) ? { ref: m[1].toLowerCase() } : null],

  /* ----- chess ----- */
  ['chess_new', /^(?:(?:let'?s|i want to|can we) )?(?:play|start|new)(?: a)?(?: new)?(?: game of)? chess(?: game)?(?: (?:as|with) (white|black))?(?:.*?\b(easy|medium|hard|max|beginner|level [1-8])\b.*)?$/i, m => ({ side: (m[1] || 'white')[0].toLowerCase(), level: (m[2] || '').toLowerCase().replace('level ', '') })],
  ['chess_puzzle', /^(?:(?:give me|show me|let'?s do) )?(?:a |another |next )?(?:chess )?(?:puzzle|tactic)s?(?: on chess)?$/i],
  ['chess_analyze', /^(?:analy[sz]e|review|evaluate|check) (?:this |the |my )?(?:chess )?(position|game|board)$|^analy[sz]e (?:this )?(?:fen|pgn)[: ]\s*([\s\S]+)$|^(?:chess )?analysis$/i, m => ({ input: m[2] || '' })],
  ['chess_analyze', /^(?:analy[sz]e\s+)?((?:[pnbrqk1-8]+\/){7}[pnbrqk1-8]+ [wb] \S+ \S+(?: \d+ \d+)?)$/i, m => ({ input: m[1] })],
  ['chess_hint', /^(?:(?:give me )?(?:a )?hint|what(?:'s| is) the best move|best move|what should i play)$/i],
  ['chess_undo', /^(?:undo|take back)(?: (?:that |my |the )?(?:last )?move)$|^take ?back$/i],
  ['chess_opening', /^(?:teach|show|explain)(?: me)? (?:the )?(.+?) (?:opening|defen[cs]e|gambit)$|^(?:study|learn) (?:the )?(.+?) (?:opening|defen[cs]e|gambit)$/i, m => ({ name: t(m[1] || m[2]) })],
  ['chess_opening', /^(?:(?:study|learn|train|practice) chess|chess (?:lesson|study|openings?)|teach me chess)$/i, () => ({ name: '' })],
  ['chess_opening', /^(?:tell me about|what is|what's) (?:the )?(.+?(?:defen[cs]e|gambit|(?:chess )?opening))\??$|^(?:tell me about|what is|what's) the (ruy lopez|italian game|london system|caro[- ]kann)\??$/i, m => ({ name: t(m[1] || m[2]).replace(/ (?:chess )?opening$| defen[cs]e$| gambit$/i, '') })],
  ['chess_move', MOVE_RE, m => ({ move: m[0].replace(/^(?:move|play)\s+/i, '') })],

  /* ----- languages ----- */
  ['lang_say', new RegExp(`^(?:how (?:do|would) (?:you|i) say|how to say|say) ["'“]?(.+?)["'”]? in ${LANG}\\??$`, 'i'), m => ({ text: t(m[1]), lang: code(m[2]) })],
  ['lang_quiz', new RegExp(`^(?:quiz|test) me (?:in|on) ${LANG}(?: (.+))?$|^${LANG} (?:quiz|flashcards?)$`, 'i'), m => ({ lang: code(m[1] || m[3]), topic: t(m[2]) })],
  ['lang_talk', new RegExp(`^(?:(?:practice|have|start)(?: a)? )?(?:conversation|chat|speaking practice)(?: practice)? in ${LANG}$|^(?:practice (?:speaking )?|speak |talk to me in |role ?play in )${LANG}(?: with me)?$`, 'i'), m => ({ lang: code(m[1] || m[2]) })],
  ['lang_grammar', new RegExp(`^(?:(?:teach|explain)(?: me)? )?${LANG} grammar(?: (?:on|about|for) (.+))?$`, 'i'), m => ({ lang: code(m[1]), topic: t(m[2]) })],
  ['lang_lesson', new RegExp(`^(?:teach me(?: some)?|(?:i want to |help me )?learn|study) ${LANG}(?: (?:words )?(?:for|about) (.+))?$|^${LANG} lesson(?: (?:on|about) (.+))?$`, 'i'), m => ({ lang: code(m[1] || m[3]), topic: t(m[2] || m[4]) })],

  /* ----- weather ----- */
  ['warnings', /^(?:are there |is there |do we have |any )?(?:any )?(?:severe )?weather (?:alerts?|warnings?)(?: (?:in|for|near) (.+))?\??$/i, m => ({ city: t(m[1]) })],
  ['air', /^(?:what(?:'s| is)|how(?:'s| is))? ?(?:the )?air quality(?: (?:in|for|near) (.+?))?(?: today| right now)?\??$/i, m => ({ city: t(m[1]) })],
  ['weather', /^(?:(?:what(?:'s| is|s)?|how(?:'s| is)?|show(?: me)?|give me|check|tell me)\s+)?(?:(?:does|will|is) )?(?:the )?(?:(?:hourly|10[- ]day|week(?:ly|'s)?|tomorrow'?s|today'?s|weekend) )?(?:weather|forecast|temperature)\b(?!.*\b(?:alert|warning|news)s?\b)(.*)$/i, m => weatherArgs(m[0], m[1])],
  ['weather', /^(?:will it |is it (?:going to |gonna )?|do i need (?:an? )?|should i (?:bring|take|wear) (?:an? )?)(rain(?:ing)?|snow(?:ing)?|umbrella|jacket|coat|hot|cold|warm)\b(.*)$/i, m => ({ ...weatherArgs(m[0], m[2]), focus: /snow/i.test(m[1]) ? 'snow' : /rain|umbrella/i.test(m[1]) ? 'rain' : 'temp' })],
  ['weather', /^(?:how (?:hot|cold|warm) (?:is it|will it (?:be|get)))(.*)$/i, m => ({ ...weatherArgs(m[0], m[1]), focus: 'temp' })],

  /* ----- sports ----- */
  ['standings', /^(?:(?:show|what(?:'s| is| are))(?: me)? )?(?:the )?(.+?) (?:standings|rankings|table)$/i, m => leaguesIn(m[1].toLowerCase()) ? { league: leaguesIn(m[1].toLowerCase())[0] } : null],
  ['team', /^(?:(?:did|do|does|are|is|when (?:do|does|is|are)|what time (?:do|does|is|are)|who (?:do|does)|what(?:'s| is| was)|how did|how(?:'s| are)) )(?:the )?(.+?)$/i,
    m => { const hit = teamIn(m[1]); return hit && !/\bresearch\b/i.test(m[0]) && /\b(win|won|lose|lost|play|playing|game|score|doing)\b/i.test(m[0]) ? { ...hit, day: dayWord(m[0]) } : null; }],
  ['team', /^(?:the )?([a-z0-9 ]+?) (?:score|game|next game|schedule)$/i, m => { const hit = teamIn(m[1]); return hit ? { ...hit, day: '' } : null; }],
  ['games', /^.*\b(?:basketball|hoops|nba|wnba|ncaab|football|nfl|ncaaf|cfb|baseball|mlb|hockey|nhl|soccer|premier league|epl|mls|la ?liga|champions league|bundesliga|liga mx|march madness)\b.*\b(?:games?|playing|play|scores?|matches|schedule|tonight|today|tomorrow|yesterday|last night|on tv|results?)\b.*$|^(?:who(?:'s| is)?|what (?:teams|games))(?: are| is)? ?(?:playing|play|on)\b.*$|^(?:any )?(?:games|sports)(?: on)? (?:tonight|today|tomorrow)\??$|^(?:sports )?scores$/i,
    m => /\b(?:news|headline|alert|research|fantasy|movie|music|how to|rules?)\b/i.test(m[0]) || /^play /i.test(m[0]) ? null : { leagues: leaguesIn(m[0].toLowerCase()) || ['nba', 'nfl', 'mlb', 'nhl'], day: dayWord(m[0]) || 'today' }],

  /* ----- news ----- */
  ['news', /^(?:(?:what(?:'s| is|s)?|show(?: me)?|give me|read(?: me)?|get|tell me)(?: the)? )?(?:latest |today'?s |current |top |breaking )?(?:(world|us|u\.s\.|national|political|politics|election|business|economic|economy|tech|technology|science|health|sports?|freight|trucking|logistics|crypto|market|stock market) )?(?:news|headlines)(?: (?:about|on|for|regarding) (.+?))?(?: today| right now)?$/i,
    m => ({ topic: t(m[2]) || newsKey(m[1]) })],
  ['news', /^what(?:'s| is) (?:happening|going on|new)(?: (?:in|with|around) (.+?))?(?: today| right now)?\??$/i, m => ({ topic: m[1] ? newsKey(t(m[1])) || t(m[1]) : 'top' })],

  /* ----- money and government ----- */
  ['econ', /^(?:what(?:'s| is| are)|how(?:'s| is| are)|show(?: me)?|give me|tell me)? ?(?:the )?(?:current |latest )?(inflation|unemployment|jobless|mortgage|fed(?:eral)? funds?|interest|10[- ]year|treasury|gas|gasoline|diesel|gdp|oil)(?: rates?| numbers?| yield| prices?| growth)?(?: (?:right now|today|doing|looking))?\??$/i, m => ({ which: m[1].toLowerCase() })],
  ['econ', /^(?:how(?:'s| is| are) )?(?:the )?(?:us )?(?:economy|markets?|stock market|economic (?:data|numbers))(?: doing| looking| today)*\??$|^(?:economic|market) (?:update|summary|report)$/i, () => ({ which: '' })],
  ['debt', /^(?:what(?:'s| is) )?(?:the )?(?:us )?national debt\??$/i],
  ['quote', /^(?:(?:what(?:'s| is)|check|get|show(?: me)?) )?(?:the )?(?:stock (?:price|quote) (?:of|for) \$?([a-z.^=]{1,8})|\$?([a-z.^=]{1,6}) (?:stock|share) ?(?:price|quote)?)\??$/i, m => { const s = (m[1] || m[2]).toUpperCase(); return ['THE', 'A', 'MY', 'IN', 'OUR', 'GOOD', 'BEST', 'BUY'].includes(s) ? null : { symbol: s }; }],
  ['government', /^(?:(?:show|what are|any|latest)(?: me)? )?(?:the )?(?:latest |new |recent )?(executive orders?|federal (?:register|rules?|regulations?))(?: (?:about|on) (.+))?\??$|^what (?:has|did) the president sign(?:ed)?(?: today| lately| recently)?\??$/i, m => ({ orders: !/register|rule|regulation/i.test(m[1] || ''), term: t(m[2]) })],
  ['quakes', /^(?:(?:were there|any|show(?: me)?|latest|recent) )*(?:any )?earthquakes?(?: today| recently| lately)?\??$/i],
  ['holiday', /^(?:when(?:'s| is) )?(?:the )?next (?:public |federal |bank )?holiday\??$|^(?:upcoming )?holidays$/i],
  ['history', /^(?:what happened )?(?:on )?this day(?: in history)?\??$|^(?:today in history|what happened today in history)\??$/i],
  ['launches', /^(?:(?:when(?:'s| is) )?(?:the )?next |upcoming )(?:rocket |space ?x )?launch(?:es)?\??$/i],
  ['sources', /^(?:where (?:do|does) (?:you|your|jarvis) (?:get )?(?:your )?(?:info(?:rmation)?|data|news)(?: come from| from)?|(?:show )?(?:data |live )?sources|what (?:data )?sources do you (?:use|have)|what are your (?:data )?sources)\??$/i],

  /* ----- setup and connections ----- */
  ['setup', /^(?:(?:how do i |help me |walk me through (?:how to )?)?(?:set ?up|install|configure)(?: everything| jarvis| tailscale| (?:my )?(?:phone|computer))?|setup(?: guide| wizard)?|get(?:ting)? started)$|^walk me through .*(?:set ?up|tailscale|connect).*$/i, m => ({ topic: /tailscale|phone/i.test(m[0]) ? 'tailscale' : '' })],
  ['connect_app', /^(?:(?:how (?:do|can) i |help me )?(?:connect|link|hook up)(?: (?:you|jarvis) (?:to|with))?(?: to)?(?: my)?) (.+?)(?: account| app)?\??$/i, m => ({ name: t(m[1]) })],
  ['connect_app', /^(?:show|search|find|browse)(?: me)?(?: all)?(?: the)? (?:connections|integrations|connectors)(?: for (.+))?$/i, m => ({ name: t(m[1]) })],
  ['goto', /^(?:show|open|go to)(?: me)?(?: the| my)? (live(?: data| dashboard| screen)?|dashboard|chess ?board|language(?:s| screen| lessons)|bible(?: screen)?|setup(?: screen| page)?|connections(?: screen| page)?)$/i, m => ({ view: /live|dash/i.test(m[1]) ? 'live' : /chess/i.test(m[1]) ? 'chess' : /lang/i.test(m[1]) ? 'languages' : /bible/i.test(m[1]) ? 'bible' : /setup/i.test(m[1]) ? 'setup' : 'connect' })],
  ['pc_app', /^(?:open|launch|start|run) (?:the )?(.+?) app(?: on (?:my )?(?:computer|desktop|pc|mac))?$/i, m => /foodie|movie|rhythm|eden|pilot|sovereign|chess|lingua|language|bible|rstl/i.test(m[1]) ? null : { name: t(m[1]) }],
  ['smart_home', /^(?:turn|switch) (on|off) (?:the |my )?(.+)$|^(?:turn|switch) (?:the |my )?(.+?) (on|off)$/i, m => { const name = t(m[2] || m[3]); return /light|lamp|fan|plug|switch|heater|tv|scene|outlet|coffee/i.test(name) ? { name, on: (m[1] || m[4]).toLowerCase() === 'on' } : null; }],
  ['trello_add', /^(?:add|put|create) (?:a )?(?:card )?(.+?) (?:to|on|in) (?:my )?trello$/i, m => ({ title: t(m[1]) })],
  ['linear_add', /^(?:create|add|file|open) (?:a )?linear (?:issue|ticket)(?: to| for|:)? (.+)$/i, m => ({ title: t(m[1]) })],
  ['shortcut', /^run (?:my |the )?(?:phone )?shortcut (.+?)(?: with (.+))?$|^run (?:the |my )?(.+?) shortcut$/i, m => ({ name: t(m[1] || m[3]), input: t(m[2]) })],
];
function newsKey(w) {
  const s = (w || '').toLowerCase().replace(/^the /, '');
  if (!s) return 'top';
  if (/^(us|u\.s\.|national|america|the us|the united states|united states|the country)$/.test(s)) return 'us';
  if (/^(world|international|the world)$/.test(s)) return 'world';
  if (/^(politic|election|washington|congress|government)/.test(s)) return 'politics';
  if (/^(business|econom)/.test(s)) return 'business';
  if (/^(tech|ai$)/.test(s)) return s === 'ai' ? 'artificial intelligence' : 'tech';
  if (/^sport/.test(s)) return 'sports';
  if (/^(freight|truck|logistics)/.test(s)) return 'freight';
  if (/^crypto/.test(s)) return 'crypto';
  if (/^(market|stock)/.test(s)) return 'markets';
  return ['science', 'health'].includes(s) ? s : '';
}
function weatherArgs(all, tail = '') {
  const lower = all.toLowerCase();
  let city = t((tail || '').match(/\b(?:in|for|near|at) (?!the (?:morning|afternoon|evening))(.+?)(?= (?:today|tonight|tomorrow|this|next|on)\b|$)/i)?.[1]);
  city = city.replace(DAY, '').replace(/^(?:the )?(?:week(?:end)?|next few days|morning|afternoon|evening)$/i, '').trim();
  const day = /hourly|next few hours|this (?:morning|afternoon|evening)/.test(lower) ? 'hourly' : /10[- ]day|next (?:few|several) days|weekly|week's/.test(lower) ? 'week' : dayWord(lower) || 'today';
  return { city, day };
}

export function parseAsk(s) {
  for (const [intent, re, fn] of RULES) {
    const m = s.match(re);
    if (!m) continue;
    const args = fn ? fn(m) : {};
    if (args) return { intent, args };
  }
  if (factQuestion(s)) return { intent: 'fact', args: { topic: s.replace(/[?]+$/, '') } };
  return null;
}
