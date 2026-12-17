// A real language model that runs on this device (WebGPU). No account, no key, nothing sent anywhere.
// The model is downloaded once from Hugging Face and then kept by the browser.
import { state, save } from './store.js';

export const MODELS = {
  'Qwen3-0.6B-q4f16_1-MLC': { name: 'Light', size: 'about 400 MB', blurb: 'Phones and older laptops' },
  'Qwen3-1.7B-q4f16_1-MLC': { name: 'Balanced', size: 'about 1 GB', blurb: 'Most computers and recent phones' },
  'Qwen3-4B-q4f16_1-MLC': { name: 'Strong', size: 'about 2.3 GB', blurb: 'Best reasoning; needs a good graphics chip' },
};
export const supported = () => !!globalThis.navigator?.gpu;
export const suggested = () => (globalThis.matchMedia?.('(pointer: coarse)').matches || (navigator.deviceMemory || 8) < 6) ? 'Qwen3-0.6B-q4f16_1-MLC' : 'Qwen3-1.7B-q4f16_1-MLC';
export const ready = () => supported() && !!state.settings.localReady;
export const progress = { busy: false, text: '', fraction: 0, error: '' };

let engine = null, loaded = '', loading = null, worker = null;
const watchers = new Set();
export const watch = fn => { watchers.add(fn); return () => watchers.delete(fn); };
const tell = patch => { Object.assign(progress, patch); watchers.forEach(f => f(progress)); };

/** Downloads (first time) and starts the model. Safe to call repeatedly. */
export function load(id = state.settings.models.local || suggested()) {
  if (engine && loaded === id) return Promise.resolve(engine);
  if (loading) return loading;
  loading = (async () => {
    if (!supported()) throw new Error('This browser can’t run a model on the device. Use a recent Chrome or Edge, or Safari 26 or newer.');
    const gpu = await navigator.gpu.requestAdapter();
    if (!gpu) throw new Error('No usable graphics chip was found for on-device AI.');
    tell({ busy: true, text: 'Starting…', fraction: 0, error: '' });
    const { CreateWebWorkerMLCEngine } = await import('../vendor/web-llm.js');
    if (engine) { await engine.unload().catch(() => {}); worker?.terminate(); engine = null; }
    worker = new Worker(new URL('./llm-worker.js', import.meta.url), { type: 'module' });
    engine = await CreateWebWorkerMLCEngine(worker, id, { initProgressCallback: p => tell({ text: p.text, fraction: p.progress || 0 }) });
    loaded = id;
    state.settings.models.local = id; state.settings.localReady = true; save(true);
    navigator.storage?.persist?.().catch(() => {});
    tell({ busy: false, text: 'Ready', fraction: 1 });
    return engine;
  })().catch(e => { worker?.terminate(); engine = null; loaded = ''; tell({ busy: false, error: e.message, text: '' }); throw e; }).finally(() => { loading = null; });
  return loading;
}

/** Longer or multi-step questions are worth the model's slower step-by-step mode. */
export const needsThought = text => /\b(why|how (?:should|would|could|can|do)|explain|compare|plan|decide|should i|pros and cons|step by step|figure out|analy[sz]e|strategy|solve|calculate)\b/i.test(text) || String(text).split(/\s+/).length > 25;
const visible = t => t.replace(/<think>[\s\S]*?(<\/think>|$)/g, '').trim();

export async function chat(messages, { system = '', onText, signal } = {}) {
  const e = await load();
  const last = messages.at(-1)?.content || '';
  const think = state.settings.think !== false && needsThought(last);
  // The model's window is small, so only the recent turns go in.
  const recent = messages.slice(-6).map(m => ({ role: m.role, content: String(m.content).slice(0, 1500) }));
  while (recent.length && recent[0].role !== 'user') recent.shift();
  const stream = await e.chat.completions.create({
    messages: [{ role: 'system', content: system.slice(0, 5000) }, ...recent], stream: true,
    temperature: .6, top_p: .9, max_tokens: think ? 1400 : 600, extra_body: { enable_thinking: think },
  });
  let raw = '';
  const stop = () => e.interruptGenerate();
  signal?.addEventListener('abort', stop, { once: true });
  const timer = setTimeout(stop, 150000); // never hold the conversation hostage
  try {
    for await (const chunk of stream) {
      raw += chunk.choices[0]?.delta?.content || '';
      const shown = visible(raw);
      onText?.(shown || (think ? 'Thinking it through…' : ''));
    }
  } finally { clearTimeout(timer); signal?.removeEventListener('abort', stop); }
  return visible(raw) || 'I thought about that for too long. Ask me in a shorter way.';
}
