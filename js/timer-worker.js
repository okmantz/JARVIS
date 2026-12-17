// Timers that keep time while Jarvis is in a background tab. Browsers slow a hidden page's own timers
// (to once a minute after a while) but leave a worker's alone.
const timers = new Map();
onmessage = ({ data: { id, ms, cancel } }) => {
  if (cancel) { clearTimeout(timers.get(id)); timers.delete(id); return; }
  timers.set(id, setTimeout(() => { timers.delete(id); postMessage(id); }, ms));
};
