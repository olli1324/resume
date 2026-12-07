const fs = require('fs');
const crypto = require('crypto');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');
const acorn = require('acorn');
const folder = 'public/es-kartlegging/';
const source = fs.readFileSync(folder + 'app.compat.js', 'utf8');
const html = fs.readFileSync(folder + 'index.html', 'utf8');
acorn.parse(source, { ecmaVersion: 2019 });
const version = crypto.createHash('sha256').update(source.trimEnd()).digest('hex').slice(0, 12);
assert(html.includes('app.compat.js?v=' + version), 'HTML must load its matching generated script');
assert(fs.readFileSync('public/_headers', 'utf8').includes('no-cache'));
const cases = JSON.parse(fs.readFileSync(folder + 'cases.json'));
const rows = cases.map(c => ({ case_id: c.id, status: 'inbox', revision: 0, notes: '', note_revision: 0, rating: null, rating_revision: 0 }));
let retry, caseAttempts = 0, stallAPI = false, timerID = 0;
const timers = new Map();
const dom = new JSDOM(html, { url: 'https://olivere.no/es-kartlegging/', runScripts: 'outside-only' });
const w = dom.window;
// Simulate missing APIs on older iPads, including browsers without request cancellation.
w.AbortController = undefined;
w.AbortSignal = undefined;
w.Element.prototype.replaceChildren = undefined;
w.HTMLDialogElement.prototype.showModal = undefined;
w.HTMLDialogElement.prototype.close = undefined;
w.setInterval = fn => { retry = fn; };
w.setTimeout = fn => { timers.set(++timerID, fn); return timerID; };
w.clearTimeout = id => timers.delete(id);
w.console.error = () => {};
w.fetch = async (url, options = {}) => {
  assert.equal(options.cache, 'no-store');
  if (url.endsWith('cases.json') && ++caseAttempts === 1) throw Error('Temporary network failure');
  if (url.endsWith('/api') && stallAPI) return new Promise(() => {});
  let data = url.endsWith('cases.json') ? cases : url.endsWith('reports.json') ? [] : { cards: rows };
  if (options.method === 'PATCH') {
    const body = JSON.parse(options.body), row = rows.find(r => r.case_id === body.id);
    if ('rating' in body) { assert.equal(body.rating_revision, row.rating_revision); row.rating = body.rating; row.rating_revision++; }
    if ('notes' in body) { assert.equal(body.note_revision, row.note_revision); row.notes = body.notes; row.note_revision++; }
    if ('status' in body) { assert.equal(body.revision, row.revision); row.status = body.status; row.revision++; }
    data = { card: row };
  }
  return { ok: true, json: async () => JSON.parse(JSON.stringify(data)) };
};
w.eval(source);
const tick = () => new Promise(resolve => setImmediate(resolve));
(async () => {
  await tick();
  assert.equal(w.document.querySelectorAll('.card').length, 0);
  assert(w.document.querySelector('#sync').textContent.includes('Prøver igjen'));
  await retry();
  assert.equal(w.document.querySelectorAll('.card').length, 126);
  assert(w.document.querySelector('#sync').textContent.includes('Synkronisert'));
  w.document.querySelector('.card [data-rating-value="3"]').click();
  await tick(); await tick();
  assert.equal(rows[0].rating, 3);
  w.document.querySelector('.card .open').click();
  assert(w.document.querySelector('#detail').hasAttribute('open'));
  assert(w.document.querySelector('#legacyBackdrop'));
  const textarea = w.document.querySelector('textarea');
  textarea.value = 'Lagret notat';
  textarea.dispatchEvent(new w.Event('input'));
  w.document.querySelector('.note-editor > button').click();
  await tick(); await tick();
  assert.equal(rows[0].notes, 'Lagret notat');
  textarea.value = 'Mitt utkast';
  textarea.dispatchEvent(new w.Event('input'));
  await retry();
  assert.equal(textarea.value, 'Mitt utkast');
  w.document.querySelector('#legacyBackdrop').click();
  assert(!w.document.querySelector('#detail').hasAttribute('open'));
  w.document.querySelector('.card .open').click();
  assert.equal(w.document.querySelector('textarea').value, 'Mitt utkast');
  w.document.querySelector('#closeDetail').click();
  assert(!w.document.querySelector('#legacyBackdrop'));
  stallAPI = true;
  const pending = retry();
  assert.equal(timers.size, 1);
  for (const fire of timers.values()) fire();
  await pending;
  assert(w.document.querySelector('#sync').textContent.includes('Frakoblet'));
  stallAPI = false;
  await retry();
  assert(w.document.querySelector('#sync').textContent.includes('Synkronisert'));
  assert.equal(timers.size, 0);
  console.log('PASS: versioned assets, legacy Safari APIs, automatic load/network recovery, 126 cards, star/note saves, draft preservation and preview fallback');
  dom.window.close();
})().catch(error => { console.error(error); dom.window.close(); process.exitCode = 1; });
