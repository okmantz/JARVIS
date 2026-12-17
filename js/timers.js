// later() and cancel() work like setTimeout and clearTimeout, but stay on time in a hidden tab.
const jobs = new Map();
let worker = null, seq = 0;
try {
  if (globalThis.Worker && globalThis.document) {
    worker = new Worker(new URL('./timer-worker.js', import.meta.url));
    worker.onmessage = e => { const fn = jobs.get(e.data); jobs.delete(e.data); fn?.(); };
    // If the worker can't run, fall back to ordinary timers and don't lose what was waiting.
    worker.onerror = () => { worker = null; for (const fn of jobs.values()) setTimeout(fn, 500); jobs.clear(); };
  }
} catch { worker = null; }

export function later(fn, ms) {
  if (!worker) return setTimeout(fn, ms);
  const id = `w${++seq}`; jobs.set(id, fn); worker.postMessage({ id, ms }); return id;
}
export function cancel(id) {
  if (typeof id === 'string') { jobs.delete(id); worker?.postMessage({ id, cancel: true }); } else clearTimeout(id);
}
export function every(fn, ms) { const tick = () => { later(tick, ms); fn(); }; later(tick, ms); }
export const sleep = ms => new Promise(r => later(r, ms));
