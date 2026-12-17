// The floating JARVIS button on every page. The panel itself is an extension page in a frame, so the
// website underneath can't read what you say to Jarvis or what it says back.
(() => {
  if (window !== window.top || document.getElementById('jarvis-float')) return;
  const host = document.createElement('div'); host.id = 'jarvis-float';
  const root = host.attachShadow({ mode: 'closed' });
  root.innerHTML = `<style>
    :host{all:initial}
    button{position:fixed;right:18px;bottom:18px;width:58px;height:58px;border-radius:50%;border:1px solid #6fd6ff;cursor:grab;z-index:2147483647;touch-action:none;
      background:radial-gradient(circle,#fff 0 9%,#6fd6ff 20%,#14315c 46%,#050a16 70%);box-shadow:0 0 0 4px rgba(111,214,255,.16),0 0 26px rgba(111,214,255,.55)}
    iframe{position:fixed;right:18px;bottom:88px;width:340px;height:min(460px,70vh);border:1px solid rgba(111,214,255,.4);border-radius:18px;z-index:2147483647;background:#070b16;box-shadow:0 24px 60px rgba(0,0,0,.55);color-scheme:dark}
  </style><button aria-label="Talk to Jarvis" title="JARVIS (Alt+J)"></button>`;
  const button = root.querySelector('button');
  let frame = null, drag = null;
  function toggle() {
    if (frame) { frame.remove(); frame = null; return; }
    frame = document.createElement('iframe'); frame.title = 'JARVIS'; frame.src = chrome.runtime.getURL('panel.html'); root.append(frame);
  }
  button.addEventListener('pointerdown', e => { if (!e.isTrusted) return; drag = { y: e.clientY, from: parseFloat(button.style.bottom) || 18, moved: false }; button.setPointerCapture(e.pointerId); });
  button.addEventListener('pointermove', e => { if (!drag) return; const d = drag.y - e.clientY; if (Math.abs(d) > 6) drag.moved = true; if (drag.moved) button.style.bottom = `${Math.max(8, Math.min(innerHeight - 70, drag.from + d))}px`; });
  button.addEventListener('pointerup', e => { if (!e.isTrusted || !drag) return; const tap = !drag.moved; drag = null; if (tap) toggle(); });
  button.addEventListener('keydown', e => { if (e.isTrusted && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); toggle(); } });
  addEventListener('keydown', e => { if (e.isTrusted && e.altKey && e.code === 'KeyJ') { e.preventDefault(); toggle(); } });
  document.documentElement.append(host);
})();
