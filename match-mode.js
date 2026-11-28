(() => {
  'use strict';
  const params = new URL(location.href).searchParams, match = params.get('match') || '';
  const mode = { detailsOnly: params.get('view') === 'details' };
  function opaque(value) {
    if (/^\d{20}$/.test(value)) return value;
    let hash = 0xcbf29ce484222325n;
    for (let index = 0; index < value.length; index++) { hash ^= BigInt(value.charCodeAt(index)); hash = BigInt.asUintN(64, hash * 0x100000001b3n); }
    return String(hash).padStart(20, '0');
  }
  function apply() {
    document.documentElement.classList.toggle('match-info-mode', mode.detailsOnly);
    if (mode.detailsOnly) document.title = 'معلومات المباراة | KoraTV';
    window.dispatchEvent(new CustomEvent('match:mode', { detail: { detailsOnly: mode.detailsOnly } }));
  }
  window.KoraPageMode = mode; apply();
  mode.ready = (async () => {
    if (mode.detailsOnly || !match) return mode;
    try {
      const response = await fetch('https://aws-stream.koratv.click/api/broadcast-control?view=selection', { credentials: 'omit', cache: 'no-store', signal: AbortSignal.timeout(3000) });
      if (!response.ok) throw Error('Selection unavailable');
      const state = await response.json();
      if (state.version !== 1 || typeof state.enabled !== 'boolean' || !Array.isArray(state.matches) || state.matches.length > 5000) throw Error('Invalid selection');
      mode.detailsOnly = !state.enabled || !state.matches.some(id => typeof id === 'string' && opaque(id) === opaque(match));
    } catch { mode.detailsOnly = true; }
    apply(); return mode;
  })();
})();
