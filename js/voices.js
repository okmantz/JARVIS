// Jarvis's voices and chimes. A voice is a device voice plus a pitch and pace; every device has different voices installed.
import { getSecret } from './store.js';
export const VOICES = {
  butler:    { label: 'Butler', blurb: 'British, measured', lang: 'en-GB', male: true, cloud: 'fable', prefer: ['Ryan', 'Thomas', 'Google UK English Male', 'Daniel', 'Arthur', 'Oliver', 'George'], pitch: .98, rate: .99 },
  commander: { label: 'Commander', blurb: 'Deep and direct', lang: 'en-US', male: true, cloud: 'onyx', prefer: ['Andrew', 'Guy', 'Christopher', 'Eric', 'Evan', 'Nathan', 'Aaron', 'Alex', 'David'], pitch: .9, rate: .98 },
  nova:      { label: 'Nova', blurb: 'Bright American', lang: 'en-US', cloud: 'nova', prefer: ['Ava', 'Aria', 'Jenny', 'Google US English', 'Allison', 'Samantha', 'Zira'], pitch: 1.02, rate: 1.03 },
  friday:    { label: 'Friday', blurb: 'British or Irish, warm', lang: 'en-IE', cloud: 'shimmer', prefer: ['Emily', 'Sonia', 'Libby', 'Moira', 'Google UK English Female', 'Kate', 'Serena', 'Hazel'], pitch: 1.02, rate: 1 },
  calm:      { label: 'Calm', blurb: 'Slow and soft', lang: 'en-GB', cloud: 'shimmer', prefer: ['Michelle', 'Emma', 'Serena', 'Sonia', 'Samantha', 'Karen'], pitch: .97, rate: .9 },
  upbeat:    { label: 'Upbeat', blurb: 'Quick and lively', lang: 'en-US', cloud: 'nova', prefer: ['Emma', 'Jenny', 'Ava', 'Zoe', 'Samantha', 'Google US English'], pitch: 1.07, rate: 1.1 },
  outback:   { label: 'Outback', blurb: 'Australian', lang: 'en-AU', male: true, cloud: 'echo', prefer: ['William', 'Lee', 'Natasha', 'Karen', 'Google Australian'], pitch: 1, rate: 1.01 },
  synth:     { label: 'Synth', blurb: 'Smooth and neutral', lang: 'en-US', cloud: 'alloy', prefer: ['Brian', 'Steffan', 'Roger', 'Siri', 'Google US English', 'Alex'], pitch: .93, rate: 1.04 },
};

const NOVELTY = /zarvox|trinoids|cellos|bells|boing|bubbles|bahh|deranged|hysterical|pipe organ|whisper|wobble|albert|bad news|good news|jester|organ|superstar|grandma|grandpa|rocko|shelley|sandy|flo |eddy|reed|junior|ralph|kathy|fred/i;
/** How human a device voice is likely to sound, judged from its name. */
export function naturalness(v) {
  const n = `${v.name} ${v.voiceURI || ''}`;
  if (NOVELTY.test(n)) return -10;
  let s = 0;
  if (/natural|neural/i.test(n)) s += 8;
  if (/premium/i.test(n)) s += 7;
  if (/enhanced/i.test(n)) s += 5;
  if (/siri/i.test(n)) s += 5;
  if (/online/i.test(n)) s += 2;
  if (/^google/i.test(v.name)) s += 3;
  if (/compact|espeak|eloquence/i.test(n)) s -= 4;
  if (/desktop/i.test(n)) s -= 1;
  return s;
}

/** The best installed voice for a preset: how natural it is first, then the preferred name and accent. */
export function matchVoice(all, preset, lang) {
  const p = preset === null ? { prefer: [], lang } : VOICES[preset] || VOICES.butler;
  const english = preset === null ? all : all.filter(v => v.lang.startsWith('en'));
  const score = v => {
    const i = p.prefer.findIndex(n => v.name.includes(n));
    const accent = v.lang.replace('_', '-') === p.lang;
    return naturalness(v) * 2 + (i < 0 ? 0 : 8 - i * .5) + (accent ? 5 : 0);
  };
  return [...(english.length ? english : all)].sort((a, b) => score(b) - score(a))[0];
}
export const hasNaturalVoice = all => all.some(v => v.lang.startsWith('en') && naturalness(v) >= 3);

/** Turns written text into something that reads well aloud. */
export function speakable(text) {
  return String(text || '')
    .replace(/https?:\/\/\S+/g, 'link').replace(/\[(\d+)\]/g, '').replace(/[*_#`>|~]/g, '')
    .replace(/\p{Extended_Pictographic}/gu, '')
    .replace(/°\s?F\b/g, ' degrees').replace(/°\s?C\b/g, ' degrees celsius').replace(/°/g, ' degrees')
    .replace(/\be\.g\./gi, 'for example').replace(/\bi\.e\./gi, 'that is').replace(/\betc\./gi, 'and so on').replace(/\bvs\.?(?=\s)/gi, 'versus')
    .replace(/\bmph\b/g, 'miles per hour').replace(/\bkm\/h\b/g, 'kilometres per hour')
    .replace(/(\d)\s?[–—]\s?(\d)/g, '$1 to $2').replace(/\s[–—·]\s/g, ', ').replace(/·/g, ',')
    .replace(/ \((?:Open-Meteo|ESPN|source)[^)]*\)/gi, '')
    .replace(/\n+/g, '. ').replace(/\.\s*\./g, '.').replace(/\s+/g, ' ').trim();
}
/** Sentences grouped into breaths: long utterances get cut off, very short ones sound choppy. */
export function chunk(text, max = 220) {
  const out = [];
  for (const s of text.match(/[^.!?]+(?:[.!?]+(?=\s|$)|[.!?]+|$)\s*/g) || [text]) {
    for (const part of s.length > max ? s.match(new RegExp(`.{1,${max}}(?:[,;:]\\s|\\s|$)`, 'g')) || [s] : [s]) {
      if (out.length && out[out.length - 1].length + part.length <= max) out[out.length - 1] += part; else out.push(part);
    }
  }
  return out.map(x => x.trim()).filter(Boolean);
}

/** Studio voices: OpenAI's speech service, using the key saved under Connections. */
export async function cloudVoice(text, preset, rate = 1) {
  const key = getSecret('openai');
  if (!key) throw new Error('add an OpenAI key under Connections');
  const res = await fetch('https://api.openai.com/v1/audio/speech', {
    method: 'POST', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: 'tts-1-hd', voice: VOICES[preset]?.cloud || 'fable', input: text.slice(0, 4000), speed: Math.min(1.4, Math.max(.75, rate || 1)) }),
  });
  if (!res.ok) throw new Error(res.status === 401 ? 'the key was rejected' : `error ${res.status}`);
  return URL.createObjectURL(await res.blob());
}

export const CHIMES = { arc: { label: 'Arc', notes: [660, 990], type: 'sine' }, glass: { label: 'Glass', notes: [1320, 1760, 2640], type: 'triangle' }, digital: { label: 'Digital', notes: [440, 440, 880], type: 'square' }, deep: { label: 'Deep', notes: [196, 294], type: 'sine' }, off: { label: 'Silent', notes: [] } };
let audio;
export function chime(id = 'arc') {
  const c = CHIMES[id] || CHIMES.arc;
  if (!c.notes.length) return;
  try {
    audio ||= new AudioContext(); audio.resume?.();
    c.notes.forEach((f, i) => {
      const o = audio.createOscillator(), g = audio.createGain(), at = audio.currentTime + i * .09;
      o.type = c.type; o.frequency.value = f; o.connect(g).connect(audio.destination);
      g.gain.setValueAtTime(c.type === 'square' ? .04 : .11, at); g.gain.exponentialRampToValueAtTime(.001, at + .22); o.start(at); o.stop(at + .23);
    });
  } catch { /* audio unavailable */ }
}
