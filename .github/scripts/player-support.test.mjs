import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { initialSupportState, evaluateSupport, supportProviderSource, providerHealthAttested, probeErrorStatus } from '../../view-support-state.js';
import { selectPersistentNotices } from '../../notice-schedule.js';

const healthy = { controlHealthy: true, probe: 'clear', cosmeticHidden: false };
const blocked = { ...healthy, probe: 'blocked' };
test('two confirmed block samples hide the picture and only two clear samples release it', () => {
  let state = initialSupportState();
  state = evaluateSupport(state, blocked); assert.equal(state.blocked, false);
  state = evaluateSupport(state, blocked); assert.equal(state.blocked, true);
  state = evaluateSupport(state, { controlHealthy: false, probe: 'unknown' }); assert.equal(state.blocked, true);
  state = evaluateSupport(state, healthy); assert.equal(state.blocked, true);
  state = evaluateSupport(state, healthy); assert.equal(state.blocked, false);
});
test('new-domain detection uses only the common SDK, never another domain ad zone or click URL', () => {
  const source = 'https://quge5.com/88/tag.min.js';
  assert.equal(supportProviderSource(null, { 'koratv.click': { multitagSrc: source, multitagZoneId: 'one' },
    'fraja.online': { multitagSrc: source, multitagZoneId: 'two' } }), source);
  assert.equal(supportProviderSource(null, { a: { multitagSrc: source }, b: { multitagSrc: 'https://other.example/sdk.js' } }), '');
  assert.equal(supportProviderSource({ multitagSrc: 'javascript:bad' }), '');
  assert.equal(supportProviderSource({ multitagSrc: 'https://user:pass@example.com/sdk.js' }), '');
});
test('network filtering needs a fresh healthy provider and working first-party control', () => {
  const sample = { ...healthy, providerHealthy: true, providerProbe: 'blocked' };
  assert.equal(evaluateSupport(evaluateSupport(initialSupportState(), sample), sample).blocked, true);
  for (const sample of [{ ...blocked, controlHealthy: false }, { ...healthy, providerHealthy: false, providerProbe: 'blocked' },
    { ...healthy, probe: 'unknown' }, { ...healthy, providerHealthy: true, providerProbe: 'unknown' }]) {
    assert.equal(evaluateSupport(evaluateSupport(initialSupportState(), sample), sample).blocked, false);
  }
  assert.equal(providerHealthAttested({ version: 1, source: 'https://example.com/', healthy: true, checkedAt: 10 }, 'https://example.com/', 180011), false);
  assert.equal(probeErrorStatus({ httpStatus: 404 }), 'unknown');
});
const item = { id: 'strip', enabled: true, kind: 'banner', image: '/api/notice-images/approved', repeats: 1,
  design: { placement: 'source-bottom' } };
const notices = { enabled: true, matchIds: [], surface: 'all', items: [item] };
test('persistent supplier strips keep the approved scope and do not use timed repeat counters', () => {
  assert.deepEqual(selectPersistentNotices(notices, { external: true }), [item]);
  assert.deepEqual(selectPersistentNotices(notices, { external: false }), []);
  assert.deepEqual(selectPersistentNotices({ ...notices, surface: 'watch' }, { external: true, embedded: true }), []);
  assert.deepEqual(selectPersistentNotices({ ...notices, matchIds: ['selected'] }, { external: true, matchId: 'other' }), []);
  assert.deepEqual(selectPersistentNotices({ ...notices, items: [{ ...item, enabled: false }] }, { external: true }), []);
});
test('support and banner updates never reconnect, mute, pause, or replace the media source', () => {
  for (const file of ['view-support.js', 'broadcast-control.js']) {
    const source = readFileSync(new URL('../../' + file, import.meta.url), 'utf8');
    assert.doesNotMatch(source, /video\.(?:pause|play|load)\(|video\.(?:src|srcObject|muted|currentTime)\s*=|hls\.|location\.reload|window\.open/);
    assert.match(source, /addEventListener\('playing'/);
  }
  const support = readFileSync(new URL('../../view-support.js', import.meta.url), 'utf8');
  assert.match(support, /document\.fullscreenElement/);
  assert.match(support, /started \|\| state\.blockedChecks === 1 \|\| state\.clearChecks === 1/);
  const control = readFileSync(new URL('../../broadcast-control.js', import.meta.url), 'utf8');
  const strip = control.slice(control.indexOf('function refreshStrip('), control.indexOf('function preloadStrips('));
  assert.doesNotMatch(strip, /startNotice\(|progress\.|nextAt|firstDelay/);
  assert.match(strip, /motion: 'none', closable: false/);
});
test('all five viewing documents load the same corrected support and banner versions', () => {
  for (const file of ['index.html', 'player.html', 'watch.html', '739184.html', '404.html']) {
    const html = readFileSync(new URL('../../' + file, import.meta.url), 'utf8');
    assert.match(html, /id="watch-support-panel"[^>]*data-blocks-video="true"/);
    assert.match(html, /يرجى تعطيل مانع الإعلانات لهذا الموقع لمتابعة المشاهدة/);
    for (const asset of ['view-support.js', 'view-support.css', 'broadcast-control.js', 'broadcast-notice.css']) {
      const version = asset.startsWith('broadcast-') ? '20261201-full-banner1' : '20261130-support3';
      assert.ok(html.includes(asset + '?v=' + version), file + ': ' + asset);
    }
  }
});
