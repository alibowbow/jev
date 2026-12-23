'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM, VirtualConsole } = require('jsdom');
const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const pages = [
  { slug: 'opus56', count: 93, audio: 85, demo: 41, released: '2026-12-21', query: '맨해튼 자전거', body: /Opus 5\.6/ },
  { slug: 'astra63', count: 116, audio: 101, demo: 17, released: '2026-12-11', query: '수정궁', body: /6\.3 Astra/ }
];

function setup(t, slug, mutate) {
  const errors = [];
  const virtualConsole = new VirtualConsole();
  virtualConsole.on('jsdomError', e => errors.push(e.message));
  const dom = new JSDOM(read(`${slug}.html`), { url: `https://example.com/jev/${slug}.html`, runScripts: 'outside-only', virtualConsole });
  const w = dom.window, d = w.document;
  w.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  w.HTMLDialogElement.prototype.close = function () { this.open = false; this.dispatchEvent(new w.Event('close')); };
  w.HTMLMediaElement.prototype.play = () => Promise.resolve();
  w.HTMLMediaElement.prototype.pause = () => {};
  w.HTMLMediaElement.prototype.load = () => {};
  w.eval(read(`assets/${slug}-data.js`));
  mutate?.(w.RELEASE_ATLAS);
  w.eval(read('assets/app.js'));
  t.after(() => { w.close(); assert.deepEqual(errors, []); });
  return {
    w, d, data: w.RELEASE_ATLAS,
    click: selector => { const node = d.querySelector(selector); assert.ok(node, selector); node.click(); },
    input: value => { d.getElementById('search').value = value; d.getElementById('search').dispatchEvent(new w.Event('input')); },
    count: () => d.querySelectorAll('#cards .card').length
  };
}

for (const page of pages) {
  test(`${page.slug}: every case is a post-release post with a matching ledger entry and safe links`, t => {
    const { data } = setup(t, page.slug);
    const ledger = JSON.parse(read(`docs/${page.slug}-sources.json`));
    assert.equal(ledger.released, page.released);
    assert.equal(data.cases.length, page.count);
    assert.equal(new Set(data.cases.map(c => c.source)).size, page.count);
    assert.equal(new Set(data.cases.map(c => c.media.videoId)).size, page.count);
    assert.equal(new Set(data.cases.map(c => c.title)).size, page.count);
    assert.equal(data.cases.filter(c => c.media.hasAudio).length, page.audio);
    assert.equal(data.cases.filter(c => c.demo).length, page.demo);
    for (const c of data.cases) {
      const record = ledger.cases.find(r => r.id === c.id);
      assert.ok(record, c.id);
      assert.equal(record.published, c.published);
      assert.ok(c.published.slice(0, 10) >= page.released, `${c.id} predates release`);
      assert.equal(record.probe.exit, 0);
      assert.equal(record.probe.hasAudio, c.media.hasAudio);
      assert.match(c.source, /^https:\/\/x\.com\/\w+\/status\/\d+$/);
      assert.ok(data.categories.some(k => k.id === c.category));
      assert.match(c.title, /[가-힣]/);
      assert.match(c.summary, /[가-힣].*\.$/);
      for (const url of [c.demo, c.code].filter(Boolean)) {
        assert.equal(new URL(url).protocol, 'https:');
        assert.ok(data.linkHosts.includes(new URL(url).hostname), url);
      }
      assert.match(c.evidence.modelEvidence, c.evidence.origin === 'official-demo' ? /공식 계정/ : /확인하지 못했습니다/);
    }
  });

  test(`${page.slug}: search, details, bookmarks and playback work`, t => {
    const s = setup(t, page.slug);
    assert.equal(s.count(), page.count);
    assert.equal(s.d.getElementById('total-count').textContent, String(page.count));
    assert.match(s.d.querySelector('h1').textContent, page.body);
    assert.equal(s.d.querySelectorAll('video, iframe').length, 0);
    // The player must accept every catalogued video URL.
    for (const c of s.data.cases) {
      s.click(`[data-play="${c.id}"]`);
      assert.equal(s.d.querySelector('#player-host video')?.src, c.media.url, c.id);
    }
    s.input(page.query);
    assert.equal(s.count(), 1);
    assert.equal(s.d.querySelectorAll('video').length, 0);
    s.click('[data-details]');
    assert.match(s.d.getElementById('case-body').textContent, /게시자가 원문에서/);
    s.click('#close-case');
    s.click('[data-save]');
    assert.equal(JSON.parse(s.w.localStorage.getItem(`${page.slug}-showcase:saved:v1`)).length, 1);
  });

  test(`${page.slug}: a video that does not match its recorded ID is not played`, t => {
    const s = setup(t, page.slug, data => { data.cases[0].media.videoId = '111'; });
    s.click(`[data-play="${s.data.cases[0].id}"]`);
    assert.equal(s.d.querySelectorAll('video').length, 0);
    assert.equal(s.d.getElementById('retry-player').hidden, false);
  });
}
