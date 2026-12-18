/* JARVIS bridge kit: lets JARVIS use this web app.
 *
 *   <script src="jarvis-bridge.js"></script>
 *   <script>
 *     JarvisBridge.expose({
 *       name: 'Loads',                                   // short name JARVIS will use
 *       description: 'Freight loads I am posting.',     // one line: what this app is for
 *       actions: {
 *         list_loads: { description: 'List open loads', run: () => loads.map(l => l.title) },
 *         add_load:   { description: 'Add a load', params: { origin: { type: 'string' }, dest: { type: 'string' } },
 *                       run: ({ origin, dest }) => { loads.push({ origin, dest }); return 'added'; } },
 *         delete_load:{ description: 'Delete a load', risky: true, params: { id: { type: 'string' } }, run: ({ id }) => remove(id) },
 *       },
 *     });
 *   </script>
 *
 * Mark anything that sends, deletes or spends as risky: true. JARVIS asks the user before calling it.
 * Only pages on the same site (same address) can talk to each other, so other websites cannot use this.
 * run() may return a value or a promise. Keep results short: JARVIS reads them.
 */
(function () {
  if (typeof BroadcastChannel !== 'function') return;
  var channel = new BroadcastChannel('jarvis-app-bridge'), spec = null;
  function describe() {
    return { name: spec.name, description: spec.description || '', page: location.pathname,
      actions: Object.keys(spec.actions).map(function (k) { var a = spec.actions[k]; return { name: k, description: a.description || '', params: a.params || {}, risky: !!a.risky }; }) };
  }
  channel.onmessage = function (e) {
    var m = e.data || {};
    if (!spec) return;
    if (m.t === 'hello') return channel.postMessage({ t: 'app', re: m.id, app: describe() });
    if (m.t !== 'call' || String(m.app).toLowerCase() !== spec.name.toLowerCase()) return;
    var a = spec.actions[m.action];
    if (!a || typeof a.run !== 'function') return channel.postMessage({ t: 'result', re: m.id, ok: false, error: 'No action called ' + m.action });
    Promise.resolve().then(function () { return a.run(m.args || {}); }).then(
      function (data) { channel.postMessage({ t: 'result', re: m.id, ok: true, data: data === undefined ? 'done' : data }); },
      function (err) { channel.postMessage({ t: 'result', re: m.id, ok: false, error: String(err && err.message || err) }); });
  };
  window.JarvisBridge = { expose: function (s) { if (!s || !s.name || !s.actions) throw new Error('JarvisBridge.expose needs a name and actions'); spec = s; channel.postMessage({ t: 'app', re: '*', app: describe() }); } };
})();
