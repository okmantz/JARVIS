# J.A.R.V.I.S

A voice-driven personal assistant that runs as a static site. It works without AI; AI and app connections are optional upgrades.

**Updating:** upload the changed files over the old ones, keeping the folders, then reload the page twice (or close and reopen the installed app).

## Freight by voice

Jarvis works with [Freight Signal](https://github.com/okmantz/FREIGHT-SIGNAL) directly: both sites must be published from the same GitHub account, and you sign in to Freight Signal once in this browser.

**One-time setup** (desktop Chrome or Edge)

1. Install or reload JARVIS Hands (version 3.2.0) from Settings or `chrome://extensions`, and publish the updated FREIGHT-SIGNAL repo (voice commands need its JARVIS link), then reload its tab.
2. Open your load board and say "Jarvis, this is my load board".
3. Turn the wake word on and allow the microphone and notifications.

**Commands**

| Say | What happens |
|---|---|
| post Texas to California today | Finds the load on the board, reads it into Freight Signal, asks weight and rate, waits for "post it" |
| post Dallas TX to Fresno CA at 2400 weight 42000 | Same, without the questions |
| grab this load | Reads the load open in your other tab (or paste the details into the command box) |
| upload the csv to DAT, then it's up | Downloads the file and opens DAT; you upload it; Freight Signal is marked posted |
| download the csvs | Saves the DAT bulk-upload file |
| take down Texas to California | Covered or delete, then "take it off DAT" lists what to delete there; say "it's off" |
| set the rate on Texas to California to 2600 | Changes the rate; upload again to update DAT |
| what's on my freight board | Lists your loads |
| always post weight 42000 | Stops asking about weight |
| cancel | Drops the current question |

Freight commands are handled by rules in this app. Load details are not sent to an AI model.

**Listening from another tab:** with the wake word on, keep the Jarvis tab open (it can be in the background) on a computer. Phones stop the microphone when you leave the page. Chrome sends microphone audio to Google to transcribe it.

**DAT stays in your hands.** DAT's [terms](https://www.dat.com/terms-and-conditions-2026) forbid automated tools, including extensions, without written approval. JARVIS makes the file and opens DAT, but never reads, clicks or signs in there.

**Limits:** the load board steps read whatever is on those pages and have only been tested against stand-in pages. Check each load before saying "post it". Ask your IT department before using the extension on company systems.

**Anything on the board, by name.** Name a load by city, state or broker, or say “this load”:
change the California Nevada rate to 900 · move pickup to tomorrow at 10am · delete the Reno posting · undo · mark it covered at 950 · shuffle the postings · start carrier outreach · start auto rescue up to 1100 · find carriers in that area · download the CSV for Paul Dotolo’s board. Say “freight help” for more.

Loads from the desktop TQL Load Manager: copy the load details there, then say “post the load I copied”.

## The in-app browser

A separate browser on your computer that a connected AI drives to finish web tasks, shown live on the **Browser** screen.

1. Start the companion (`companion/start_windows.bat`, or `sh companion/start_mac_linux.sh`). The first run installs Playwright and its Chromium.
2. In JARVIS, pair under Computer, and connect an AI that can use tools (Claude, ChatGPT, or a tool-capable Ollama model). The built-in on-device model can't drive it.
3. Ask: "go to example.com and fill in the contact form". To sign in somewhere, JARVIS opens a form for the login, or add one on the Browser screen.

- Passwords go to your computer's password store (Windows Credential Manager, macOS Keychain). They are typed only on the exact address saved, and are never sent to the AI or to GitHub.
- It asks before anything that buys, sends, deletes, downloads or submits a form. It judges buttons by their wording, so watch it on anything that matters. **Stop JARVIS** halts it.
- Text on pages it visits goes to your AI provider. Don't point it at work systems unless your employer allows that.
- CAPTCHAs and texted codes are yours: tap and type on the Browser screen.
- DAT is blocked. To block more sites, add `"browser_blocked": ["example.com"]` to `~/.jarvis_companion.json`.
- `--show-browser` also shows its window on your desktop. Downloads land in `Downloads/JARVIS`.

## What's built in (no account, no key)
- **Start instantly.** A new visitor goes straight in. A password can be added later in Profile.
- **Library.** More than 8,800 facts in `data/knowledge/`, plus 500+ curated links in `data/links.json` (“where can I find …”).
- **Reference tables.** About 25,400 linked look-ups in `data/reference/` (world cities, states and provinces, airports, public holidays, country and phone codes, currencies, time zones, elements, physical constants, HTTP codes, Python, music theory, S&P 500 companies, languages, emoji, 3,100 terminal command how-tos for Linux, macOS and Windows, 2,600 free APIs, the 1,200 most used Python packages, IBA cocktails, and explainers on science, history, law, money, markets, business, freight, writing and languages that the notes did not cover). Each is fetched only when a question needs it, so the app stays fast on a phone, and each answer shows its source link.
- **Playbooks.** 106 step-by-step plans in `data/agent/playbooks.txt` for everyday jobs (“help me dispute a charge”, “I need to renew my passport”). Steps that spend money, send something or can't be undone are marked and wait for your OK; one tap adds the steps as tasks. With an AI connected, the AI gets the playbook as guidance instead.
- **Reasoning** (`js/reason.js`). Percentages, loans, savings, pay, margins, position size, travel and fuel, equations, logic, ordering, sequences, dates, comparisons and follow-ups, with the steps shown.
- **On-device AI** (Connect, AI brain, “Built into this device”). Qwen3 running in the browser with WebGPU. One download from Hugging Face, then offline. Ollama stays the default and this takes over when it can't be reached.
- **More lookups** (`js/sources.js`). Synonyms, rhymes, travel guides, VIN and recalls, nutrition, ZIP codes, TV shows, trivia, free books.
- **Knowledge web.** A zoomable map of everything JARVIS knows; what you teach it shows in gold.
- **Chess.** Eight levels, drag or tap, undo, hint, restart. Needs your CHESS-COACH app published beside JARVIS.

### Set once for every device
`config.json` can hold public settings such as `googleClientId`, `bridgeUrl` and `liveRepo`. Never put keys or passwords in it: the file is public.

## Put it online (GitHub Pages)
1. Upload everything in this zip to the **root** of `okmantz/JARVIS` (keep the folders). On github.com: *Add file → Upload files*, drag the contents in, commit.
2. *Settings → Pages → Deploy from a branch → `main` / `(root)`*.
3. Open `https://okmantz.github.io/JARVIS/`. On your phone use *Add to Home Screen*.

Hidden files (`.nojekyll`, `.gitignore`) may not come across in a drag and drop. The app works without them.

## Talk to it
Tap the core or the mic. Turn on **Wake word** to say "Jarvis, ..." hands-free (while the app is open). Say **help** for examples.

| Say | What happens |
|---|---|
| Research heat pumps | Key points and saved sources from Wikipedia, DuckDuckGo, OpenAlex, Hacker News, Stack Exchange and Open Library |
| Summarize <web address> / News about AI | Reads the page or headlines |
| Bitcoin price / 100 usd to eur / Translate hello to French | Live lookups |
| Remind me every weekday at 9am to check email | Repeating reminder |
| Plan my day / Undo | Time-blocks your tasks; reverses the last change |
| Track habit reading / Spent 12 on lunch / Save contact Ana 555-0100 | Trackers |
| Search YouTube for welding / Open Gmail / Directions to the airport | Opens it |
| Remind me to call Sam tomorrow at 3pm | Reminder |
| Schedule lunch with Ana Friday at noon | Event, with `.ics` and Google Calendar export |
| Add milk and eggs to my shopping list | Tasks |
| Create a table called Leads with columns name, phone, status | Table, with CSV export |
| Add row to Leads: Ana, 555-0100, warm | Adds a row |
| Write a proposal for the Q1 rollout | Document (Markdown, Word, PDF) |
| Good morning | Briefing |
| Set a timer for 10 minutes / Start a focus session | Timers |
| Remember that ... / What do you remember about ... | Memory |
| When I say work mode, open gmail and then open calendar | Routine |
| Lock my computer / On my computer, open spotify | Remote control |

Chain commands with "and then".

**Pop-ups:** browsers block new tabs opened by voice. Allow pop-ups for the site once; otherwise JARVIS shows a button to tap.

**Speech:** works in Chrome, Edge and Safari (not Firefox). Chrome sends audio to Google to transcribe it. On iPhone, if the mic does nothing in the Home Screen app, open the site in Safari.

## Floating widget
- **In Chrome or Edge on a computer:** tap the window icon (top right) or say "float". A mini JARVIS stays on top of your other windows. It needs the JARVIS tab to stay open.
- **Desktop orb, no tab needed:** download the repo and run `companion/start_widget.bat` (Windows) or `sh companion/start_widget.sh` (macOS/Linux). Drag the orb anywhere; click it to open a mini JARVIS window that starts listening. Right-click to close. To start it with Windows, put a shortcut to the `.bat` in the `shell:startup` folder. Linux needs `python3-tk`.
- **Phones:** websites can't draw over other apps. Use the *Talk* shortcut (press and hold the app icon on Android), or on iPhone make an "Open URL" Shortcut to `https://okmantz.github.io/JARVIS/?talk=1` and assign it to Back Tap or the Action button.

## Connect your apps
Open **Connect**. Each card has its own setup steps.

| App | What you need | Notes |
|---|---|---|
| Google (Calendar, Drive, Docs, Sheets, Gmail) | A free OAuth client ID from Google Cloud. Redirect URI: `https://okmantz.github.io/JARVIS/` | Sign-in lasts about an hour, then tap Reconnect |
| Notion | An integration secret, plus a relay | Relay = your paired computer, or deploy `worker/notion-relay.js` to Cloudflare |
| Canva | A Canva developer integration and the desktop companion | Redirect URL `http://127.0.0.1:8765/canva/callback`; add `"canva": {"client_id": "…", "client_secret": "…"}` to `~/.jarvis_companion.json`. Canva may require review before others can use an integration |
| Todoist, GitHub, Telegram | A token | |
| Slack, Discord | An incoming webhook address | Slack doesn't confirm delivery to a browser |
| Everything else | A Zapier, Make, n8n or Home Assistant webhook | "trigger <name> with <details>" |

## Connect AI (optional)
Connect → AI brain.

### Ollama (default)
1. Install from ollama.com, then `ollama pull <model>` (any chat model).
2. Allow the site to talk to it by setting `OLLAMA_ORIGINS=https://okmantz.github.io`, then restart Ollama.
   - Windows: `setx OLLAMA_ORIGINS https://okmantz.github.io`, quit Ollama from the tray, reopen.
   - macOS: `launchctl setenv OLLAMA_ORIGINS https://okmantz.github.io`, restart Ollama.
   - Linux: add `Environment="OLLAMA_ORIGINS=https://okmantz.github.io"` with `systemctl edit ollama`, restart.
3. Allow "local network access" if the browser asks. Safari can block this route; use the companion instead.

### Claude, ChatGPT, Gemini, OpenRouter, custom
Paste an API key, press *Test connection*, pick a model. API usage is billed separately from a Claude or ChatGPT subscription.

With AI on, JARVIS can use its own tools to carry out multi-step requests: search and read the web, manage your tasks and documents, and work with connected apps. It asks before it sends, posts or changes anything outside this device. Claude can also use Anthropic's web search (billed by Anthropic). Small local models may not support tools well.

## Remote control your desktop from your phone
GitHub Pages can't control a computer, so a small helper runs on it. Needs Python 3.10+.

1. Download this repo to the computer.
2. Windows: double-click `companion/start_windows.bat`. macOS/Linux: `sh companion/start_mac_linux.sh`.
3. Install [Tailscale](https://tailscale.com) on the computer and the phone, signed in to the same account.
4. On the computer run `tailscale serve --bg 8765` and note the `https://….ts.net` address.
5. On the phone open `https://….ts.net/#pair=YOUR_TOKEN` (the token is printed by the helper). Done: screen, control and your computer's Ollama all work from that page.

You can also stay on the GitHub Pages app and enter the address and token in the **Remote** tab.

No Tailscale? `--lan` lets you open `http://COMPUTER-IP:8765` on the same Wi-Fi. That is unencrypted (someone on the network could capture the token), and the mic won't work over plain HTTP.

Notes:
- macOS: grant the terminal *Screen Recording* and *Accessibility* permission.
- Linux: screen view and control need an X11 session (Wayland blocks both). Install `python3-tk` and `python3-dev` first.
- Screen view shows the primary monitor. The computer must be awake and logged in; it can't unlock a locked screen on Windows.
- `--view-only` disables control. `--new-token` unpairs every device.
- Add apps under `"apps"` in `~/.jarvis_companion.json`.
- Don't use `tailscale funnel` or port forwarding: that would put your desktop on the public internet.

## Security
Keys, the pairing token and your data stay in this browser, unencrypted. All `okmantz.github.io` sites share that storage (including your Google session and app tokens), so any script running on another of your Pages projects could read them. The `….ts.net` address has its own separate storage, which makes it the better place to keep the token.

## Limits
- Reminders, timers and alerts only fire while JARVIS is open. Use `.ics` for alerts from your phone's calendar.
- Data doesn't sync between devices (and the Pages and `.ts.net` addresses count as separate ones). Use Export / Import.
- Email goes out only after you confirm it (with Google connected); otherwise it opens a draft. Texts always open a draft.
- Always read the confirmation box: web pages and emails can contain text that tries to steer the AI.

## Develop
`python3 -m http.server` then `node --test tests/*.test.mjs` and `python3 -m unittest discover tests`.

## Add a skill
Add a pattern to `R` in `js/nlu.js` and a handler with the same name to `S` in `js/skills.js`.

---

## What's new in version 7: it works on its own, on any site, and remembers you

**Missions.** Ask for a whole job: *"Check my Google Calendar, find the project I'm working on in Notion, make a Canva presentation about it and email it to my team."* JARVIS writes a plan and asks once. After you approve it, it creates drafts, documents, pages and designs without stopping, and still asks before anything that sends, posts, deletes, pays or submits. It keeps results in a scratchpad between steps, works through up to 80 steps, and if it is interrupted say **"continue"** to pick the plan back up. Needs a cloud AI that can use tools (Claude, ChatGPT, Gemini, OpenRouter).

- **Presentations.** `create_presentation` builds a real .pptx in the browser (no libraries). With the desktop companion and Canva connected it is imported into Canva as an editable design; otherwise it is uploaded to Google Drive (opens in Slides); either way the file can be attached to an email.
- **Calendar and people.** Events now carry attendees, description, location and meeting link, and `find_contacts` turns "my team" into email addresses. Email takes several recipients, Cc and attachments.
- **Google bridge:** paste the new `google/JarvisBridge.gs` into your Apps Script and redeploy for attachments, attendees and uploads.

**Any website, the same way Freight Signal works.** Every page is read by one shared page agent (`extension/pageagent.js`) that names controls by their labels, tells repeated buttons apart by their row ("Edit" in the Boise load), sees pop-ups, dropdowns and shadow DOM, reads validation errors, and never reads or types into password or card fields. It runs in both browsers: JARVIS's own on your computer (saved logins, live view on the Browser screen) and your own Chrome (already signed in, through JARVIS Hands). It asks before anything that buys, sends, deletes, submits or downloads, and hands CAPTCHAs and texted codes to you.

- **Each site gets faster.** JARVIS keeps short notes per site and can save what worked as a **routine** ("save that as post-load"). Routines replay by label, not by position, take inputs (`{{city}}`), ask before risky steps, and stop with the page in view if something changed.
- **Teach by showing.** Say "watch me", do the job once in Chrome, say you're done. Passwords and card boxes are never recorded.
- **Your own apps.** Add `bridge-kit/jarvis-bridge.js` to any app you build and list its actions (about twenty lines, see the file). JARVIS finds your open apps and uses them. Anything marked `risky` asks first. Same-site only.
- DAT stays blocked everywhere (JARVIS, the companion and the extension).

**Memory that knows you.** `js/mind.js` sits on top of the permanent log:
- **Recall** ranks by relevance (BM25 plus embedding similarity), recency (45-day half-life) and importance (goals and decisions beat chatter), then removes near-duplicates.
- **Embeddings:** your local Ollama model (`nomic-embed-text`, `ollama pull nomic-embed-text`) when Ollama is your AI; otherwise a built-in hashed embedder that needs nothing and catches typos and near-words (it is not a language model). To use OpenAI or Gemini embeddings set `settings.embedder` to `openai` or `gemini`; that sends your memory text to that company, so it is never chosen automatically.
- **Graph:** people, projects and companies, and what connects them, built from the log. Ask *"what do you know about Sarah?"* (answered on this device).
- **Facts change.** "I moved to Denver" replaces "I live in Austin" and keeps it as history. A contradiction with no sign of change (a deadline that suddenly differs) is flagged, and JARVIS asks you which is right.
- **Conversation:** the agent now gets as much recent chat as fits a size budget plus a rolling summary, instead of the last 11 messages.

Settings with no screen yet (defaults work): `settings.browserDriver` (`auto`, `jarvis`, `mine`), `settings.embedder`, `settings.embedModel`, `settings.browserBlocked` (a list of sites JARVIS must never open).

**Updating.** Replace the changed files, **keep the whole repository together** (the companion reads `extension/pageagent.js`), and reload the Hands extension from `chrome://extensions` (it is now 4.0.0). Restart the companion.

**Not verified here:** live Canva import, Google/Notion calls, and real-world sites behind logins. The page agent, the companion's browser and the extension were tested against local pages in real Chrome.

## What's new in version 6

**Listening**
- Hands-free mode acts on "Jarvis ..." and on clear requests without the name. It waits through your pauses (Settings, Hands-free, choose how long).
- Common mishearings are fixed ("chesapeake" to ChatGPT). Teach your own: "when you hear X I mean Y", or list names under Settings.
- Different wordings reach the same skill ("what can I have for food?").

**Voices**: natural device voices are picked first. For the most lifelike, choose Studio voices in Settings (needs your OpenAI key and is billed to it).

**Knows more without AI**: built-in knowledge in `data/knowledge`, plus anything you teach it under Study, Knowledge (paste, upload, web page, or "learn that ..."). That page also maps what it knows.

**Research** reads several sources from several angles and saves a report. **"Create a business"** walks you through 11 steps and writes the plan, procedures, funnel, website and launch dates.

**New screens**: Calendar (month and week, alerts ahead of time), Library, Outputs (drafts, documents, research, websites), global events heatmap on Live, setup walkthrough and a ? help button.

**Browser control** (desktop, needs JARVIS Hands): "go to amazon and search for socks then click the first result". It asks before buying, sending or deleting, and never types passwords or card numbers. Download the extension inside the app under Setup. If you already installed it, download it again and reload it (version 3).

**Music** looks for the full recording before playing. Some songs only have a 30 second preview; a YouTube key in RHYTHM's settings helps.

After adding or removing files, update the list in `files.json` (the in-app downloads use it).

Knowledge files use `## Title | keywords | optional source link` then the text. A new table in `data/reference/` also needs a line in `REFERENCE` in `js/brain.js` saying which questions should open it. Playbooks use `# Goal | trigger words`, then `need:`, numbered steps (`1. ! step` means ask first), `done:` and an optional `url:`.

## What's new in version 5

**Start at Setup.** Open JARVIS, go to **Connect → Setup** (or say "set up"). Each step checks itself and says what is left.

| Say | You get |
|---|---|
| What basketball teams are playing tonight · when do the Lakers play · NFL standings | ESPN scoreboards and standings |
| What's the weather tomorrow · will it rain Friday · any weather warnings · air quality | Open-Meteo, plus US National Weather Service warnings |
| Business news · news about freight · inflation rate · national debt · bitcoin price | Live figures, each with its source |
| Why is the sky blue · who is the CEO of … | Wikidata, Wikipedia, DuckDuckGo, without AI |
| Create a folder called Trading/Prop firms · move that research to Trading · organize my research | Research folders (Library → Research) |
| Alert me when bitcoin goes above 100k · notify me when the Lakers game starts · watch news about tariffs · brief me every day at 7am | Alerts (Live → Alerts) |
| Let's play chess · e4 · give me a hint · analyze this pgn · chess puzzle | Study → Chess, using CHESS-COACH |
| Teach me Spanish · quiz me in German · practice conversation in Japanese · French grammar | Study → Languages, 11 languages |
| Bible study on John 3 · what does the Bible say about anxiety · read Romans 8 | Study → Bible, using RSTL |
| How do I connect Trello | Connections directory (90+ apps) |
| Open Photoshop on my computer · turn on the kitchen lights · add call the carrier to Trello | Paired computer, Home Assistant, Trello, Linear |

### Keep these published on GitHub Pages
`CHESS-COACH`, `RSTL` (both from the repo root) and `LINGUA` (`main`, `/docs`), in the same account as JARVIS.

### Live feed (recommended)
`.github/workflows/feeds.yml` collects headlines (BBC, NPR, FreightWaves and others) and FRED figures about every half hour into a `live-data` branch.
1. Make sure `.github/workflows/feeds.yml` exists in the repo. Drag and drop can skip hidden folders; if so use *Add file → Create new file*, type that path, and paste the file in.
2. *Actions* tab → enable workflows → **Live feeds** → *Run workflow*.
3. If publishing fails with a permission error: *Settings → Actions → General → Workflow permissions → Read and write*.

GitHub may run it late, pauses it after 60 days without activity, and the repo must be public for JARVIS to read the file.

### Desktop companion additions
- **Tailscale:** pair the computer, then press *Turn on for my devices* in Setup. It shows your private address and a QR code for the phone.
- **Open any installed app** by name.
- **Start at login:** add `--autostart` once (`--no-autostart` undoes it).
- Relays public data for sources a browser can't reach, and passes CHESS-COACH, RSTL and LINGUA through so they work on your `.ts.net` address.

Update the computer's copy too (download the repo again) to get these.

### What it can't do
- Without AI it looks facts up; it can't reason through any question you throw at it, and will say when it can't find an answer.
- Alerts are checked only while JARVIS is open on some device. ntfy delivers them to your phone, but something still has to be running.
- A web page can't control other apps on a phone. It can open links, run iPhone Shortcuts and use webhooks.
- ESPN, GDELT and similar are free public services that can change or rate-limit without notice.

---

## What's new in version 4

### Your six apps answer inside Jarvis, without AI
Jarvis uses the data and engines of FOODIE, Movie Night and RHYTHM and shows picture cards in the chat. **Keep those repos published on `okmantz.github.io`**; Jarvis loads them from there.

| Say | You get |
|---|---|
| What should I watch tonight · a scary 90s movie · movies like Inception · movies with Tom Hanks | Posters, match score, cast, trailer and streaming links, like and dislike |
| What should I make for dinner · make a meal plan for this week · how do I make chicken tikka masala | Photos, time, macros, cost, ingredients and steps; plans save to FOODIE |
| Play <song or artist> · pause · next | Plays in RHYTHM (30-second previews unless RHYTHM has a full source) |
| Create 3 businesses · create a business for <idea> | Plan, website, funnel and ad copy, with handoff to PILOT and SOVEREIGN. Without AI these are templated first drafts |
| Edit a video, or attach one with + | Opens it in EDEN |

### Screen
- **With JARVIS Hands (computer, Chrome or Edge):** asks "what's on my screen" about the page you were last on. It reads that page's text.
- **With Share my screen:** lasts until you stop sharing. Describing what is in the picture needs an AI model that can see.
- **Phones:** browsers don't allow either. Attach a screenshot with + (needs AI).

### Floating Jarvis on every website
Reinstall JARVIS Hands: `chrome://extensions` → Developer mode → remove the old one → **Load unpacked** → the `extension` folder. A round button appears on web pages (drag it up or down, or press Alt+J). It talks to the Jarvis tab and opens one if needed. It can't appear on browser settings pages, the Web Store, other desktop programs or phones.

### Always listening
The first quiz asks. Change it under Settings → Listening. It works while a Jarvis page is open (another tab is usually fine); no website can listen after it is closed.

### Email
Gmail only, through Connect → Google, or `google/JarvisBridge.gs` for checks every 5 minutes. New mail appears as cards with draft buttons. Nothing is sent until you confirm.

### Voices and looks
Settings has a live preview, eight voice styles (built from the voices on your device), pitch and speed, chimes, seven 3D core designs (drag to rotate; Stark is the default), colours and background patterns (Clean is the default).

### Learning
It remembers likes and dislikes, what you usually do next, and the wording you pick when it misunderstands. It does not rewrite its own code.

---

## What's new in version 3

### Accounts, profile and looks
Sign up with a username, email and password, answer three questions, and Jarvis tailors its suggestions. Save the recovery code. Accounts are **local to each device**: there is no server and no sync, and the password locks the app without encrypting the stored data. The first account created on a device adopts the data already there. Change picture, colours and the orb under Profile and Settings. Drag or swipe the orb to spin it.

### Your other apps
FOODIE, Movie Night, RHYTHM, EDEN and PILOT open inside Jarvis. This works because they are published on the same site (`okmantz.github.io`), so **keep them published**. Say “make a meal plan”, “what should we watch”, “play Fleetwood Mac”, or “create a business for …” then “send it to PILOT”. PILOT asks you to sign in once. SOVEREIGN runs on your computer; missions go through the companion (`python3 companion/jarvis_companion.py`, then pair in the Remote tab).

### Permanent memory
Commands, decisions, trades, leads and meals are kept in an append-only log. More → Memory: search, export as JSON lines, or (desktop Chrome/Edge) choose a folder to mirror it to disk. Browsers can still clear site data, so choose a folder or export.

Try `log trade: long NQ at open because trend day` and `what did I decide about NQ`.

### Autopilot
`every weekday at 8am run good morning`. Jobs run while Jarvis is open and catch up at next open. Anything that needs a yes waits under Autopilot.

### Email, Calendar and Drive around the clock
Follow the steps at the top of `google/JarvisBridge.gs` (about 3 minutes). The script runs in your Google account every 5 minutes. Without an API key in its script properties it labels mail that needs a reply; with one it also writes drafts. It never sends on its own.

### JARVIS Hands (control other tabs)
Desktop Chrome or Edge: `chrome://extensions` → Developer mode → Load unpacked → the `extension` folder. Then `list tabs`, `switch to the gmail tab`, `type Thanks, on my way in the whatsapp tab`. It asks before clicking or typing, never fills password or card fields, and only answers the Jarvis page. The extension can read the pages you ask it to, so only load it from your own copy. If you host Jarvis at another address, edit `ALLOWED` in `extension/background.js` and `matches` in `extension/manifest.json`.

Phones don't allow tab control. There, Jarvis opens your apps with the text filled in (`tweet: …`, `whatsapp: …`).

## Reference data credits

The files in `data/reference/` are built from open data: OurAirports (public domain), [GeoNames](https://www.geonames.org) ([CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)), [mledoze/countries](https://github.com/mledoze/countries) ([ODbL](https://opendatacommons.org/licenses/odbl/1-0/)), the IANA time zone database, datasets/currency-codes, datasets/language-codes, datasets/s-and-p-500-companies, CODATA (via SciPy), python-holidays (MIT), the emoji package (BSD), [tldr-pages](https://github.com/tldr-pages/tldr) ([CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)), [public-apis](https://github.com/public-apis/public-apis) (MIT), package summaries from [PyPI](https://pypi.org) with the download ranking from [hugovk/top-pypi-packages](https://github.com/hugovk/top-pypi-packages), and the IBA official cocktail list via [teijo/iba-cocktails](https://github.com/teijo/iba-cocktails). The data was reformatted into short text entries. The explainers in `explainers.txt` were written for Jarvis and link to a source for each topic.
