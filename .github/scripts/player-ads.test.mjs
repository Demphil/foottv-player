import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';

const source = name => readFileSync(new URL('../../' + name, import.meta.url), 'utf8');
function config(host) {
  const context = { window: {}, URL };
  vm.runInNewContext(source('config/monetagDomains.js'), context);
  return context.window.MonetagDomains.resolve(host);
}
test('Medic uses its exact verified MultiTag and Direct Link, never the retired player zones', () => {
  for (const host of ['medic.cymru', 'www.medic.cymru', 'MEDIC.CYMRU.']) {
    const value = config(host);
    assert.equal(value.hostname, 'medic.cymru');
    assert.equal(value.multitagZoneId, '284671');
    assert.equal(value.multitagSrc, 'https://quge5.com/88/tag.min.js');
    assert.equal(value.directLinkUrl, 'https://uplcm.com/4/11865300');
    assert.equal(value.pushZoneId, 11865282);
    assert.equal(value.workerDomain, '5gvci.com');
  }
  assert.equal(config('unrecognized.example'), null);
});
test('other sites retain their own unchanged ad identifiers', () => {
  for (const [host, zone, direct] of [['koratv.click', '305127', '12179228'], ['fabor.sbs', '305126', '11908572'],
    ['korafabor.pro', '305124', '12179235'], ['fraja.online', '305125', '11865233']]) {
    assert.equal(config(host).multitagZoneId, zone);
    assert.ok(config(host).directLinkUrl.endsWith('/' + direct));
  }
});
test('the downloaded worker mapping belongs to the Medic MultiTag push component', () => {
  const imports = [], self = { location: { hostname: 'medic.cymru' } };
  vm.runInNewContext(source('sw.js'), { self, importScripts: url => imports.push(url) });
  assert.equal(self.options.zoneId, 11865282);
  assert.equal(self.options.domain, '5gvci.com');
  assert.deepEqual(imports, ['https://5gvci.com/act/files/service-worker.min.js?r=sw']);
});
test('the existing loader starts one new-domain MultiTag and preserves trusted-click frequency limits', () => {
  let now = 1796056000000;
  const scripts = [], opens = [], listeners = new Map(), stored = new Map();
  const window = { MonetagDomains: { resolve: config },
    addEventListener: (name, callback) => listeners.set(name, callback), dispatchEvent() {},
    open: (...args) => opens.push(args) };
  const document = { readyState: 'complete', querySelector: () => scripts[0] || null,
    createElement: () => ({ dataset: {}, remove() {} }), head: { appendChild: script => scripts.push(script) } };
  vm.runInNewContext(source('monetag-loader.js'), { window, document, location: { hostname: 'medic.cymru' },
    Date: { now: () => now }, navigator: { userActivation: { isActive: true } }, queueMicrotask: fn => fn(),
    CustomEvent: class {}, localStorage: { getItem: key => stored.get(key), setItem: (key, value) => stored.set(key, value) } });
  const ads = window.MonetagAds;
  assert.equal(scripts.length, 1); ads.start(); assert.equal(scripts.length, 1);
  assert.equal(scripts[0].dataset.zone, '284671');
  assert.equal(scripts[0].src, 'https://quge5.com/88/tag.min.js');
  assert.equal(ads.limits.play, 20 * 60000); assert.equal(ads.limits.switch, 8 * 60000); assert.equal(ads.limits.refresh, 5 * 60000);
  assert.equal(ads.trigger('play', { isTrusted: false }), false); assert.equal(opens.length, 0);
  assert.equal(ads.trigger('play', { isTrusted: true }), true);
  assert.equal(opens[0][0], 'https://uplcm.com/4/11865300');
  assert.equal(ads.trigger('play', { isTrusted: true }), false);
  assert.equal(ads.trigger('switch', { isTrusted: true }), false);
  now += 5 * 60000 + 1;
  assert.equal(ads.trigger('switch', { isTrusted: true }), true);
});
test('all player entries load the corrected domain configuration before the unchanged old ad controllers', () => {
  for (const file of ['index.html', 'player.html', 'watch.html', '739184.html', '404.html']) {
    const html = source(file);
    for (const name of ['config/monetagDomains', 'monetag-window', 'monetag-loader', 'monetized-player']) {
      assert.ok(html.includes(name + '.js?v=20261130-medic-ads2'), file + ': ' + name);
    }
    assert.ok(html.indexOf('config/monetagDomains.js') < html.indexOf('monetag-loader.js'));
    assert.equal((html.match(/src="\.\/monetag-loader\.js/g) || []).length, 1);
    assert.equal((html.match(/src="https:\/\/quge5\.com\/88\/tag\.min\.js"/g) || []).length, 1);
    assert.match(html, /src="https:\/\/quge5\.com\/88\/tag\.min\.js" data-zone="284671" async data-cfasync="false"/);
    assert.ok(html.indexOf('monetag-window.js') < html.indexOf('src="https://quge5.com/'));
  }
});
