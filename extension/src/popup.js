// Toolbar popup: pick files from the current tab and queue them. The queue (queue.js) does the saving;
// the Downloads page shows every job. Tiles are updated in place, so clicks never land on a rebuilt node.
import { ext } from './ext.js';
import { getServerUrl } from './api.js';

const $ = (id) => document.getElementById(id);
const CATEGORIES = ['artist', 'character', 'copyright', 'general', 'meta'];
const DRAG_THRESHOLD = 6;
const params = new URLSearchParams(location.search);
let tabId = Number(params.get('tab')) || null;
let state = null;
let job = null;
let serverUrl = '';
/** Tile nodes by item key, reused between renders. */
const tiles = new Map();

if (params.get('window')) document.body.classList.add('window');
init().catch((error) => showError(error.message ?? String(error)));

async function init() {
  if (!tabId) [{ id: tabId }] = await ext.tabs.query({ active: true, currentWindow: true });
  serverUrl = await getServerUrl();
  wire();
  ext.storage.onChanged.addListener((changes, area) => {
    if (area === 'session' && changes[`tab:${tabId}`]?.newValue && !dragging) {
      state = changes[`tab:${tabId}`].newValue;
      render();
    }
    if (area === 'local' && state?.lastJobId && changes[`job:${state.lastJobId}`]) {
      job = changes[`job:${state.lastJobId}`].newValue ?? null;
      renderJob();
    }
  });
  state = await send('open');
  job = state.lastJobId ? await send('job', { jobId: state.lastJobId }) : null;
  render();
}

async function send(type, extra = {}) {
  const answer = await ext.runtime.sendMessage({ type, tabId, ...extra });
  if (!answer?.ok) throw new Error(answer?.error ?? 'The extension did not answer.');
  return answer.result;
}

function showError(message) {
  $('loading').hidden = false;
  $('loading').textContent = message;
  $('loading').className = 'notice warn';
}

/** Sends the popup's edits to the background, which keeps them for this tab. */
async function update(changes) {
  Object.assign(state, changes);
  render();
  state = await send('update', { changes });
}

// ---------- rendering ----------

function render() {
  if (!state) return;
  $('loading').hidden = true;
  $('main').hidden = false;
  $('page').textContent = hostOf(state.pageUrl);
  $('page').title = state.pageUrl;
  const notes = [state.error, state.warning].filter(Boolean).join(' ');
  $('warning').hidden = !notes;
  $('warning').textContent = notes;
  setValue('title', state.title);
  setValue('sourceName', state.source?.name ?? '');
  setValue('sourceUrl', /^https?:/.test(state.source?.url ?? '') ? state.source.url : '');
  for (const input of document.querySelectorAll('input[name="mode"]')) input.checked = input.value === state.mode;
  $('modeHint').textContent = state.mode === 'cards' ? 'Each file becomes its own card.'
    : state.mode === 'comic' ? 'Pages in the order shown.' : 'A group, in the order shown.';
  renderTags();
  renderTiles();
  renderSave();
  renderJob();
}

function setValue(id, value) {
  const input = $(id);
  if (document.activeElement !== input && input.value !== (value ?? '')) input.value = value ?? '';
}

function hostOf(url) {
  try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return ''; }
}

function renderTags() {
  $('tags').replaceChildren(...state.tags.map((tag, index) => {
    const chip = document.createElement('span');
    chip.className = `chip ${tag.category}`;
    chip.title = tag.category;
    const label = document.createElement('span');
    label.textContent = tag.category === 'custom' || tag.category === 'general' ? tag.name : `${tag.category}: ${tag.name}`;
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.textContent = '×';
    remove.setAttribute('aria-label', `Remove tag ${tag.name}`);
    remove.addEventListener('click', () => update({ tags: state.tags.filter((_, i) => i !== index) }));
    chip.append(label, remove);
    return chip;
  }));
  $('tagCount').textContent = state.tags.length ? `(${state.tags.length})` : '— none found';
}

function renderTiles() {
  const list = $('tiles');
  const keys = new Set(state.items.map((item) => item.key));
  for (const [key, node] of tiles) if (!keys.has(key)) { node.li.remove(); tiles.delete(key); }
  const chosen = state.items.filter((item) => item.selected);
  $('count').textContent = `${chosen.length} of ${state.items.filter((item) => item.url).length} chosen`;
  state.items.forEach((item, index) => {
    const node = tiles.get(item.key) ?? createTile(item);
    updateTile(node, item, index, chosen.indexOf(item) + 1);
    if (list.children[index] !== node.li) list.insertBefore(node.li, list.children[index] ?? null);
  });
}

const indexOfKey = (key) => state.items.findIndex((item) => item.key === key);

function createTile(item) {
  const li = document.createElement('li');
  li.dataset.key = item.key;
  const pick = document.createElement('button');
  pick.type = 'button';
  pick.className = 'pick';
  // A mouse click must not move focus: focusing a half-visible tile scrolls the list.
  pick.addEventListener('mousedown', (event) => event.preventDefault());
  pick.addEventListener('click', () => {
    const current = state.items[indexOfKey(item.key)];
    if (!current?.url) return;
    current.selected = !current.selected;
    update({ items: state.items });
  });
  if (item.thumbUrl) {
    const img = document.createElement('img');
    img.src = item.thumbUrl;
    img.alt = '';
    img.loading = 'lazy';
    img.draggable = false;
    img.addEventListener('error', () => img.replaceWith(placeholder(item)));
    pick.append(img);
  } else {
    pick.append(placeholder(item));
  }
  const badge = document.createElement('span');
  badge.className = 'badge';
  const kind = document.createElement('span');
  kind.className = 'kind';
  kind.textContent = item.mediaType === 'video' ? '▶ video' : item.mediaType === 'ugoira' ? '▶ animation' : '';
  kind.hidden = !kind.textContent;
  const text = document.createElement('small');
  const row = document.createElement('div');
  row.className = 'row';
  const earlier = smallButton('←', () => moveTo(indexOfKey(item.key), indexOfKey(item.key) - 1));
  const grip = smallButton('⠿', null);
  grip.className = 'grip';
  grip.title = 'Drag to move';
  const later = smallButton('→', () => moveTo(indexOfKey(item.key), indexOfKey(item.key) + 1));
  row.append(earlier, grip, later);
  li.append(pick, badge, kind, text, row);
  enableDrag(grip, li, item.key);
  const node = { li, pick, badge, text, earlier, later, grip, row };
  tiles.set(item.key, node);
  return node;
}

function updateTile(node, item, index, position) {
  const unsupported = !item.url;
  node.li.className = `tile ${unsupported ? 'unsupported' : item.selected ? 'selected' : 'unselected'}`;
  const label = `${item.mediaType === 'video' ? 'Video' : item.mediaType === 'ugoira' ? 'Animation' : 'Image'} ${index + 1}`;
  node.pick.setAttribute('aria-label', label);
  node.pick.setAttribute('aria-pressed', String(!!item.selected));
  node.pick.disabled = unsupported;
  node.pick.title = unsupported ? item.message : item.selected ? 'Chosen — click to leave out' : 'Click to choose';
  node.badge.hidden = !item.selected;
  node.badge.textContent = String(position);
  node.text.className = unsupported ? 'failed' : '';
  node.text.textContent = unsupported ? item.message ?? 'Cannot be saved' : item.width ? `${item.width}×${item.height}` : '';
  node.row.hidden = unsupported;
  node.earlier.disabled = index === 0;
  node.later.disabled = index === state.items.length - 1;
  node.earlier.setAttribute('aria-label', `Move ${label} earlier`);
  node.later.setAttribute('aria-label', `Move ${label} later`);
  node.grip.setAttribute('aria-label', `Drag ${label} to another place`);
}

function placeholder(item) {
  const span = document.createElement('span');
  span.className = 'ph';
  span.textContent = item.mediaType === 'video' ? '▶ video' : item.mediaType === 'ugoira' ? '▶ animation' : hostOf(item.url ?? '') || 'image';
  return span;
}

function smallButton(text, onClick) {
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = text;
  button.addEventListener('mousedown', (event) => event.preventDefault());
  if (onClick) button.addEventListener('click', onClick);
  return button;
}

function moveTo(from, to) {
  if (from < 0 || to < 0 || to >= state.items.length || from === to) return;
  const items = [...state.items];
  const [moved] = items.splice(from, 1);
  items.splice(to, 0, moved);
  update({ items });
}

// ---------- drag to reorder (handle only, after a small movement) ----------

let dragging = null;

function enableDrag(handle, li, key) {
  handle.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return;
    event.preventDefault();
    handle.setPointerCapture(event.pointerId);
    const start = { x: event.clientX, y: event.clientY };
    let active = false;
    let target = null;
    let scrollTimer = null;
    const list = $('tiles');
    const move = (moveEvent) => {
      const dx = moveEvent.clientX - start.x;
      const dy = moveEvent.clientY - start.y;
      if (!active) {
        if (Math.hypot(dx, dy) < DRAG_THRESHOLD) return;
        active = true;
        dragging = key;
        li.classList.add('dragging');
      }
      li.style.transform = `translate(${dx}px, ${dy}px)`;
      // The tile under the pointer (the dragged tile ignores the pointer while moving).
      const over = document.elementFromPoint(moveEvent.clientX, moveEvent.clientY)?.closest('.tile');
      if (target && target !== over) target.classList.remove('over');
      target = over && over !== li ? over : null;
      target?.classList.add('over');
      // Near the top or bottom edge, scroll the list.
      const box = list.getBoundingClientRect();
      const edge = moveEvent.clientY < box.top + 30 ? -12 : moveEvent.clientY > box.bottom - 30 ? 12 : 0;
      clearInterval(scrollTimer);
      if (edge) scrollTimer = setInterval(() => { list.scrollTop += edge; }, 30);
    };
    const end = () => {
      handle.removeEventListener('pointermove', move);
      handle.removeEventListener('pointerup', end);
      handle.removeEventListener('pointercancel', end);
      clearInterval(scrollTimer);
      li.style.transform = '';
      li.classList.remove('dragging');
      target?.classList.remove('over');
      const wasActive = active;
      dragging = null;
      if (wasActive && target) moveTo(indexOfKey(key), indexOfKey(target.dataset.key));
      else render();
    };
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', end);
    handle.addEventListener('pointercancel', end);
  });
}

// ---------- save and the last job ----------

function renderSave() {
  const chosen = state.items.filter((item) => item.selected && item.url);
  const word = state.mode === 'cards' ? (chosen.length === 1 ? 'as a card' : 'as cards') : `as a ${state.mode}`;
  $('save').disabled = chosen.length === 0;
  $('save').textContent = `Save ${chosen.length} ${word}`;
}

const LABELS = { queued: 'Waiting', running: 'Saving', done: 'Saved', failed: 'Not everything was saved' };

function renderJob() {
  const box = $('job');
  if (!job) { box.hidden = true; return; }
  box.hidden = false;
  const done = job.items.filter((item) => item.status === 'done').length;
  const failed = job.items.filter((item) => item.status === 'failed').length;
  const partial = job.items.reduce((sum, item) =>
    sum + (item.status !== 'done' && item.progress?.total ? item.progress.loaded / item.progress.total : 0), 0);
  $('jobBar').style.width = `${Math.round(((done + partial) / job.items.length) * 100)}%`;
  $('jobProgress').classList.toggle('busy', job.status === 'running' && done === 0 && partial === 0);
  const text = $('jobText');
  text.className = `status ${job.status === 'failed' ? 'error' : job.status === 'done' ? 'ok' : ''}`;
  text.replaceChildren(`${LABELS[job.status] ?? job.status}: ${done} of ${job.items.length}${failed ? `, ${failed} failed` : ''}. `);
  if (job.status === 'done') {
    const id = job.collectionId ?? job.items[0]?.cardId;
    if (id) text.append(link(`${job.serverUrl ?? serverUrl}/cards/${id}`,
      job.collectionId ? `Open the ${job.mode} ↗` : job.items.length === 1 ? 'Open the card ↗' : 'Open the first card ↗', 'cardLink'));
  }
}

function link(href, text, id) {
  const a = document.createElement('a');
  a.href = href;
  a.target = '_blank';
  a.rel = 'noopener';
  a.textContent = text;
  if (id) a.id = id;
  return a;
}

// ---------- editing ----------

function wire() {
  for (const input of document.querySelectorAll('input[name="mode"]'))
    input.addEventListener('change', () => update({ mode: input.value }));
  $('title').addEventListener('change', (event) => update({ title: event.target.value.trim() }));
  const source = () => update({ source: { name: $('sourceName').value.trim(), url: $('sourceUrl').value.trim() } });
  $('sourceName').addEventListener('change', source);
  $('sourceUrl').addEventListener('change', source);
  $('tagInput').addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' && event.key !== ',') return;
    event.preventDefault();
    addTag(event.target.value);
    event.target.value = '';
  });
  $('tagInput').addEventListener('blur', (event) => {
    if (event.target.value.trim()) { addTag(event.target.value); event.target.value = ''; }
  });
  $('all').addEventListener('click', () => update({ items: state.items.map((item) => ({ ...item, selected: !!item.url })) }));
  $('none').addEventListener('click', () => update({ items: state.items.map((item) => ({ ...item, selected: false })) }));
  $('reverse').addEventListener('click', () => update({ items: [...state.items].reverse() }));
  $('rescan').addEventListener('click', async () => {
    $('loading').hidden = false;
    $('loading').textContent = 'Reading the page…';
    state = await send('rescan');
    render();
  });
  for (const id of ['downloads', 'jobDownloads']) $(id).addEventListener('click', async (event) => {
    event.preventDefault();
    await send('downloads');
    if (!params.get('window')) window.close();
  });
  $('save').addEventListener('click', async () => {
    // Edits typed but not yet confirmed with Enter or leaving the field.
    await update({
      title: $('title').value.trim(),
      source: { name: $('sourceName').value.trim(), url: $('sourceUrl').value.trim() },
    });
    if ($('tagInput').value.trim()) { await addTag($('tagInput').value); $('tagInput').value = ''; }
    const result = await send('save');
    state = result.state;
    job = result.job;
    render();
  });
}

function addTag(text) {
  const match = text.match(/^\s*(\w+)\s*:\s*(.+)$/);
  const category = match && CATEGORIES.includes(match[1].toLowerCase()) ? match[1].toLowerCase() : 'custom';
  const name = (category === 'custom' ? text : match[2]).replace(/\s+/g, ' ').trim();
  if (!name || state.tags.some((tag) => tag.name.toLowerCase() === name.toLowerCase())) return Promise.resolve();
  return update({ tags: [...state.tags, { name, category }] });
}
