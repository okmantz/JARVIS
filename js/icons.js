// Small inline icon set (stroke icons on a 24px grid).
const P = {
  apps: '<rect x="4" y="4" width="6.5" height="6.5" rx="1.8"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.8"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.8"/><circle cx="16.75" cy="16.75" r="3.4"/>',
  home: '<circle cx="12" cy="12" r="3.5"/><path d="M12 3a9 9 0 0 1 9 9M12 21a9 9 0 0 1-9-9"/>',
  plan: '<rect x="3.5" y="5" width="17" height="15.5" rx="3.5"/><path d="M3.5 10h17M8 3v4M16 3v4M8.5 15l2.2 2 4.8-4"/>',
  library: '<path d="M4 5.5A2.5 2.5 0 0 1 6.500 3H19v15H6.500A2.500 2.500 0 0 0 4 20.500Zm0 15A2.500 2.500 0 0 0 6.500 23H19v-5M8 7.500h7"/>',
  connect: '<path d="M9 7V3M15 7V3M6.500 7h11v4a5.500 5.500 0 0 1-11 0ZM12 16.500V21"/>',
  remote: '<rect x="3" y="4" width="18" height="12.5" rx="2.5"/><path d="M9 20.500h6M12 16.500v4"/>',
  settings: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>',
  more: '<circle cx="5" cy="12" r="1.500"/><circle cx="12" cy="12" r="1.500"/><circle cx="19" cy="12" r="1.500"/>',
  mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.500 11.500a6.500 6.500 0 0 0 13 0M12 18v3"/>',
  send: '<path d="M12 19V5M6 11l6-6 6 6"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  sound: '<path d="M4 9.500h3.500L12 5.500v13l-4.500-4H4ZM15.500 9a4 4 0 0 1 0 6M18 6.500a8 8 0 0 1 0 11"/>',
  mute: '<path d="M4 9.500h3.500L12 5.500v13l-4.500-4H4ZM16 9.500l5 5M21 9.500l-5 5"/>',
  wake: '<path d="M3 12h2M7 8v8M11 4.500v15M15 8v8M19 10v4"/>',
  float: '<rect x="3" y="4" width="18" height="16" rx="3"/><rect x="11.500" y="11.500" width="7" height="6" rx="1.500"/>',
  command: '<circle cx="11" cy="11" r="6.500"/><path d="m16 16 4.500 4.500"/>',
  trash: '<path d="M5 7h14M10 7V4.500h4V7M7 7l1 13h8l1-13"/>',
  back: '<path d="m14.500 6-6 6 6 6"/>',
  check: '<path d="m5 12.500 4.500 4.500L19 7.500"/>',
};
export function icon(name) {
  const t = document.createElement('template');
  t.innerHTML = `<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[name] || ''}</svg>`;
  return t.content.firstChild;
}
