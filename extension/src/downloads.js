// Every save job, newest first, with each file's progress and a link to its card. Updates live.
import { ext } from './ext.js';
import { getServerUrl } from './api.js';

const $ = (id) => document.getElementById(id);
const ACTIVE = new Set(['queued', 'running']);
const LABELS = {
  queued: 'Waiting',
  preparing: 'Preparing…',
  importing: 'nodeck is downloading…',
  downloading: 'Downloading…',
  uploading: 'Sending to nodeck…',
  tagging: 'Adding tags…',
};
const MODES = { cards: 'cards', comic: 'comic', set: 'set' };
let filter = 'all';
let jobs = [];
let serverUrl = '';
let scheduled = false;
/** Preview images by URL, reused between renders so they do not reload on every update. */
const images = new Map();

init();

async function init() {
  serverUrl = await getServerUrl();
  for (const button of document.querySelectorAll('[data-filter]')) button.addEventListener('click', () => {
    filter = button.dataset.filter;
    for (const other of document.querySelectorAll('[data-filter]')) other.setAttribute('aria-pressed', String(other === button));
    render();
  });
  $('clear').addEventListener('click', () => send('clearFinished'));
  ext.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && Object.keys(changes).some((key) => key.startsWith('job:'))) load();
  });
  await load();
}

async function send(type, extra = {}) {
  const answer = await ext.runtime.sendMessage({ type, ...extra });
  if (!answer?.ok) alert(answer?.error ?? 'The extension did not answer.');
  return answer?.result;
}

async function load() {
  const all = await ext.storage.local.get(null);
  jobs = Object.entries(all).filter(([key]) => key.startsWith('job:')).map(([, job]) => job)
    .sort((a, b) => b.createdAt - a.createdAt);
  // A timer, not requestAnimationFrame: that does not run while the tab is in the background.
  if (!scheduled) { scheduled = true; setTimeout(() => { scheduled = false; render(); }, 60); }
}

function render() {
  const shown = jobs.filter((job) => filter === 'all' || (filter === 'active' ? ACTIVE.has(job.status) : job.status === filter));
  const files = jobs.flatMap((job) => job.items);
  const waiting = files.filter((item) => item.status !== 'done' && item.status !== 'failed').length;
  $('summary').textContent = waiting ? `${waiting} file${waiting === 1 ? '' : 's'} to go` : jobs.length ? 'All done' : '';
  $('empty').hidden = shown.length > 0;
  $('empty').textContent = jobs.length ? 'Nothing here with this filter.' : 'Nothing saved yet. Use the nodeck button on a page to save images and videos.';
  $('jobs').replaceChildren(...shown.map(jobNode));
  $('clear').disabled = !jobs.some((job) => job.status === 'done');
}

function jobNode(job) {
  const li = document.createElement('li');
  li.className = 'job';
  const done = job.items.filter((item) => item.status === 'done').length;
  const failed = job.items.filter((item) => item.status === 'failed').length;

  const head = document.createElement('div');
  head.className = 'job-head';
  const title = document.createElement('h2');
  const pageLink = link(job.pageUrl, job.title || job.pageTitle || hostOf(job.pageUrl));
  title.append(pageLink);
  const state = document.createElement('span');
  state.className = `state ${job.status}`;
  state.textContent = job.status === 'running' ? (job.step ?? `Saving ${done} of ${job.items.length}`)
    : job.status === 'queued' ? 'Waiting' : job.status === 'done' ? 'Saved' : `${failed} failed`;
  const meta = document.createElement('span');
  meta.className = 'meta';
  meta.textContent = `${hostOf(job.pageUrl)} · ${job.items.length} file${job.items.length === 1 ? '' : 's'} as ${MODES[job.mode] ?? job.mode} · ${new Date(job.createdAt).toLocaleString()}`;
  const actions = document.createElement('div');
  actions.className = 'actions';
  if (job.collectionId) actions.append(link(cardUrl(job, job.collectionId), `Open the ${job.mode} ↗`));
  if (job.status === 'failed') actions.append(button('Retry failed', () => send('retryJob', { jobId: job.id })));
  if (job.status !== 'running') actions.append(button('Remove', () => send('removeJob', { jobId: job.id })));
  head.append(title, state, meta, actions);

  const bar = document.createElement('div');
  bar.className = `progress${job.status === 'running' && done === 0 ? ' busy' : ''}`;
  const fill = document.createElement('div');
  fill.style.width = `${Math.round((done / job.items.length) * 100)}%`;
  bar.append(fill);

  const list = document.createElement('ol');
  list.className = 'files';
  list.append(...job.items.map((item, index) => fileNode(job, item, index)));
  li.append(head, bar, list);
  if (job.error && job.status === 'failed') {
    const error = document.createElement('small');
    error.className = 'status error';
    error.textContent = job.error;
    li.append(error);
  }
  return li;
}

function fileNode(job, item, index) {
  const li = document.createElement('li');
  li.className = 'file';
  const thumb = document.createElement('div');
  thumb.className = 'thumb';
  // Once saved, nodeck's own preview; before that, the preview the page showed.
  const src = item.cardId ? `${job.serverUrl ?? serverUrl}/api/cards/${item.cardId}/preview` : item.thumbUrl;
  if (src) thumb.append(image(src, item));
  else thumb.textContent = item.mediaType === 'image' ? `#${index + 1}` : '▶';
  const text = document.createElement('small');
  li.append(thumb, text);
  if (item.status === 'done') {
    text.className = 'done';
    text.append(link(cardUrl(job, item.cardId), item.note ? `✓ Saved (${item.note}) ↗` : '✓ Saved ↗'));
  } else if (item.status === 'failed') {
    text.className = 'failed';
    text.textContent = `✗ ${item.message ?? 'Failed'}`;
    if (job.status !== 'running') li.append(button('Retry', () => send('retryItem', { jobId: job.id, key: item.key })));
  } else {
    const { loaded = 0, total = 0 } = item.progress ?? {};
    text.textContent = item.status === 'downloading' && loaded
      ? `Downloading ${total ? `${Math.round((loaded / total) * 100)}%` : formatSize(loaded)}`
      : LABELS[item.status] ?? item.status;
    if (item.status !== 'queued') {
      const bar = document.createElement('div');
      bar.className = `bar-mini${total ? '' : ' busy'}`;
      const fill = document.createElement('div');
      if (total) fill.style.width = `${Math.round((loaded / total) * 100)}%`;
      bar.append(fill);
      li.append(bar);
    }
  }
  return li;
}

function image(src, item) {
  let img = images.get(src);
  if (!img) {
    img = document.createElement('img');
    img.src = src;
    img.alt = '';
    img.loading = 'lazy';
    img.addEventListener('error', () => { img.replaceWith(document.createTextNode(item.mediaType === 'image' ? '' : '▶')); });
    images.set(src, img);
  }
  return img;
}

function button(text, onClick) {
  const element = document.createElement('button');
  element.type = 'button';
  element.textContent = text;
  element.addEventListener('click', onClick);
  return element;
}

function link(href, text) {
  const a = document.createElement('a');
  a.href = href;
  a.target = '_blank';
  a.rel = 'noopener';
  a.textContent = text;
  return a;
}

const cardUrl = (job, id) => `${job.serverUrl ?? serverUrl}/cards/${id}`;

function hostOf(url) {
  try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return ''; }
}

function formatSize(bytes) {
  return bytes > 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.ceil(bytes / 1024)} KB`;
}
