// Keeps one pick list per tab (what the popup shows and edits, in storage.session under `tab:<id>`) and
// hands each Save to the download queue (queue.js), which keeps working when the popup or tab is gone.
import { ext } from './ext.js';
import { clearFinished, enqueue, getJob, pump, removeJob, retryItem, retryJob, updateBadge } from './queue.js';

const MENU_MEDIA = 'nodeck-save-media';
const MENU_GALLERY = 'nodeck-collect-page';
const MENU_DOWNLOADS = 'nodeck-downloads';
const CONTEXTS = ['page', 'frame', 'image', 'video', 'audio', 'link', 'selection'];
const SMALL_SIDE = 200;
/** Requests from the context menu waiting for the popup to open (kept in memory: openPopup needs the click). */
const pending = new Map();

// Every start of the service worker picks up jobs that were queued or cut short.
pump();

ext.runtime.onInstalled.addListener(async ({ reason }) => {
  await ext.contextMenus.removeAll();
  ext.contextMenus.create({ id: MENU_MEDIA, title: 'Save to nodeck…', contexts: CONTEXTS });
  ext.contextMenus.create({ id: MENU_GALLERY, title: 'Save page images to nodeck…', contexts: CONTEXTS });
  ext.contextMenus.create({ id: MENU_DOWNLOADS, title: 'nodeck downloads', contexts: [...CONTEXTS, 'action'] });
  if (reason === 'install') ext.runtime.openOptionsPage();
});

ext.runtime.onStartup?.addListener(() => pump());

ext.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId === MENU_DOWNLOADS) { openDownloads(); return; }
  // Without an image or video under the click (a site's cover layer), the page finds what is under the pointer.
  const media = info.mediaType === 'image' || info.mediaType === 'video';
  const request = info.menuItemId === MENU_MEDIA
    ? { mode: 'single', srcUrl: media ? info.srcUrl : null, mediaType: media ? info.mediaType : null, frameId: info.frameId ?? 0 }
    : { mode: 'gallery', frameId: 0 };
  pending.set(tab.id, request);
  ext.storage.session.set({ [`pending:${tab.id}`]: request });
  openPopup(tab);
});

ext.tabs.onRemoved.addListener((tabId) => {
  pending.delete(tabId);
  ext.storage.session.remove([`tab:${tabId}`, `pending:${tabId}`]);
  ext.declarativeNetRequest.updateSessionRules({ removeRuleIds: [ruleIdFor(tabId)] }).catch(() => {});
});

function openDownloads() {
  return ext.tabs.create({ url: ext.runtime.getURL('src/downloads.html') });
}

async function openPopup(tab) {
  try {
    await ext.action.openPopup();
  } catch {
    // Browsers without action.openPopup (or with the window not focused): the same page in a small window.
    await ext.windows.create({
      url: ext.runtime.getURL(`src/popup.html?tab=${tab.id}&window=1`), type: 'popup', width: 800, height: 640,
    });
  }
}

ext.runtime.onMessage.addListener((message, sender, sendResponse) => {
  const handler = handlers[message?.type];
  if (!handler) return false;
  handler(message).then((result) => sendResponse({ ok: true, result }), (error) =>
    sendResponse({ ok: false, error: error?.message ?? String(error) }));
  return true;
});

const handlers = {
  /** The popup opened for a tab: a waiting menu request, the list it already has, or a fresh read of the page. */
  async open({ tabId }) {
    const stored = await ext.storage.session.get([`pending:${tabId}`, `tab:${tabId}`]);
    const request = pending.get(tabId) ?? stored[`pending:${tabId}`];
    pending.delete(tabId);
    if (request) {
      await ext.storage.session.remove(`pending:${tabId}`);
      return await scan(tabId, request);
    }
    const tab = await ext.tabs.get(tabId);
    const state = stored[`tab:${tabId}`];
    if (state && state.pageUrl === tab.url) return state;
    return await scan(tabId, { mode: 'gallery', frameId: 0 });
  },
  rescan: ({ tabId }) => scan(tabId, { mode: 'gallery', frameId: 0 }),
  /** Stores the popup's edits (selection, order, title, tags, source, mode). */
  async update({ tabId, changes }) {
    const state = await getState(tabId);
    if (!state) throw new Error('Nothing to save on this tab.');
    Object.assign(state, changes);
    await putState(tabId, state);
    return state;
  },
  /** Queues the chosen files; the popup can close and the tab can move on. */
  async save({ tabId }) {
    const state = await getState(tabId);
    if (!state) throw new Error('Nothing to save on this tab.');
    const job = await enqueue(state);
    state.lastJobId = job.id;
    // Chosen files are queued; the list starts again with nothing chosen.
    for (const item of state.items) item.selected = false;
    await putState(tabId, state);
    return { state, job };
  },
  job: ({ jobId }) => getJob(jobId),
  retryItem: ({ jobId, key }) => retryItem(jobId, key),
  retryJob: ({ jobId }) => retryJob(jobId),
  removeJob: ({ jobId }) => removeJob(jobId),
  clearFinished: () => clearFinished(),
  downloads: () => openDownloads(),
  badge: () => updateBadge(),
};

const getState = async (tabId) => (await ext.storage.session.get(`tab:${tabId}`))[`tab:${tabId}`] ?? null;
const putState = (tabId, state) => ext.storage.session.set({ [`tab:${tabId}`]: state });

// ---------- reading the page ----------

async function scan(tabId, { mode, srcUrl, mediaType, frameId }) {
  const tab = await ext.tabs.get(tabId);
  let page;
  try {
    const target = { tabId, frameIds: [frameId ?? 0] };
    await ext.scripting.executeScript({ target, files: ['src/sites.js', 'src/page.js'] });
    const hints = await readPageHints(target);
    const [result] = await ext.scripting.executeScript({
      target,
      func: (mode, srcUrl, mediaType, hints) => mode === 'single'
        ? globalThis.nodeckPage.describe(srcUrl, mediaType, hints)
        : globalThis.nodeckPage.collect(hints),
      args: [mode, srcUrl ?? null, mediaType ?? null, hints],
    });
    page = result?.result;
    if (!page) throw new Error('The page returned nothing.');
  } catch (error) {
    // Pages the extension cannot read (browser pages, the extension store, some PDFs).
    const host = safeHost(tab.url);
    page = {
      mode,
      pageUrl: tab.url ?? '',
      title: tab.title ?? '',
      tags: [],
      source: host ? { name: host, url: tab.url } : { name: '', url: '' },
      items: srcUrl ? [{ url: srcUrl, mediaType: mediaType ?? 'image', thumbUrl: srcUrl }] : [],
      warning: `Could not read this page (${error?.message ?? error}). Tags were not filled in.`,
    };
  }
  const items = (page.items ?? []).map((item) => {
    const small = item.tiny || (item.width && item.height && Math.min(item.width, item.height) < SMALL_SIDE);
    return {
      ...item,
      key: crypto.randomUUID(),
      browserKey: crypto.randomUUID(),
      selected: !!item.url && (page.mode === 'single' || !small),
      message: item.url ? null : item.error ?? 'Cannot be saved.',
    };
  });
  const state = {
    tabId,
    origin: page.mode,
    pageUrl: page.pageUrl || tab.url,
    pageTitle: tab.title ?? '',
    title: page.title ?? '',
    tags: page.tags ?? [],
    source: page.source ?? { name: '', url: '' },
    needsSession: !!page.needsSession,
    warning: page.warning ?? null,
    error: page.error ?? null,
    mode: 'cards',
    items,
    lastJobId: (await getState(tabId))?.lastJobId ?? null,
    scannedAt: Date.now(),
  };
  await putState(tabId, state);
  await allowReferer(tabId, state);
  return state;
}

/**
 * Data that only the page's own scripts hold: the video list of players that build their stream in
 * script (flashvars mediaDefinitions) and the X video files seen by x-hook.js.
 */
async function readPageHints(target) {
  try {
    const [result] = await ext.scripting.executeScript({
      target,
      world: 'MAIN',
      func: () => {
        const hints = {};
        try {
          for (const key of Object.keys(window)) {
            const definitions = key.startsWith('flashvars_') ? window[key]?.mediaDefinitions : null;
            if (Array.isArray(definitions)) {
              hints.mediaDefinitions = definitions.map((d) => ({ format: d.format, videoUrl: d.videoUrl, quality: d.quality }));
              break;
            }
          }
        } catch { /* ignore */ }
        try { if (window.__nodeckXMedia) hints.xMedia = JSON.parse(JSON.stringify(window.__nodeckXMedia)); } catch { /* ignore */ }
        return hints;
      },
    });
    return result?.result ?? {};
  } catch { return {}; }
}

const ruleIdFor = (tabId) => (Math.abs(tabId) % 1_000_000) + 1;

/** The extension's own requests for this tab's files (previews and downloads) carry the page as Referer. */
async function allowReferer(tabId, state) {
  const id = ruleIdFor(tabId);
  const hosts = [...new Set(state.items.flatMap((item) => [item.url, item.fallbackUrl, item.thumbUrl])
    .filter((url) => /^https?:/.test(url ?? '')).map((url) => new URL(url).hostname))];
  try {
    await ext.declarativeNetRequest.updateSessionRules({
      removeRuleIds: [id],
      addRules: hosts.length && /^https?:/.test(state.pageUrl) ? [{
        id,
        priority: 1,
        action: { type: 'modifyHeaders', requestHeaders: [{ header: 'referer', operation: 'set', value: state.pageUrl }] },
        condition: {
          requestDomains: hosts,
          initiatorDomains: [new URL(ext.runtime.getURL('')).hostname],
          resourceTypes: ['xmlhttprequest', 'image', 'media', 'other'],
        },
      }] : [],
    });
  } catch { /* previews may then be refused by hotlink protection; saving still tries nodeck first */ }
}

function safeHost(url) {
  try {
    const { protocol, hostname } = new URL(url);
    return /^https?:$/.test(protocol) ? hostname.replace(/^www\./, '') : null;
  } catch { return null; }
}

// Lets automated checks drive the same steps as the popup.
globalThis.nodeckHandlers = handlers;
