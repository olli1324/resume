'use strict';

const API = '/es-kartlegging/api';
const columns = [['inbox', 'Idebank'], ['discuss', 'Til diskusjon'], ['validate', 'Undersøkes'], ['selected', 'Valgt'], ['archived', 'Lagt bort']];
let cases = [],
  states = new Map(),
  pending = new Set(),
  polling = false,
  epoch = 0,
  lastSignature = '',
  ready = false;
const noteDrafts = new Map();
const ratingErrors = new Map();
let noteEditor = null;
let participants = [],
  participantId = '',
  profileBusy = false,
  boardEtag = '';
try {
  participantId = localStorage.getItem('esParticipantId') || '';
} catch {}
function myRating(current) {
  return ((current === null || current === void 0 ? void 0 : current.personal_ratings) || []).find(r => r.participant_id === participantId);
}
function selectedParticipant() {
  return participants.find(p => p.id === participantId);
}
function syncParticipantView() {
  const selected = selectedParticipant();
  $('currentParticipant').textContent = selected ? selected.name : 'Ingen valgt';
  if (selected && !profileBusy && $('participantMessage').textContent.startsWith('Velg navnet ditt')) $('participantMessage').textContent = 'Navnet ditt er valgt. Stjernene lagres på deg.';
  $('participantSubmit').disabled = profileBusy;
  replaceChildren($('participantNames'), ...participants.map(p => {
    const option = el('option');
    option.value = p.name;
    return option;
  }));
  if (selected && !$('participantName').value && document.activeElement !== $('participantName')) $('participantName').value = selected.name;
}
async function registerParticipant(e) {
  e.preventDefault();
  if (profileBusy) return;
  const name = $('participantName').value.trim();
  if (name.length < 2) {
    $('participantMessage').textContent = 'Skriv navnet ditt først.';
    return;
  }
  profileBusy = true;
  syncParticipantView();
  $('participantMessage').textContent = 'Henter navnet ditt …';
  try {
    const res = await fetchWithTimeout(API, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        name
      })
    });
    const data = await res.json();
    if (!res.ok || !data.participant) throw Error(data.error || 'Kunne ikke registrere navnet. Prøv igjen.');
    epoch++;
    lastSignature = '';
    participantId = data.participant.id;
    if (!participants.some(p => p.id === participantId)) participants.push(data.participant);
    $('participantName').value = data.participant.name;
    try {
      localStorage.setItem('esParticipantId', participantId);
      $('participantMessage').textContent = 'Navnet er valgt og huskes på denne enheten.';
    } catch {
      $('participantMessage').textContent = 'Navnet er valgt for denne fanen.';
    }
    ratingErrors.clear();
    render();
    syncRatingWidgets();
    await poll();
  } catch (error) {
    $('participantMessage').textContent = error.message;
  } finally {
    profileBusy = false;
    syncParticipantView();
  }
}
const $ = id => document.getElementById(id);
const el = (tag, text, cls) => {
  const n = document.createElement(tag);
  if (text) n.textContent = text;
  if (cls) n.className = cls;
  return n;
};
function syncMessage(text) {
  let error = arguments.length > 1 && arguments[1] !== undefined ? arguments[1] : false;
  $('sync').textContent = text;
  $('sync').dataset.error = error;
}
function replaceChildren(parent) {
  parent.textContent = '';
  for (var _len = arguments.length, children = new Array(_len > 1 ? _len - 1 : 0), _key = 1; _key < _len; _key++) {
    children[_key - 1] = arguments[_key];
  }
  parent.append(...children);
}
async function fetchWithTimeout(url) {
  let options = arguments.length > 1 && arguments[1] !== undefined ? arguments[1] : {};
  const controller = typeof AbortController === 'function' ? new AbortController() : null;
  let timer;
  const timeout = new Promise((resolve, reject) => {
    timer = setTimeout(() => {
      const error = new Error('Forespørselen tok for lang tid');
      error.name = 'TimeoutError';
      reject(error);
      if (controller) controller.abort();
    }, 10000);
  });
  try {
    return await Promise.race([fetch(url, {
      cache: 'no-store',
      ...options,
      ...(controller ? {
        signal: controller.signal
      } : {})
    }), timeout]);
  } finally {
    clearTimeout(timer);
  }
}
function closeDetail() {
  const dialog = $('detail');
  if (typeof dialog.close === 'function') dialog.close();else dialog.removeAttribute('open');
  const backdrop = $('legacyBackdrop');
  if (backdrop) backdrop.remove();
}
function openDetail() {
  const dialog = $('detail');
  if (typeof dialog.showModal === 'function') {
    dialog.showModal();
    return;
  }
  const backdrop = el('div', null, 'legacy-backdrop');
  backdrop.id = 'legacyBackdrop';
  backdrop.onclick = closeDetail;
  document.body.append(backdrop);
  dialog.classList.add('legacy-dialog');
  dialog.setAttribute('open', '');
  dialog.setAttribute('role', 'dialog');
  dialog.setAttribute('aria-modal', 'true');
  $('closeDetail').focus();
}
function averageRating(current) {
  const ratings = ((current === null || current === void 0 ? void 0 : current.personal_ratings) || []).filter(r => r.rating != null);
  return ratings.length ? ratings.reduce((sum, r) => sum + r.rating, 0) / ratings.length : null;
}
function render() {
  var _document$activeEleme, _document$activeEleme2;
  const q = $('search').value.trim().toLocaleLowerCase('nb');
  const rating = $('rating').value;
  const year = $('year').value;
  const visible = cases.filter(c => {
    var _myRating, _myRating2;
    return (!year || c.year === year) && (!rating || (rating === 'unrated' ? ((_myRating = myRating(states.get(c.id))) === null || _myRating === void 0 ? void 0 : _myRating.rating) == null : ((_myRating2 = myRating(states.get(c.id))) === null || _myRating2 === void 0 ? void 0 : _myRating2.rating) === Number(rating))) && (!q || [c.name, c.problem, c.solution].join(' ').toLocaleLowerCase('nb').includes(q));
  });
  if ($('sort').value === 'average') visible.sort((a, b) => {
    var _averageRating, _averageRating2;
    return ((_averageRating = averageRating(states.get(b.id))) !== null && _averageRating !== void 0 ? _averageRating : -1) - ((_averageRating2 = averageRating(states.get(a.id))) !== null && _averageRating2 !== void 0 ? _averageRating2 : -1);
  });
  $('total').textContent = visible.length;
  $('caseCountLabel').textContent = 'av ' + cases.length + ' caser';
  const focus = (_document$activeEleme = document.activeElement) === null || _document$activeEleme === void 0 || (_document$activeEleme = _document$activeEleme.dataset) === null || _document$activeEleme === void 0 ? void 0 : _document$activeEleme.caseId;
  const starFocus = $('board').contains(document.activeElement) && (_document$activeEleme2 = document.activeElement) !== null && _document$activeEleme2 !== void 0 && (_document$activeEleme2 = _document$activeEleme2.dataset) !== null && _document$activeEleme2 !== void 0 && _document$activeEleme2.ratingValue ? {
    id: document.activeElement.closest('[data-rating-id]').dataset.ratingId,
    value: document.activeElement.dataset.ratingValue
  } : null;
  replaceChildren($('board'));
  for (const [status, title] of $('board').classList.contains('list') ? [['all', 'Alle caser']] : columns) {
    const section = el('section', null, 'column');
    section.dataset.status = status;
    const cards = status === 'all' ? visible : visible.filter(c => {
      var _states$get;
      return (((_states$get = states.get(c.id)) === null || _states$get === void 0 ? void 0 : _states$get.status) || 'inbox') === status;
    });
    const h = el('h2', !ready && status === 'inbox' ? 'Venter på fellesstatus' : title);
    h.append(el('span', String(cards.length), 'count'));
    section.append(h);
    const container = el('div', null, 'cards');
    for (const c of cards) {
      var _states$get2, _states$get3;
      const card = el('article', null, 'card');
      card.dataset.id = c.id;
      card.draggable = ready && !pending.has(c.id);
      card.setAttribute('aria-busy', pending.has(c.id));
      card.append(el('span', c.year === '2026' ? '2026' : 'Tidligere', 'year-badge'));
      card.onclick = e => {
        if (!e.target.closest('button,select,label,a')) showDetail(c);
      };
      const heading = el('h3');
      const open = el('button', c.name, 'open');
      open.onclick = () => showDetail(c);
      heading.append(open);
      card.append(heading, el('p', c.problem));
      buildRating(c, card);
      if ((_states$get2 = states.get(c.id)) !== null && _states$get2 !== void 0 && _states$get2.notes) card.append(el('small', '✎ Felles notat', 'note-indicator'));
      const label = el('label', 'Status');
      const select = el('select');
      select.dataset.caseId = c.id;
      select.setAttribute('aria-label', 'Status for ' + c.name);
      for (const [v, t] of columns) {
        const o = el('option', t);
        o.value = v;
        select.append(o);
      }
      select.value = ((_states$get3 = states.get(c.id)) === null || _states$get3 === void 0 ? void 0 : _states$get3.status) || 'inbox';
      select.disabled = !ready || pending.has(c.id);
      select.onchange = () => move(c.id, select.value);
      label.append(select);
      card.append(label);
      card.ondragstart = e => {
        e.dataTransfer.setData('text/plain', c.id);
        e.dataTransfer.effectAllowed = 'move';
      };
      container.append(card);
    }
    section.ondragover = e => e.preventDefault();
    section.ondrop = e => {
      e.preventDefault();
      const id = e.dataTransfer.getData('text/plain');
      if (columns.some(c => c[0] === status) && cases.some(c => c.id === id) && ready && !pending.has(id)) move(id, status);
    };
    section.append(container);
    $('board').append(section);
  }
  syncRatingWidgets();
  if (starFocus) {
    var _group$querySelector;
    const group = [...$('board').querySelectorAll('[data-rating-id]')].find(g => g.dataset.ratingId === starFocus.id);
    group === null || group === void 0 || (_group$querySelector = group.querySelector('[data-rating-value="' + starFocus.value + '"]')) === null || _group$querySelector === void 0 || _group$querySelector.focus({
      preventScroll: true
    });
  }
  if (focus) {
    const s = [...document.querySelectorAll('select[data-case-id]')].find(s => s.dataset.caseId === focus);
    s === null || s === void 0 || s.focus({
      preventScroll: true
    });
  }
}
function showDetail(c) {
  var _c$reports;
  const d = $('detailContent');
  replaceChildren(d, el('span', c.source, 'source-label'), el('h2', c.name), el('p', c.year === '2026' ? '2026 · Fra årets syretestrapporter' : 'Tidligere · Fra vurderingsdokumentet'));
  for (const [label, text] of [['Problem', c.problem], ['Løsning', c.solution]]) d.append(el('h3', label), el('p', text));
  buildRating(c, d, true);
  buildNoteEditor(c, d);
  if ((_c$reports = c.reports) !== null && _c$reports !== void 0 && _c$reports.length) d.append(el('h3', 'Årets rapporter'), el('p', c.reports.join(' · ')));
  if (c.url) {
    const preview = el('button', 'Forhåndsvis originaloppføringen');
    preview.type = 'button';
    preview.setAttribute('aria-expanded', 'false');
    preview.onclick = () => {
      const existing = d.querySelector('iframe');
      if (existing) {
        existing.remove();
        preview.setAttribute('aria-expanded', 'false');
        return;
      }
      const frame = el('iframe');
      frame.title = 'Forhåndsvisning: ' + c.name;
      frame.src = c.url;
      frame.referrerPolicy = 'no-referrer';
      frame.className = 'source-preview';
      d.append(frame);
      preview.setAttribute('aria-expanded', 'true');
    };
    d.append(preview);
  }
  openDetail();
  syncRatingWidgets();
}
function buildRating(c, container) {
  let detail = arguments.length > 2 && arguments[2] !== undefined ? arguments[2] : false;
  const section = el('section', null, 'rating-widget');
  section.dataset.ratingId = c.id;
  section.append(el(detail ? 'h3' : 'small', 'Din stjernevurdering', 'own-rating-label'));
  const group = el('div', null, 'rating-stars');
  group.setAttribute('role', 'radiogroup');
  group.setAttribute('aria-label', 'Stjerner for ' + c.name);
  for (let value = 1; value <= 5; value++) {
    const button = el('button', '☆', 'star');
    button.type = 'button';
    button.dataset.ratingValue = value;
    button.setAttribute('role', 'radio');
    button.setAttribute('aria-label', value + ' av 5 stjerner');
    button.onclick = () => setRating(c.id, value);
    button.onkeydown = e => {
      const keys = {
        ArrowRight: Math.min(5, value + 1),
        ArrowUp: Math.min(5, value + 1),
        ArrowLeft: Math.max(1, value - 1),
        ArrowDown: Math.max(1, value - 1),
        Home: 1,
        End: 5
      };
      if (!(e.key in keys)) return;
      e.preventDefault();
      group.querySelector('[data-rating-value="' + keys[e.key] + '"]').focus();
      setRating(c.id, keys[e.key]);
    };
    group.append(button);
  }
  const caption = el('small', null, 'rating-caption');
  caption.setAttribute('aria-live', 'polite');
  const message = el('small', null, 'rating-message');
  message.setAttribute('role', 'status');
  const summary = el('div', null, 'ratings-summary');
  section.append(group, caption, message, summary);
  if (detail) {
    const clear = el('button', 'Fjern min vurdering', 'clear-rating');
    clear.type = 'button';
    clear.onclick = () => setRating(c.id, null);
    section.append(clear);
  }
  container.append(section);
}
function syncRatingWidgets() {
  for (const widget of document.querySelectorAll('[data-rating-id]')) {
    var _myRating3;
    const current = states.get(widget.dataset.ratingId),
      rating = (_myRating3 = myRating(current)) === null || _myRating3 === void 0 ? void 0 : _myRating3.rating;
    for (const star of widget.querySelectorAll('.star')) {
      const value = Number(star.dataset.ratingValue);
      star.textContent = rating >= value ? '★' : '☆';
      star.classList.toggle('filled', rating >= value);
      star.setAttribute('aria-checked', rating === value);
      star.tabIndex = value === (rating || 1) ? 0 : -1;
      star.disabled = !ready || !selectedParticipant() || pending.has(widget.dataset.ratingId);
    }
    widget.querySelector('.rating-caption').textContent = rating ? 'Din vurdering: ' + rating + ' av 5' : selectedParticipant() ? 'Du har ikke vurdert denne' : 'Velg navnet ditt øverst for å gi stjerner';
    widget.querySelector('.rating-message').textContent = ratingErrors.get(widget.dataset.ratingId) || '';
    const clear = widget.querySelector('.clear-rating');
    if (clear) clear.disabled = !ready || !selectedParticipant() || rating == null || pending.has(widget.dataset.ratingId);
    const summary = widget.querySelector('.ratings-summary'),
      ratings = ((current === null || current === void 0 ? void 0 : current.personal_ratings) || []).filter(r => r.rating != null);
    const average = ratings.length ? (ratings.reduce((sum, r) => sum + r.rating, 0) / ratings.length).toFixed(1).replace('.', ',') : null;
    replaceChildren(summary, el('p', average ? 'Snitt ' + average + ' av 5 · ' + ratings.length + ' vurdering' + (ratings.length === 1 ? '' : 'er') : 'Ingen individuelle vurderinger ennå', 'rating-average'));
    if (participants.length) {
      const list = el('ul', null, 'person-ratings');
      for (const person of participants) {
        const vote = ((current === null || current === void 0 ? void 0 : current.personal_ratings) || []).find(r => r.participant_id === person.id);
        const row = el('li');
        row.append(el('span', person.name + (person.id === participantId ? ' (deg)' : '')));
        const score = el('span', vote !== null && vote !== void 0 && vote.rating ? '★'.repeat(vote.rating) + '☆'.repeat(5 - vote.rating) : 'Ikke vurdert', 'person-score');
        if (vote !== null && vote !== void 0 && vote.rating) score.setAttribute('aria-label', vote.rating + ' av 5 stjerner');
        row.append(score);
        list.append(row);
      }
      summary.append(list);
    }
    if ((current === null || current === void 0 ? void 0 : current.rating) != null) summary.append(el('p', 'Tidligere fellesvurdering: ' + '★'.repeat(current.rating) + '☆'.repeat(5 - current.rating), 'legacy-rating'));
  }
}
async function setRating(id, rating) {
  if (pending.has(id) || !states.has(id) || !selectedParticipant()) return;
  const voterId = participantId;
  pending.add(id);
  epoch++;
  ratingErrors.delete(id);
  syncRatingWidgets();
  $('feedback').textContent = '';
  try {
    var _myRating4;
    const res = await fetchWithTimeout(API, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        id,
        rating,
        participant_id: voterId,
        rating_revision: ((_myRating4 = myRating(states.get(id))) === null || _myRating4 === void 0 ? void 0 : _myRating4.rating_revision) || 0
      })
    });
    const data = await res.json();
    if (data.card) states.set(id, data.card);
    if (!res.ok) throw Error(data.error || 'Kunne ikke lagre stjernene. Prøv igjen.');
    syncMessage('● Stjernevurderingen er lagret for alle');
  } catch (e) {
    const message = e.name === 'TimeoutError' ? 'Kunne ikke bekrefte stjernevurderingen. Henter felles vurdering på nytt.' : e.message;
    ratingErrors.set(id, message);
    $('feedback').textContent = message;
    syncMessage('Stjernevurderingen må kontrolleres', true);
  } finally {
    pending.delete(id);
    epoch++;
    lastSignature = '';
    render();
    syncRatingWidgets();
    await poll();
  }
}
function buildNoteEditor(c, container) {
  const current = states.get(c.id),
    draft = noteDrafts.get(c.id);
  const section = el('section', null, 'note-editor');
  const label = el('label', 'Felles notat');
  const input = el('textarea');
  input.id = 'caseNotes';
  input.maxLength = 5000;
  input.rows = 5;
  input.placeholder = 'Skriv vurderinger, spørsmål eller neste steg …';
  input.value = draft ? draft.text : (current === null || current === void 0 ? void 0 : current.notes) || '';
  label.htmlFor = input.id;
  label.append(input);
  const hint = el('p', 'Lagres for alle som bruker tavlen. Maks 5000 tegn.', 'note-hint');
  const message = el('p', null, 'note-message');
  message.setAttribute('role', 'status');
  const save = el('button', 'Lagre notat');
  save.type = 'button';
  const conflict = el('div', null, 'note-conflict');
  conflict.hidden = true;
  const remote = el('pre');
  const reload = el('button', 'Erstatt utkastet med felles notat');
  reload.type = 'button';
  conflict.append(el('p', 'Felles notat er endret. Sammenlign med teksten din før du fortsetter:'), remote, reload);
  section.append(label, hint, save, message, conflict);
  container.append(section);
  noteEditor = {
    id: c.id,
    input,
    message,
    save,
    conflict,
    remote,
    saving: false,
    revision: draft ? draft.revision : (current === null || current === void 0 ? void 0 : current.note_revision) || 0
  };
  input.oninput = () => {
    noteDrafts.set(c.id, {
      text: input.value,
      revision: noteEditor.revision
    });
    message.textContent = 'Ulagrede endringer';
    syncNoteEditor();
  };
  save.onclick = () => saveNote(noteEditor);
  reload.onclick = () => {
    const state = states.get(c.id);
    if (!state) return;
    noteDrafts.delete(c.id);
    input.value = state.notes || '';
    noteEditor.revision = state.note_revision || 0;
    message.textContent = 'Felles notat hentet';
    syncNoteEditor();
  };
  syncNoteEditor();
}
function syncNoteEditor() {
  const editor = noteEditor;
  if (!editor) return;
  const current = states.get(editor.id);
  if (!current) return;
  const draft = noteDrafts.get(editor.id);
  if (!draft && !editor.saving) {
    editor.input.value = current.notes || '';
    editor.revision = current.note_revision || 0;
  }
  const conflict = !!draft && editor.revision !== (current.note_revision || 0);
  editor.conflict.hidden = !conflict;
  editor.remote.textContent = current.notes || '(Tomt notat)';
  editor.input.disabled = editor.saving || !ready;
  editor.save.disabled = editor.saving || !ready || !draft || conflict;
  if (conflict) editor.message.textContent = 'Endret av en annen bruker. Din tekst er beholdt.';
}
async function saveNote(editor) {
  if (editor.saving || !noteDrafts.has(editor.id)) return;
  editor.saving = true;
  pending.add(editor.id);
  epoch++;
  syncNoteEditor();
  editor.message.textContent = 'Lagrer …';
  try {
    const res = await fetchWithTimeout(API, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        id: editor.id,
        notes: editor.input.value,
        note_revision: editor.revision
      })
    });
    const data = await res.json();
    if (data.card) states.set(editor.id, data.card);
    if (!res.ok) throw Error(data.error || 'Kunne ikke lagre notatet. Prøv igjen.');
    noteDrafts.delete(editor.id);
    editor.revision = data.card.note_revision;
    editor.message.textContent = 'Notatet er lagret for alle';
  } catch (e) {
    editor.message.textContent = e.name === 'TimeoutError' ? 'Kunne ikke bekrefte lagring. Teksten din er beholdt.' : e.message;
  } finally {
    editor.saving = false;
    pending.delete(editor.id);
    epoch++;
    lastSignature = '';
    syncNoteEditor();
    await poll();
  }
}
async function poll() {
  if (polling || pending.size) return;
  polling = true;
  const startEpoch = epoch;
  try {
    var _res$headers;
    const res = await fetchWithTimeout(API, {
      cache: 'no-store',
      headers: boardEtag ? {
        'If-None-Match': boardEtag
      } : {}
    });
    if (res.status === 304) {
      syncMessage('● Felles tavle · Synkronisert ' + new Date().toLocaleTimeString('nb-NO'));
      return;
    }
    if (!res.ok) {
      const problem = await res.json();
      throw Error(problem.error || 'Frakoblet · Prøver igjen automatisk');
    }
    const data = await res.json();
    if (!Array.isArray(data.cards) || cases.some(c => !data.cards.some(r => r.case_id === c.id))) throw Error();
    if (startEpoch !== epoch || pending.size) return;
    boardEtag = ((_res$headers = res.headers) === null || _res$headers === void 0 ? void 0 : _res$headers.get('ETag')) || '';
    participants = Array.isArray(data.participants) ? data.participants : [];
    syncParticipantView();
    const signature = JSON.stringify({
      cards: data.cards,
      participants
    });
    states = new Map(data.cards.map(c => [c.case_id, c]));
    ready = true;
    if (signature !== lastSignature) {
      lastSignature = signature;
      render();
    }
    syncNoteEditor();
    syncRatingWidgets();
    syncMessage('● Felles tavle · Synkronisert ' + new Date().toLocaleTimeString('nb-NO'));
  } catch (error) {
    syncMessage(error.name === 'TimeoutError' ? 'Frakoblet · Prøver igjen automatisk' : error.message || 'Frakoblet · Prøver igjen automatisk', true);
  } finally {
    polling = false;
  }
}
async function move(id, status) {
  if (pending.has(id) || !states.has(id)) return;
  pending.add(id);
  epoch++;
  render();
  $('feedback').textContent = '';
  try {
    const res = await fetchWithTimeout(API, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        id,
        status,
        revision: states.get(id).revision
      })
    });
    const data = await res.json();
    if (data.card) states.set(id, data.card);
    if (!res.ok) throw Error(data.error || 'Kunne ikke lagre. Prøv igjen.');
    syncMessage('● Endringen er lagret for alle');
  } catch (e) {
    $('feedback').textContent = e.name === 'TimeoutError' ? 'Ukjent lagringsresultat. Henter felles status på nytt.' : e.message;
    syncMessage('Endringen må kontrolleres', true);
  } finally {
    pending.delete(id);
    epoch++;
    lastSignature = '';
    render();
    await poll();
  }
}
$('participantForm').onsubmit = registerParticipant;
window.addEventListener('storage', e => {
  if (e.key === 'esParticipantId') {
    participantId = e.newValue || '';
    syncParticipantView();
    render();
  }
});
syncParticipantView();
$('search').oninput = render;
$('rating').onchange = render;
$('year').onchange = render;
$('sort').onchange = render;
for (const [id, list] of [['boardView', false], ['listView', true]]) $(id).onclick = () => {
  $('board').classList.toggle('list', list);
  $('boardView').setAttribute('aria-pressed', !list);
  $('listView').setAttribute('aria-pressed', list);
  render();
};
$('closeDetail').onclick = closeDetail;
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && $('detail').hasAttribute('open')) closeDetail();
});
$('detail').addEventListener('click', e => {
  const dialog = $('detail');
  if (e.target !== dialog) return;
  const bounds = dialog.getBoundingClientRect();
  if (e.clientX < bounds.left || e.clientX > bounds.right || e.clientY < bounds.top || e.clientY > bounds.bottom) closeDetail();
});
let loadingCases = false;
async function refresh() {
  if (loadingCases) return;
  if (!cases.length) {
    loadingCases = true;
    try {
      const res = await fetchWithTimeout('/es-kartlegging/cases.json');
      if (!res.ok) throw Error();
      const data = await res.json();
      if (!Array.isArray(data) || !data.length) throw Error();
      cases = data;
      render();
      $('feedback').textContent = '';
    } catch (e) {
      cases = [];
      console.error('ES case load:', e);
      syncMessage('Kunne ikke hente idebanken · Prøver igjen', true);
      $('feedback').textContent = 'Kunne ikke hente casene. Prøver igjen automatisk.';
      return;
    } finally {
      loadingCases = false;
    }
  }
  await poll();
}
(async () => {
  setInterval(() => {
    if (document.visibilityState !== 'hidden') return refresh();
  }, 2000);
  window.addEventListener('pageshow', refresh);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) refresh();
  });
  await refresh();
  try {
    const r = await fetchWithTimeout('/es-kartlegging/reports.json');
    if (!r.ok) throw Error();
    const reports = await r.json();
    replaceChildren($('reportCatalog'), el('p', reports.length + ' rapportfiler fra årets syretester. Overlapp kobles til samme case.'));
    for (const r of reports) $('reportCatalog').append(el('div', r.file + (r.caseId ? ' · Koblet til case' : ' · Ikke sikkert koblet'), 'report'));
  } catch {
    $('reportCatalog').textContent = 'Rapportoversikten oppdateres.';
  }
})();
