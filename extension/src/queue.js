// The download queue: every Save becomes a job kept in storage.local (`job:<id>`), so it survives the
// popup closing, the tab navigating away and the service worker restarting. Jobs run one after another,
// a few files at a time; an interrupted file is retried with the same idempotency key, so nodeck never
// creates it twice. The Downloads page (downloads.html) and the popup read the same records.
import { ext } from './ext.js';
import { Nodeck } from './api.js';
import { downloadRaw, prepareFile } from './files.js';

const ITEM_CONCURRENCY = 4;
const IN_FLIGHT = new Set(['preparing', 'importing', 'downloading', 'uploading', 'tagging']);
const KEEP_FINISHED = 300;
let pumping = null;

const jobKey = (id) => `job:${id}`;
const putJob = (job) => ext.storage.local.set({ [jobKey(job.id)]: job });
export const getJob = async (id) => (await ext.storage.local.get(jobKey(id)))[jobKey(id)] ?? null;

export async function listJobs() {
  const all = await ext.storage.local.get(null);
  return Object.entries(all).filter(([key]) => key.startsWith('job:')).map(([, job]) => job)
    .sort((a, b) => b.createdAt - a.createdAt);
}

/** Turns the popup's choice for a tab into a queued job. */
export async function enqueue(state) {
  const chosen = state.items.filter((item) => item.selected && item.url);
  if (chosen.length === 0) throw new Error('Choose at least one file.');
  const job = {
    id: crypto.randomUUID(),
    createdAt: Date.now(),
    tabId: state.tabId,
    pageUrl: state.pageUrl,
    pageTitle: state.pageTitle || state.title || '',
    title: state.title,
    tags: state.tags,
    source: state.source,
    mode: state.mode,
    needsSession: !!state.needsSession,
    collectionKey: crypto.randomUUID(),
    status: 'queued',
    items: chosen.map((item) => ({
      key: crypto.randomUUID(),
      browserKey: crypto.randomUUID(),
      url: item.url,
      fallbackUrl: item.fallbackUrl ?? null,
      thumbUrl: item.thumbUrl ?? null,
      mediaType: item.mediaType ?? 'image',
      frames: item.frames ?? null,
      status: 'queued',
      progress: null,
      message: null,
      cardId: null,
    })),
  };
  await putJob(job);
  await prune();
  pump();
  return job;
}

export async function retryItem(jobId, key) {
  const job = await getJob(jobId);
  if (!job || job.status === 'running') return job;
  const item = job.items.find((candidate) => candidate.key === key);
  if (item && item.status === 'failed') Object.assign(item, { status: 'queued', message: null, progress: null, serverFailed: null });
  job.status = 'queued';
  job.error = null;
  await putJob(job);
  pump();
  return job;
}

export async function retryJob(jobId) {
  const job = await getJob(jobId);
  if (!job || job.status === 'running') return job;
  for (const item of job.items)
    if (item.status === 'failed') Object.assign(item, { status: 'queued', message: null, progress: null, serverFailed: null });
  job.status = 'queued';
  job.error = null;
  await putJob(job);
  pump();
  return job;
}

export async function removeJob(jobId) {
  const job = await getJob(jobId);
  if (job?.status === 'running') throw new Error('This job is running; wait for it to finish.');
  await ext.storage.local.remove(jobKey(jobId));
  await updateBadge();
}

export async function clearFinished() {
  const done = (await listJobs()).filter((job) => job.status === 'done');
  await ext.storage.local.remove(done.map((job) => jobKey(job.id)));
  await updateBadge();
  return done.length;
}

async function prune() {
  const finished = (await listJobs()).filter((job) => job.status === 'done');
  if (finished.length > KEEP_FINISHED) await ext.storage.local.remove(finished.slice(KEEP_FINISHED).map((job) => jobKey(job.id)));
}

/** Runs queued jobs; called when a job is added and whenever the service worker starts. */
export function pump() {
  if (!pumping) pumping = run().finally(() => { pumping = null; });
  return pumping;
}

async function run() {
  const keepAlive = setInterval(() => ext.runtime.getPlatformInfo().catch(() => {}), 20_000);
  try {
    for (;;) {
      const next = (await listJobs()).filter((job) => job.status === 'queued' || job.status === 'running')
        .sort((a, b) => a.createdAt - b.createdAt)[0];
      if (!next) break;
      await runJob(next);
    }
  } finally {
    clearInterval(keepAlive);
    await updateBadge();
  }
}

/** The number of files still to save, on the toolbar button. */
export async function updateBadge() {
  const waiting = (await listJobs()).flatMap((job) => job.items)
    .filter((item) => item.status === 'queued' || IN_FLIGHT.has(item.status)).length;
  try {
    await ext.action.setBadgeBackgroundColor({ color: '#ea580c' });
    await ext.action.setBadgeText({ text: waiting ? String(waiting) : '' });
  } catch { /* badge is optional */ }
}

async function runJob(job) {
  // Work cut short by a restart starts again; the keys make nodeck return the card it already made.
  for (const item of job.items) if (IN_FLIGHT.has(item.status)) Object.assign(item, { status: 'queued', progress: null });
  job.status = 'running';
  job.startedAt ??= Date.now();
  job.error = null;
  await putJob(job);
  await updateBadge();
  const write = throttle(() => putJob(job), 250);
  try {
    const api = await Nodeck.fromSettings();
    job.serverUrl = api.baseUrl;
    const catalog = resolveCatalog(api, job);
    const several = job.mode === 'cards' && job.items.length > 1;
    let next = 0;
    const worker = async () => {
      while (next < job.items.length) {
        const index = next++;
        const item = job.items[index];
        if (item.status !== 'queued') continue;
        try {
          const title = job.mode === 'cards' ? (several && job.title ? `${job.title} (${index + 1})` : job.title) || null : null;
          await saveItem(api, job, item, title, write);
          if (job.mode === 'cards') {
            item.status = 'tagging';
            write();
            item.catalogWarnings = await applyCatalog(api, await catalog, item.cardId);
          }
          item.status = 'done';
          item.message = null;
        } catch (error) {
          item.status = 'failed';
          item.message = error.message ?? String(error);
        }
        item.progress = null;
        write();
        updateBadge();
      }
    };
    await Promise.all(Array.from({ length: ITEM_CONCURRENCY }, worker));
    await write.flush();

    const failed = job.items.filter((item) => item.status !== 'done');
    if (failed.length) {
      job.status = 'failed';
      job.error = `${failed.length} of ${job.items.length} not saved.`;
    } else if (job.mode === 'cards') {
      job.status = 'done';
    } else {
      job.step = `Making the ${job.mode}…`;
      await putJob(job);
      const card = await api.createCollection(job.mode, job.title, job.items.map((item) => item.cardId), job.collectionKey);
      job.collectionId = card.id;
      job.step = 'Adding tags and source…';
      await putJob(job);
      job.catalogWarnings = await applyCatalog(api, await catalog, card.id);
      job.status = 'done';
    }
  } catch (error) {
    job.status = 'failed';
    job.error = error.message ?? String(error);
  } finally {
    job.step = null;
    job.finishedAt = Date.now();
    await write.flush?.();
    await putJob(job);
  }
}

/**
 * One file: nodeck downloads it itself when it can (the bytes do not pass through the browser);
 * otherwise, or for sites that serve files only to the logged-in browser, the browser sends it.
 * An animation (frames zip + delays) is turned into an MP4 by nodeck either way.
 */
async function saveItem(api, job, item, title, write) {
  item.status = 'preparing';
  item.message = null;
  write();
  const ugoira = item.mediaType === 'ugoira';
  if (!job.needsSession && /^https?:/.test(item.url) && !item.serverFailed) {
    item.status = 'importing';
    item.via = 'server';
    write();
    try {
      const request = { url: item.url, referer: job.pageUrl, pageUrl: job.pageUrl, title };
      const card = ugoira
        ? await api.importUgoira({ ...request, frames: item.frames }, item.key)
        : await api.importUrl(request, item.key);
      item.cardId = card.id;
      return;
    } catch (error) {
      if (error.status === 413) throw error;
      // nodeck could not get it (a refused or private address, an old nodeck, a file type to convert): send it from here.
      item.serverFailed = error.message;
    }
  }
  item.via = 'browser';
  const onProgress = (progress) => {
    item.status = 'downloading';
    item.progress = progress;
    write();
  };
  const file = ugoira ? await downloadRaw(item, job, onProgress) : await prepareFile(item, job, onProgress);
  item.status = 'uploading';
  item.progress = null;
  write();
  const card = ugoira
    ? await api.uploadUgoira(file.blob, file.fileName, item.frames, title, item.browserKey)
    : await api.uploadMedia(file.blob, file.fileName, title, item.browserKey);
  item.cardId = card.id;
  // The full file could not be downloaded; the copy the page shows was saved instead.
  item.note = file.usedFallback ? 'smaller copy' : null;
}

/** Looks up (or creates) every tag and the source once per job, a few at a time. */
async function resolveCatalog(api, job) {
  const warnings = [];
  const tagIds = [];
  await pool(job.tags ?? [], 6, async (tag) => {
    try { tagIds.push((await api.ensureTag(tag)).id); } catch (error) { warnings.push(`tag “${tag.name}”: ${error.message}`); }
  });
  let source = null;
  const name = job.source?.name?.trim();
  if (name) {
    try { source = await api.ensureSource(name); } catch (error) { warnings.push(`source: ${error.message}`); }
  }
  return { tagIds, sourceId: source?.id ?? null, sourceUrl: job.source?.url ?? '', warnings };
}

async function applyCatalog(api, catalog, cardId) {
  const warnings = [...catalog.warnings];
  await pool(catalog.tagIds, 6, async (tagId) => {
    try { await api.setCardTag(cardId, tagId); } catch (error) { warnings.push(error.message); }
  });
  if (catalog.sourceId) {
    try {
      await api.setCardSource(cardId, catalog.sourceId, /^https?:\/\//i.test(catalog.sourceUrl) ? catalog.sourceUrl : '');
    } catch (error) { warnings.push(`source: ${error.message}`); }
  }
  return [...new Set(warnings)];
}

async function pool(values, size, fn) {
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(size, values.length) }, async () => {
    while (next < values.length) await fn(values[next++]);
  }));
}

function throttle(fn, wait) {
  let timer = null;
  let last = Promise.resolve();
  const run = () => { timer = null; last = fn(); return last; };
  const throttled = () => { if (!timer) timer = setTimeout(run, wait); };
  throttled.flush = async () => { if (timer) { clearTimeout(timer); await run(); } else await last; };
  return throttled;
}
