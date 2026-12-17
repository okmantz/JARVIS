// Jarvis's voices and chimes. A voice is a device voice plus a pitch and pace; every device has different voices installed.
export const VOICES = {
  butler:    { label: 'Butler', blurb: 'British, measured', lang: 'en-GB', prefer: ['Google UK English Male', 'Ryan', 'Daniel', 'Arthur', 'George'], pitch: .95, rate: 1 },
  commander: { label: 'Commander', blurb: 'Deep and direct', lang: 'en-US', prefer: ['Guy', 'Andrew', 'Christopher', 'Aaron', 'Fred', 'David', 'Alex'], pitch: .7, rate: .98 },
  nova:      { label: 'Nova', blurb: 'Bright American', lang: 'en-US', prefer: ['Google US English', 'Aria', 'Jenny', 'Samantha', 'Zira', 'Ava'], pitch: 1.08, rate: 1.04 },
  friday:    { label: 'Friday', blurb: 'British or Irish, warm', lang: 'en-IE', prefer: ['Moira', 'Emily', 'Google UK English Female', 'Libby', 'Sonia', 'Kate', 'Serena', 'Hazel'], pitch: 1.05, rate: 1 },
  calm:      { label: 'Calm', blurb: 'Slow and soft', lang: 'en-GB', prefer: ['Serena', 'Sonia', 'Samantha', 'Karen', 'Google UK English Female'], pitch: .92, rate: .86 },
  upbeat:    { label: 'Upbeat', blurb: 'Quick and lively', lang: 'en-US', prefer: ['Jenny', 'Samantha', 'Google US English', 'Ava'], pitch: 1.22, rate: 1.14 },
  outback:   { label: 'Outback', blurb: 'Australian', lang: 'en-AU', prefer: ['Lee', 'William', 'Karen', 'Natasha', 'Google Australian'], pitch: 1, rate: 1.02 },
  synth:     { label: 'Synth', blurb: 'Machine-like', lang: 'en-US', prefer: ['Zarvox', 'Fred', 'Google US English', 'David'], pitch: .35, rate: 1.06 },
};

/** The best installed voice for a preset: a preferred name, then the accent, then any English. */
export function matchVoice(all, preset) {
  const p = VOICES[preset] || VOICES.butler;
  return p.prefer.map(n => all.find(v => v.name.includes(n) && v.lang.startsWith('en'))).find(Boolean)
    || all.find(v => v.lang.replace('_', '-') === p.lang) || all.find(v => v.lang.startsWith('en')) || all[0];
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
