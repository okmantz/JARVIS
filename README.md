# J.A.R.V.I.S

A voice-driven personal assistant that runs as a static site. It works without AI; AI is an optional upgrade.

## Put it online (GitHub Pages)
1. Upload everything in this zip to the **root** of `okmantz/JARVIS` (keep the folders). On github.com: *Add file → Upload files*, drag the contents in, commit.
2. *Settings → Pages → Deploy from a branch → `main` / `(root)`*.
3. Open `https://okmantz.github.io/JARVIS/`. On your phone use *Add to Home Screen*.

Hidden files (`.nojekyll`, `.gitignore`) may not come across in a drag and drop. The app works without them.

## Talk to it
Tap the core or the mic. Turn on **Wake word** to say "Jarvis, ..." hands-free (only while the app is open and on screen). Say **help** for examples.

| Say | What happens |
|---|---|
| Do research on heat pumps | Opens Google, saves sources from Wikipedia, OpenAlex and Hacker News |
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

## Connect AI (optional)
Settings → AI brain.

### Ollama (default)
1. Install from ollama.com, then `ollama pull <model>` (any chat model).
2. Allow the site to talk to it by setting `OLLAMA_ORIGINS=https://okmantz.github.io`, then restart Ollama.
   - Windows: `setx OLLAMA_ORIGINS https://okmantz.github.io`, quit Ollama from the tray, reopen.
   - macOS: `launchctl setenv OLLAMA_ORIGINS https://okmantz.github.io`, restart Ollama.
   - Linux: add `Environment="OLLAMA_ORIGINS=https://okmantz.github.io"` with `systemctl edit ollama`, restart.
3. Allow "local network access" if the browser asks. Safari can block this route; use the companion instead.

### Claude, ChatGPT, Gemini, OpenRouter, custom
Paste an API key, press *Test connection*, pick a model. API usage is billed separately from a Claude or ChatGPT subscription.

With AI on: free-form conversation, research briefs, drafted documents, and understanding of loosely worded commands. Anything risky the AI proposes (such as controlling your computer) asks you first.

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
Keys, the pairing token and your data stay in this browser, unencrypted. All `okmantz.github.io` sites share that storage, so any script running on another of your Pages projects could read them. The `….ts.net` address has its own separate storage, which makes it the better place to keep the token.

## Limits
- Reminders and timers only alert while JARVIS is open. Use `.ics` for alerts from your phone's calendar.
- Data doesn't sync between devices (and the Pages and `.ts.net` addresses count as separate ones). Use Export / Import.
- Sending email or texts opens a draft; you press send.

## Develop
`python3 -m http.server` then `node --test tests/*.test.mjs` and `python3 -m unittest discover tests`.

## Add a skill
Add a pattern to `R` in `js/nlu.js` and a handler with the same name to `S` in `js/skills.js`.
