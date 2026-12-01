import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { renderNotice } from '../../broadcast-notice.js';

const imageRatio = 2139 / 410;
function fixture(width, fullscreen = false) {
  const properties = {}, box = { left: 0, top: 0, width, height: width * 9 / 16, bottom: width * 9 / 16 };
  const style = { setProperty: (key, value) => { properties[key] = value; } };
  const element = () => ({ hidden: false, setAttribute() {}, removeAttribute() {} });
  const card = { dataset: {}, style, get offsetWidth() { return parseFloat(style.width) || 0; } };
  const video = { videoWidth: 1920, videoHeight: 1080, getBoundingClientRect: () => box };
  const container = { clientWidth: width, clientHeight: box.height, querySelector: () => video, getBoundingClientRect: () => box };
  const view = { card, container, banner: element(), bannerImage: { ...element(), naturalWidth: 2139, naturalHeight: 410 },
    title: element(), text: element(), media: element(), image: element(), close: element(), animations: [] };
  globalThis.document = { fullscreenElement: fullscreen ? { contains: () => true } : null };
  renderNotice(view, { kind: 'banner', image: '/original-banner.png', link: 'https://play.google.com/store/apps/details?id=com.korascoreai.app',
    design: { placement: 'source-bottom', width: 49, maxHeight: 109, cardScale: 100, offset: 0, closable: false } });
  return { view, properties };
}

test('the original phone and subtitle fit without cropping on desktop, mobile and fullscreen', () => {
  for (const [width, fullscreen] of [[1100, false], [390, false], [1920, true]]) {
    const { view, properties } = fixture(width, fullscreen);
    const bannerWidth = parseFloat(view.card.style.width), bannerHeight = parseFloat(properties['--notice-banner-height']);
    assert.ok(Math.abs(bannerWidth / bannerHeight - imageRatio) < 0.00001);
    assert.ok(Math.abs(bannerWidth - width * .49) < 0.001);
    assert.equal(view.banner.href, 'https://play.google.com/store/apps/details?id=com.korascoreai.app');
    assert.equal(view.bannerImage.src, '/original-banner.png');
    assert.equal(properties['--notice-safe-offset'], '0px');
  }
});

test('supplier banners contain the whole original artwork and keep the Google Play click area aligned', () => {
  const css = readFileSync(new URL('../../broadcast-notice.css', import.meta.url), 'utf8');
  const selector = css.match(/\[data-placement=source-bottom\] \.notice-banner img\s*\{([^}]+)\}/)[1];
  assert.match(selector, /object-fit:\s*contain/);
  assert.doesNotMatch(selector, /cover/);
  assert.match(css, /left:\s*2\.2%; top:\s*36%; width:\s*17%; height:\s*33%/);
});
