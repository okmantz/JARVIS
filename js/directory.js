// Everything you can hook up to JARVIS, with plain-English steps. Pure data.
const builtin = (card, how, ...steps) => ({ kind: 'built in', card, how, steps });
const HOOK = name => [`Make a free account at Zapier, Make, or IFTTT and add your ${name} account there.`,
  'Create an automation whose trigger is “Webhook” (“Catch hook” in Zapier) and whose action is what you want done.',
  'Copy the webhook address it gives you.', 'In JARVIS, open Connect, then Webhooks, paste it and give it a short name.', 'Say “trigger <that name>”.'];
const OPEN = name => [`Sign in to ${name} in this browser once.`, 'Tap “Add to my apps” here.', `Say “open ${name.toLowerCase()}”.`];
const DESKTOP = name => [`Install ${name} on your computer and sign in.`, 'Finish the computer and Tailscale steps under Setup.', `Say “open ${name.toLowerCase()} app”.`];

// name, category, address, extra
const open = (name, cat, url, search) => ({ name, cat, url, kind: 'open', how: 'Opens by voice; send data through a webhook if you need automation', steps: OPEN(name), search });
const hook = (name, cat, url) => ({ name, cat, url, kind: 'webhook', how: 'Connects through a webhook from Zapier, Make, or IFTTT', steps: HOOK(name) });
const desk = (name, cat, url) => ({ name, cat, url, kind: 'computer', how: 'Opens on your paired computer', steps: DESKTOP(name) });
const card = (name, cat, url, spec) => ({ name, cat, url, ...spec });

export const APPS_DIRECTORY = [
  card('Google (Calendar, Gmail, Drive, Sheets)', 'Work', 'https://console.cloud.google.com/apis/credentials', builtin('google', 'Sign in once with Google',
    'Open Google Cloud Console and create a project.', 'Enable the Calendar, Gmail, Drive and Sheets APIs.', 'Set up the consent screen and add your own email as a test user.', 'Create an OAuth client ID of type “Web application” and add this site’s address as an authorized JavaScript origin.', 'Paste the client ID into Connect, then Google, and tap Connect.')),
  card('Notion', 'Work', 'https://www.notion.so/profile/integrations', builtin('notion', 'Integration secret, relayed by your computer',
    'Create an internal integration at notion.so/profile/integrations.', 'Copy its secret.', 'In Notion, open a page, choose Connections and add your integration.', 'Paste the secret into Connect, then Notion.', 'Notion blocks browsers, so keep the computer companion running or set up the relay.')),
  card('Canva', 'Create', 'https://www.canva.com/developers/', builtin('canva', 'Access token, relayed by your computer', 'Create an integration in the Canva developer portal.', 'Generate an access token.', 'Start the computer companion.', 'Paste the token into Connect, then Canva.')),
  card('Todoist', 'Work', 'https://app.todoist.com/app/settings/integrations/developer', builtin('todoist', 'API token', 'Open Todoist settings, Integrations, Developer.', 'Copy the API token.', 'Paste it into Connect, then Todoist.')),
  card('GitHub', 'Build', 'https://github.com/settings/tokens', builtin('github', 'Fine-grained token', 'Create a fine-grained token on GitHub.', 'Give it access to the repositories you want, with Issues read and write.', 'Paste it into Connect, then GitHub.')),
  card('Slack', 'Message', 'https://api.slack.com/apps', builtin('slack', 'Incoming webhook', 'Create a Slack app and turn on Incoming Webhooks.', 'Add a webhook to the channel you want.', 'Paste the address into Connect, then Slack.')),
  card('Discord', 'Message', 'https://discord.com/app', builtin('discord', 'Channel webhook', 'In a channel’s settings, open Integrations, Webhooks.', 'Create a webhook and copy its address.', 'Paste it into Connect, then Discord.')),
  card('Telegram', 'Message', 'https://t.me/BotFather', builtin('telegram', 'Your own bot', 'Message @BotFather and send /newbot.', 'Copy the token.', 'Send your new bot any message.', 'Paste the token into Connect, then Telegram, and tap Find my chat.')),
  card('Ollama (free local AI)', 'AI', 'https://ollama.com/download', builtin('ai', 'Runs on your computer', 'Install Ollama.', 'Run: ollama pull llama3.2', 'Keep the computer companion running so your phone can use it too.')),
  card('Claude, ChatGPT, Gemini, OpenRouter', 'AI', 'https://console.anthropic.com/', builtin('ai', 'Your own API key', 'Create a key with the provider you prefer.', 'Paste it into Connect, then AI model.')),
  card('MCP servers', 'Build', 'https://modelcontextprotocol.io', builtin('mcp', 'Any service that publishes an MCP address', 'Find the service’s MCP server address.', 'Add it in Connect, then MCP servers.')),
  card('ntfy (phone notifications)', 'Alerts', 'https://ntfy.sh', builtin('ntfy', 'Free push notifications, no account', 'Install the ntfy app on your phone.', 'In JARVIS, open Connect, then ntfy, and tap “Make a private topic”.', 'In the ntfy app, subscribe to that exact topic.', 'Tap “Send a test”.')),
  card('Finnhub (stock quotes)', 'Money', 'https://finnhub.io/register', builtin('finnhub', 'Free API key', 'Sign up at finnhub.io.', 'Copy your API key.', 'Paste it into Connect, then Finnhub, and tap Test.')),
  card('Home Assistant (smart home)', 'Home', 'https://www.home-assistant.io', builtin('homeassistant', 'Lights, locks, plugs and scenes', 'In Home Assistant, open your profile, Security, and create a long-lived access token.', 'In configuration.yaml, under http, add this site to cors_allowed_origins and restart.', 'Paste the address and token into Connect, then Home Assistant.', 'Say “turn off the kitchen lights”.')),
  card('Trello', 'Work', 'https://trello.com/power-ups/admin', builtin('trello', 'API key and token', 'Create a Power-Up at trello.com/power-ups/admin and copy its API key.', 'Use the Token link next to the key to generate a token.', 'Paste both into Connect, then Trello, and choose a list.', 'Say “add call the carrier to Trello”.')),
  card('Linear', 'Work', 'https://linear.app/settings/account/security', builtin('linear', 'Personal API key', 'Create a personal API key in Linear settings.', 'Paste it into Connect, then Linear.', 'Say “create a Linear issue to fix the login bug”.')),
  card('Phone shortcuts (iPhone)', 'Phone', 'https://support.apple.com/guide/shortcuts/welcome/ios', { kind: 'phone', how: 'Runs any shortcut you have built', steps: ['Build a shortcut in the Shortcuts app and give it a short name.', 'Say “run my <name> shortcut” and tap the button.'] }),
  ...[['Gmail', 'https://mail.google.com'], ['Outlook', 'https://outlook.office.com'], ['Google Docs', 'https://docs.google.com'], ['Google Maps', 'https://maps.google.com'], ['Google Photos', 'https://photos.google.com'], ['Google Voice', 'https://voice.google.com'], ['Dropbox', 'https://www.dropbox.com'], ['OneDrive', 'https://onedrive.live.com'], ['iCloud', 'https://www.icloud.com']].map(([n, u]) => open(n, 'Work', u)),
  ...[['WhatsApp', 'https://web.whatsapp.com'], ['Messenger', 'https://www.messenger.com'], ['Instagram', 'https://www.instagram.com'], ['Facebook', 'https://www.facebook.com'], ['X', 'https://x.com'], ['LinkedIn', 'https://www.linkedin.com'], ['TikTok', 'https://www.tiktok.com'], ['Reddit', 'https://www.reddit.com'], ['YouTube', 'https://www.youtube.com']].map(([n, u]) => open(n, 'Social', u)),
  ...[['TradingView', 'https://www.tradingview.com'], ['Kalshi', 'https://kalshi.com'], ['Coinbase', 'https://www.coinbase.com'], ['Robinhood', 'https://robinhood.com'], ['PayPal', 'https://www.paypal.com'], ['Venmo', 'https://account.venmo.com'], ['QuickBooks', 'https://qbo.intuit.com']].map(([n, u]) => open(n, 'Money', u)),
  ...[['DAT load board', 'https://one.dat.com'], ['Truckstop', 'https://truckstop.com'], ['FMCSA SAFER', 'https://safer.fmcsa.dot.gov'], ['Highway', 'https://highway.com']].map(([n, u]) => open(n, 'Freight', u)),
  ...[['Netflix', 'https://www.netflix.com'], ['Hulu', 'https://www.hulu.com'], ['Disney Plus', 'https://www.disneyplus.com'], ['Prime Video', 'https://www.primevideo.com'], ['Spotify Web', 'https://open.spotify.com'], ['Audible', 'https://www.audible.com'], ['Twitch', 'https://www.twitch.tv']].map(([n, u]) => open(n, 'Entertainment', u)),
  ...[['Amazon', 'https://www.amazon.com'], ['Walmart', 'https://www.walmart.com'], ['Instacart', 'https://www.instacart.com'], ['DoorDash', 'https://www.doordash.com'], ['Uber', 'https://m.uber.com'], ['Airbnb', 'https://www.airbnb.com']].map(([n, u]) => open(n, 'Life', u)),
  ...[['Airtable', 'https://airtable.com'], ['Asana', 'https://app.asana.com'], ['ClickUp', 'https://app.clickup.com'], ['monday.com', 'https://monday.com'], ['Jira', 'https://www.atlassian.com/software/jira'], ['HubSpot', 'https://app.hubspot.com'], ['Salesforce', 'https://login.salesforce.com'], ['GoHighLevel', 'https://app.gohighlevel.com'], ['Calendly', 'https://calendly.com'], ['Mailchimp', 'https://mailchimp.com'], ['Shopify', 'https://admin.shopify.com'], ['Stripe', 'https://dashboard.stripe.com'], ['Typeform', 'https://www.typeform.com'], ['Evernote', 'https://www.evernote.com'], ['Microsoft Teams', 'https://teams.microsoft.com'], ['Google Sheets rows', 'https://sheets.google.com'], ['Philips Hue', 'https://account.meethue.com'], ['SmartThings', 'https://my.smartthings.com'], ['Fitbit', 'https://www.fitbit.com'], ['Buffer', 'https://buffer.com']].map(([n, u]) => hook(n, 'Automate', u)),
  ...[['Zoom', 'https://zoom.us/download'], ['Outlook desktop', 'https://outlook.com'], ['Excel', 'https://www.office.com'], ['Word', 'https://www.office.com'], ['Visual Studio Code', 'https://code.visualstudio.com'], ['MetaTrader 5', 'https://www.metatrader5.com'], ['NinjaTrader', 'https://ninjatrader.com'], ['OBS Studio', 'https://obsproject.com'], ['Steam', 'https://store.steampowered.com'], ['Photoshop', 'https://www.adobe.com/products/photoshop.html'], ['Blender', 'https://www.blender.org'], ['Obsidian', 'https://obsidian.md']].map(([n, u]) => desk(n, 'Computer', u)),
];
export const categories = () => [...new Set(APPS_DIRECTORY.map(a => a.cat))];
const fold = s => s.toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
export function searchApps(q) {
  const n = fold(q || '');
  if (!n) return APPS_DIRECTORY;
  return APPS_DIRECTORY.filter(a => n.split(' ').every(w => fold(`${a.name} ${a.cat} ${a.kind} ${a.how}`).includes(w)));
}
export function findApp(name) {
  const n = fold(name || '').replace(/^(?:the|my) /, '');
  if (n.length < 2) return null;
  return APPS_DIRECTORY.find(a => fold(a.name) === n) || APPS_DIRECTORY.find(a => fold(a.name).split(' ')[0] === n)
    || APPS_DIRECTORY.find(a => ` ${fold(a.name)} `.includes(` ${n} `)) || null;
}
