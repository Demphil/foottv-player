import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';

const source = readFileSync(new URL('../../aws-event-player.js', import.meta.url), 'utf8');
const files = ['739184.html', 'watch.html', 'player.html', 'index.html', '404.html'];
test('all five watch documents load the shared protected player and keep their existing links', () => {
  for (const file of files) {
    const html = readFileSync(new URL('../../' + file, import.meta.url), 'utf8');
    assert.match(html, /src="\.\/aws-event-player\.js\?v=/);
    assert.match(html, /id="video"/);
  }
  const player = readFileSync(new URL('../../player.js', import.meta.url), 'utf8');
  const start = player.indexOf('function embedSrc('), end = player.indexOf('function openEmbedModal(');
  const make = vm.runInNewContext(player.slice(start, end) + ';iframeCode', {
    activeMatchId: '05064624034602802212', embeddedMatchId: '', entry: '', URL,
    window: { location: { origin: 'https://fabor.sbs' } },
  });
  assert.match(make(), /src="https:\/\/fabor\.sbs\/watch\.html\?match=05064624034602802212"/);
  assert.match(make(), /referrerpolicy="no-referrer"/);
});

for (const native of [false, true]) for (const partial of [false, true]) test(`automatic renewal preserves the existing ${native ? 'native' : 'Hls.js'} connection and selected server${partial ? ' while supplier routes arrive' : ''}`, async () => {
  const timers = [], stats = { created: 0, destroyed: 0, loaded: 0, src: 0, paused: 0, requests: 0 };
  const elements = new Map();
  class Element {
    constructor() { this.children = []; this.listeners = {}; this.attributes = {}; this.style = {}; this.classList = { add() {}, remove() {} }; this.dataset = {}; }
    setAttribute(name, value) { this.attributes[name] = value; } addEventListener(name, fn) { this.listeners[name] = fn; }
    append(...nodes) { this.children.push(...nodes); } replaceChildren(...nodes) { this.children = nodes; }
    before() {} removeAttribute() {} load() {} canPlayType() { return 'probably'; }
  }
  const video = new Element();
  Object.assign(video, { readyState: 4, videoWidth: 1280, paused: false, play: async () => {}, pause: () => stats.paused++ });
  Object.defineProperty(video, 'src', { get: () => '', set: () => stats.src++ });
  for (const id of ['player-container', 'status', 'match-home-name', 'match-away-name', 'match-panel']) elements.set(id, new Element());
  elements.get('player-container').before = node => elements.set('server-bar', node);
  elements.set('video', video);
  class Hls {
    static isSupported() { return !native; }
    static Events = { MANIFEST_PARSED: 'parsed', ERROR: 'error' };
    static ErrorTypes = { MEDIA_ERROR: 'media' };
    constructor() { stats.created++; }
    on() {} loadSource(url) { this.url = url; stats.loaded++; } attachMedia() {} destroy() { stats.destroyed++; }
  }
  const body = () => ({ ok: true, matchId: '05064624034602802212', expiresAt: new Date(Date.now() + (partial ? 3600000 : 100000)).toISOString(),
    partial: partial && stats.requests < 3,
    event: { homeTeam: 'Home', awayTeam: 'Away' }, routes: (partial && stats.requests < 3 ? [1] : [0, 1, 2]).map(index => ({ id: 'stable-' + index,
      name: 'Server ' + (index + 1), proxyUrl: `https://aws-stream.koratv.click/qa-e2e/api/proxy-hls?ticket=renewed-${stats.requests}-${index}&delivery=secure2` })) });
  const context = vm.createContext({ Hls, URL, Date, Set, Map, AbortController, TextDecoder, console,
    document: { getElementById: id => elements.get(id), createElement: () => new Element(), createTextNode: text => text },
    window: { KoraPageMode: { ready: Promise.resolve(), detailsOnly: false }, addEventListener() {} },
    setTimeout: (fn, delay) => { const item = { fn, delay, cleared: false }; timers.push(item); return item; },
    clearTimeout: item => { if (item) item.cleared = true; },
    fetch: async url => {
      if (String(url).includes('/event-stream?')) { stats.requests++; return Response.json(body()); }
      return new Response('#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=100000,RESOLUTION=1280x720\nchild\n');
    },
  });
  vm.runInContext(source, context);
  await context.window.KoraAwsRoutes.tryStart('05064624034602802212');
  const baseline = { ...stats };
  const renew = async () => {
    const expected = partial ? stats.requests < 3 ? 20000 : 3510000 : 10000;
    const timer = timers.findLast(timer => !timer.cleared && Math.abs(timer.delay - expected) < 100);
    assert.ok(timer); timer.cleared = true; await timer.fn();
  };
  await renew(); await renew();
  assert.equal(stats.requests, 3); assert.equal(stats.created, baseline.created); assert.equal(stats.loaded, baseline.loaded);
  assert.equal(stats.destroyed, 0); assert.equal(stats.src, baseline.src); assert.equal(stats.paused, 0);
  const bar = elements.get('server-bar');
  const target = partial ? 2 : 1;
  bar.children[target].listeners.click({ isTrusted: false });
  const switched = { ...stats };
  await renew();
  assert.equal(stats.created, switched.created); assert.equal(stats.src, switched.src); assert.equal(stats.destroyed, switched.destroyed);
  assert.equal(bar.children[target].attributes['aria-pressed'], 'true');
});
