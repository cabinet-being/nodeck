// Downloads a file in the browser (when nodeck cannot fetch it itself) and makes it uploadable.
import { ext } from './ext.js';

const SIGNATURES = [
  { type: 'image/jpeg', ext: 'jpg', test: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  { type: 'image/png', ext: 'png', test: (b) => b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 },
  { type: 'image/gif', ext: 'gif', test: (b) => b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46 },
  { type: 'image/webp', ext: 'webp', test: (b) => ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 12) === 'WEBP' },
  { type: 'video/webm', ext: 'webm', test: (b) => b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3 },
  { type: 'video/quicktime', ext: 'mov', test: (b) => ascii(b, 4, 8) === 'ftyp' && ascii(b, 8, 10) === 'qt' },
  { type: 'video/mp4', ext: 'mp4', test: (b) => ascii(b, 4, 8) === 'ftyp' && !/^(avif|avis|heic|heix|mif1)/.test(ascii(b, 8, 12)) },
];

function ascii(bytes, start, end) {
  return String.fromCharCode(...bytes.slice(start, end));
}

/** Downloads item.url (or its fallback) with progress, then checks or converts the format. */
export async function prepareFile(item, job, onProgress) {
  const { blob, url, usedFallback } = await fetchAny(item, job, onProgress);
  return { ...await normalize(blob, url), usedFallback };
}

/** Downloads the file as it is (an animation's frames zip), without checking the format. */
export async function downloadRaw(item, job, onProgress) {
  const { blob, url, usedFallback } = await fetchAny({ ...item, fallbackUrl: null }, job, onProgress);
  return { blob, fileName: fileName(url, 'zip'), usedFallback };
}

/** A download that sends nothing for this long is given up, so the smaller copy can be tried. */
const STALL_MS = 45_000;

async function fetchAny(item, job, onProgress) {
  const errors = [];
  for (const url of [item.url, item.fallbackUrl].filter(Boolean)) {
    const ways = url.startsWith('blob:') ? [viaPage] : [direct, viaPage];
    let first = null;
    for (const way of ways) {
      try {
        return { blob: await way(url, job, onProgress), url, usedFallback: url !== item.url };
      } catch (error) { first ??= error; }
    }
    // The extension's own attempt says why (status, timeout); the page's attempt rarely adds anything.
    errors.push(first?.message ?? 'failed');
  }
  if (errors.length < 2) throw new Error(errors[0] ?? 'Could not download the file.');
  throw new Error(`Full file: ${errors[0]} Smaller copy: ${errors[1]}`);
}

/** The extension's own request: cookies of the site are sent, and the page is set as Referer by a session rule. */
async function direct(url, state, onProgress) {
  const abort = new AbortController();
  let timer = setTimeout(() => abort.abort(), STALL_MS);
  const restart = () => { clearTimeout(timer); timer = setTimeout(() => abort.abort(), STALL_MS); };
  try {
    const response = await fetch(url, { credentials: 'include', signal: abort.signal });
    if (!response.ok) throw new Error(`The site answered ${response.status}.`);
    restart();
    const total = Number(response.headers.get('Content-Length')) || 0;
    if (!response.body) return await response.blob();
    const reader = response.body.getReader();
    const chunks = [];
    let loaded = 0;
    onProgress({ loaded, total });
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      restart();
      chunks.push(value);
      loaded += value.length;
      onProgress({ loaded, total });
    }
    return new Blob(chunks, { type: response.headers.get('Content-Type') ?? '' });
  } catch (error) {
    if (abort.signal.aborted) throw new Error(`The site sent nothing for ${STALL_MS / 1000} seconds.`);
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

/** Through the page itself (its cookies and origin); also the only way to read blob: URLs. */
async function viaPage(url, job, onProgress) {
  if (job.tabId == null) throw new Error('The page is no longer open.');
  onProgress({ loaded: 0, total: 0 });
  const [result] = await ext.scripting.executeScript({
    target: { tabId: job.tabId, frameIds: [0] },
    func: (fileUrl) => globalThis.nodeckPage?.fetchAsDataUrl(fileUrl),
    args: [url],
  });
  if (!result?.result) throw new Error('The page could not download the file.');
  return await (await fetch(result.result)).blob();
}

/** nodeck accepts JPEG, PNG, WebP, GIF, MP4, WebM and MOV; other images (AVIF, BMP, SVG…) become PNG. */
async function normalize(blob, url) {
  if (blob.size === 0) throw new Error('The file is empty.');
  const head = new Uint8Array(await blob.slice(0, 16).arrayBuffer());
  let kind = SIGNATURES.find((signature) => signature.test(head));
  let file = kind ? new Blob([blob], { type: kind.type }) : null;
  if (!kind) {
    let bitmap;
    try { bitmap = await createImageBitmap(blob); } catch {
      throw new Error(`Unsupported file type (${blob.type || 'unknown'}).`);
    }
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    canvas.getContext('2d').drawImage(bitmap, 0, 0);
    bitmap.close();
    file = await canvas.convertToBlob({ type: 'image/png' });
    kind = SIGNATURES[1];
  }
  return { blob: file, type: kind.type, fileName: fileName(url, kind.ext) };
}

function fileName(url, extension) {
  let base = 'file';
  try {
    const last = decodeURIComponent(new URL(url).pathname.split('/').filter(Boolean).pop() ?? '');
    base = last.replace(/\.[a-z0-9]{2,5}$/i, '').replace(/[^\p{L}\p{N}._ -]+/gu, '_').slice(0, 80) || base;
  } catch { /* keep default */ }
  return `${base}.${extension}`;
}
