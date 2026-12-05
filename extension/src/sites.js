// Per-site rules for reading tags, the artist, the title and the full-size files from a page.
// Injected into the page next to page.js. To support a new site, add one entry below.
//
//   name        source name shown in nodeck (Sources)
//   hosts       host names; a rule matches the host itself and its subdomains
//   underscores true for booru sites, whose tag names use "_" instead of spaces
//   tags        { category: CSS selector } for tag links; category is one of
//               artist, character, copyright, general, meta (anything else becomes custom)
//   title(ctx)  title for the card or comic
//   info(ctx)   async; { title, tags: [{ name, category }], source: { name, url }, warning } for the page
//               or, when saving one file, for that file (ctx.srcUrl, ctx.element)
//   original(ctx)  async; URL of the full-size file for the image that was clicked (ctx.srcUrl), or an
//               item { url, mediaType, frames, thumbUrl } (an animation to build on the server)
//   fullImage(url) URL of the full-size file for a thumbnail URL (gallery pages)
//   video(ctx)  async; a downloadable video file for the <video> in ctx.element (or the page),
//               or { error } saying why there is none
//   needsSession   true when files are served only to the logged-in browser; they are then sent from
//               the browser instead of nodeck downloading them itself
//   collect(ctx)   async; the files of the page in order: [{ url, mediaType, fallbackUrl, thumbUrl, error }];
//               return null to use the generic collector (all <img> and <video> in page order)
//
// ctx = { doc, url (URL of the page), h (helpers from page.js), hints (data read from the page's
// own scripts), srcUrl, mediaType, element }. Rules are best effort: sites change their markup.
// The generic fallback (meta keywords, rel="tag" links, og:site_name) applies when a rule finds nothing.
(() => {
  const gelbooruTags = {
    artist: '.tag-type-artist a[href*="tags="]',
    character: '.tag-type-character a[href*="tags="]',
    copyright: '.tag-type-copyright a[href*="tags="]',
    general: '.tag-type-general a[href*="tags="]',
    meta: '.tag-type-metadata a[href*="tags="], .tag-type-meta a[href*="tags="]',
  };
  const linkByText = (doc, pattern) =>
    [...doc.querySelectorAll('a[href]')].find((a) => pattern.test(a.textContent.trim()))?.href ?? null;
  const STREAM_ONLY = 'This video is only streamed in pieces (HLS/DASH) and the page offers no single file, so it cannot be saved.';
  const memo = new Map();
  const once = (key, load) => {
    if (!memo.has(key)) memo.set(key, load().catch((error) => { memo.delete(key); throw error; }));
    return memo.get(key);
  };

  // ---------- Pixiv ----------
  const pixivArtworkId = (url) => url.pathname.match(/\/artworks\/(\d+)/)?.[1] ?? url.searchParams.get('illust_id');
  /** [illust id, page index] from an i.pximg.net file name such as 12345_p2_master1200.jpg. */
  const pximgPage = (src) => src?.match(/i\.pximg\.net\/.*\/(\d+)_p(\d+)[_.]/)?.slice(1).map(Number) ?? null;
  const pixivIllust = (h, id) => once(`pixiv:${id}`, async () => (await h.json(`/ajax/illust/${id}`)).body);
  const pixivPages = (h, id) => once(`pixiv-pages:${id}`, async () => (await h.json(`/ajax/illust/${id}/pages`)).body);
  /** An ugoira (animation) is a zip of frames plus each frame's delay; nodeck turns it into an MP4. */
  async function pixivUgoira(h, id, thumbUrl) {
    const meta = (await h.json(`/ajax/illust/${id}/ugoira_meta`)).body;
    return {
      url: meta.originalSrc ?? meta.src,
      mediaType: 'ugoira',
      frames: meta.frames.map((frame) => ({ file: frame.file, delay: frame.delay })),
      thumbUrl,
    };
  }

  // ---------- Pixiv Fanbox ----------
  const fanboxPostId = (url) => url.pathname.match(/\/posts\/(\d+)/)?.[1];
  const fanboxPost = (h, id) => once(`fanbox:${id}`, async () =>
    (await h.json(`https://api.fanbox.cc/post.info?postId=${id}`)).body);
  const MEDIA_EXTENSION = /^(jpe?g|png|gif|webp|avif|bmp|mp4|webm|mov)$/i;
  function fanboxFiles(post) {
    const body = post?.body;
    if (!body) return [];
    const files = [];
    const image = (img) => img?.originalUrl && files.push({
      url: img.originalUrl, fallbackUrl: img.thumbnailUrl ?? null, thumbUrl: img.thumbnailUrl ?? null });
    const file = (f) => f?.url && MEDIA_EXTENSION.test(f.extension ?? '') &&
      files.push({ url: f.url, mediaType: /^(mp4|webm|mov)$/i.test(f.extension) ? 'video' : 'image' });
    for (const block of body.blocks ?? []) {
      if (block.type === 'image') image(body.imageMap?.[block.imageId]);
      else if (block.type === 'file') file(body.fileMap?.[block.fileId]);
    }
    (body.images ?? []).forEach(image);
    (body.files ?? []).forEach(file);
    return files;
  }

  // ---------- X / Twitter ----------
  function xOriginal(url) {
    try {
      const parsed = new URL(url);
      if (parsed.hostname !== 'pbs.twimg.com' || !parsed.pathname.startsWith('/media/')) return url;
      parsed.pathname = parsed.pathname.replace(/:(thumb|small|medium|large|orig)$/, '');
      if (!parsed.searchParams.has('format')) {
        const extension = parsed.pathname.match(/\.(\w+)$/)?.[1];
        if (extension) { parsed.pathname = parsed.pathname.replace(/\.\w+$/, ''); parsed.searchParams.set('format', extension); }
      }
      // X shows WebP copies; originals are JPEG or PNG, and format=jpg returns the original JPEG.
      if (parsed.searchParams.get('format') === 'webp') parsed.searchParams.set('format', 'jpg');
      parsed.searchParams.set('name', 'orig');
      return parsed.href;
    } catch { return url; }
  }
  const xStatusId = (url) => url.pathname.match(/\/status\/(\d+)/)?.[1] ?? null;
  /** The tweet an element belongs to: author handle and id from its timestamp link. */
  function xTweet(article) {
    const link = article?.querySelector('a[href*="/status/"] time')?.closest('a');
    const match = link?.getAttribute('href')?.match(/^\/([^/]+)\/status\/(\d+)/);
    return match ? { handle: match[1], id: match[2] } : null;
  }
  function xFocalArticle(ctx) {
    const id = xStatusId(ctx.url);
    if (!id) return null;
    const articles = [...ctx.doc.querySelectorAll('article')];
    return articles.find((article) => article.querySelector(`a[href*="/status/${id}"] time`)) ?? articles[0] ?? null;
  }
  /** Videos and GIFs play from a media stream; x-hook.js remembers their MP4 files from X's own API answers. */
  function xVideo(ctx, video) {
    const media = ctx.hints.xMedia;
    const poster = video?.getAttribute('poster')?.split('?')[0];
    if (poster && media?.byPoster?.[poster]) return media.byPoster[poster];
    const tweet = xTweet(video?.closest('article'));
    return tweet ? media?.byTweet?.[tweet.id]?.[0] ?? null : null;
  }
  const X_VIDEO_MISSING = 'This video plays as a stream. Reload the post with the extension installed so it can see the video file, then try again.';

  // ---------- Kemono-based archives ----------
  // Post pages are /{service}/user/{creator}/post/{id}; the JSON API (/api/v1/…) lists the post's file
  // and attachments, which are served from /data{path}. The API answers only to `Accept: text/css`.
  const kemonoPostPath = (url) => url.pathname.match(/^\/([^/]+)\/user\/([^/]+)\/post\/([^/?#]+)/);
  const KEMONO_HEADERS = { headers: { Accept: 'text/css' } };
  const MEDIA_FILE = /\.(jpe?g|png|gif|webp|avif|bmp|mp4|webm|mov|m4v)$/i;
  const VIDEO_FILE = /\.(mp4|webm|mov|m4v)$/i;
  function kemonoPost(ctx) {
    const match = kemonoPostPath(ctx.url);
    if (!match) return null;
    const [, service, user, id] = match;
    return once(`kemono:${ctx.url.host}:${service}:${id}`, async () => {
      let data = null;
      try { data = await ctx.h.json(`${ctx.url.origin}/api/v1/${service}/user/${user}/post/${id}`, KEMONO_HEADERS); } catch { /* use the page */ }
      let creator = null;
      try { creator = await ctx.h.json(`${ctx.url.origin}/api/v1/${service}/user/${user}/profile`, KEMONO_HEADERS); } catch { /* optional */ }
      return { service, user, id, post: data?.post ?? data, creator };
    });
  }
  function kemonoFiles(ctx, post) {
    const fromApi = post?.post ?? post;
    const entries = [fromApi?.file, ...(fromApi?.attachments ?? [])].filter((file) => file?.path);
    const seen = new Set();
    const files = [];
    const thumbHost = /(^|\.)kemono\./.test(ctx.url.hostname) ? `https://img.${ctx.url.hostname.replace(/^www\./, '')}` : null;
    for (const file of entries) {
      const name = file.name || file.path.split('/').pop();
      if (seen.has(file.path) || !MEDIA_FILE.test(name)) continue;
      seen.add(file.path);
      const video = VIDEO_FILE.test(name);
      // The archive's file servers often fail or stall on full-size files; the thumbnail (or the copy the
      // page shows) is then saved instead, so the post still gets a card.
      const shown = ctx.doc.querySelector(`a[href*="${CSS.escape(file.path)}"] img`)?.src ?? null;
      const smaller = video ? null : (thumbHost ? `${thumbHost}/thumbnail/data${file.path}` : shown);
      files.push({
        url: `${ctx.url.origin}/data${file.path}?f=${encodeURIComponent(name)}`,
        mediaType: video ? 'video' : 'image',
        fallbackUrl: smaller,
        thumbUrl: smaller ?? shown,
      });
    }
    if (files.length) return files;
    // The page itself: files as links to the originals, in post order.
    for (const link of ctx.doc.querySelectorAll('.post__files a.fileThumb[href], .post__files a[href*="/data/"], .post__attachment a[href]')) {
      const url = link.href;
      const name = link.getAttribute('download') || new URL(url).searchParams.get('f') || new URL(url).pathname.split('/').pop();
      if (seen.has(url) || !MEDIA_FILE.test(name)) continue;
      seen.add(url);
      const video = VIDEO_FILE.test(name);
      const shown = link.querySelector('img')?.src ?? null;
      files.push({ url, mediaType: video ? 'video' : 'image', fallbackUrl: video ? null : shown, thumbUrl: shown });
    }
    return files;
  }
  function kemonoRule(name, hosts, extra = {}) {
    return {
      name,
      hosts,
      ...extra,
      async info(ctx) {
        const data = await kemonoPost(ctx);
        if (!data) return null;
        const post = data.post ?? {};
        const artist = data.creator?.name || ctx.h.text(ctx.doc, '.post__user-name') || data.user;
        return {
          title: post.title || ctx.h.text(ctx.doc, '.post__title span') || ctx.h.text(ctx.doc, '.post__title') || undefined,
          tags: [
            { name: artist, category: 'artist' },
            { name: data.service, category: 'custom' },
            ...(post.tags ?? []).map((tag) => ({ name: tag, category: 'general' })),
          ],
          source: { name, url: ctx.url.href.split('#')[0] },
        };
      },
      async collect(ctx) {
        const data = await kemonoPost(ctx);
        return data ? kemonoFiles(ctx, data.post) : null;
      },
      // A right-click on a post's thumbnail saves the original it links to.
      original: (ctx) => {
        const link = ctx.element?.closest('a[href]');
        return link && /\/data\//.test(link.href) ? link.href : null;
      },
    };
  }

  // ---------- PornHub ----------
  async function phVideo(ctx) {
    const definitions = ctx.hints.mediaDefinitions ?? ctx.h.scriptJson(ctx.doc, '"mediaDefinitions":');
    if (!Array.isArray(definitions) || definitions.length === 0) return null;
    const quality = (d) => Math.max(0, ...[].concat(d.quality ?? []).map(Number).filter(Number.isFinite));
    const best = (list) => list.filter((d) => d.format === 'mp4' && d.videoUrl && !/\.m3u8/.test(d.videoUrl))
      .sort((a, b) => quality(b) - quality(a))[0]?.videoUrl ?? null;
    const direct = best(definitions.filter((d) => /\.mp4(\?|$)/.test(d.videoUrl ?? '')));
    if (direct) return direct;
    const remote = definitions.find((d) => d.format === 'mp4' && d.videoUrl);
    if (remote) {
      const list = await ctx.h.json(new URL(remote.videoUrl, ctx.url).href);
      if (Array.isArray(list)) return best(list);
    }
    return null;
  }

  // ---------- booru sites ----------
  /**
   * A booru post page shows a resized sample; the original file is in a data attribute, an
   * "original image" link or og:image. `main` is the post's own image or player, so a right-click on
   * another thumbnail (related posts) does not save this post's file.
   */
  function booru({ name, hosts, tags, postPage, main, original, video, title }) {
    const parts = main.split(',').map((part) => part.trim());
    const mainVideo = (doc) => {
      const el = doc.querySelector(parts.flatMap((part) => [`${part} video`, `video${part}`, `${part} source[src]`]).join(', '))
        ?? doc.querySelector('#gelcomVideoPlayer source[src], video#gelcomVideoPlayer');
      if (!el || !['VIDEO', 'SOURCE'].includes(el.tagName)) return null;
      return el.getAttribute('src') ? el.src : el.querySelector('source[src]')?.src ?? null;
    };
    const sampleOf = (doc) => doc.querySelector(parts.flatMap((part) => [`${part} img`, `img${part}`]).join(', '))?.src ?? null;
    return {
      name, hosts, tags, title, underscores: true,
      original: (ctx) => {
        if (ctx.element && !ctx.element.closest(main)) return null;
        return original(ctx.doc) ?? null;
      },
      video: (ctx) => (video ?? mainVideo)(ctx.doc),
      collect: ({ doc, url }) => {
        if (!postPage(url)) return null;
        const file = original(doc);
        const sample = sampleOf(doc);
        const clip = (video ?? mainVideo)(doc) ?? (/\.(mp4|webm)(\?|$)/i.test(file ?? '') ? file : null);
        if (clip) return [{ url: clip, mediaType: 'video', thumbUrl: doc.querySelector('video[poster]')?.getAttribute('poster') ?? sample }];
        const image = file ?? sample;
        return image ? [{ url: image, fallbackUrl: sample && sample !== image ? sample : null, thumbUrl: sample ?? image }] : null;
      },
    };
  }
  const ogImage = (doc) => doc.querySelector('meta[property="og:image"]')?.content || null;
  const gelbooruOriginal = (doc) => linkByText(doc, /^original image$/i)
    ?? (/\/images\//.test(ogImage(doc) ?? '') ? ogImage(doc) : null);
  const gelbooruPost = (url) => url.searchParams.get('page') === 'post' && url.searchParams.get('s') === 'view';
  const moebooruOriginal = (doc) => doc.querySelector('a#png, a#highres, a.original-file-unchanged')?.href ?? null;

  globalThis.nodeckSites = [
    booru({
      name: 'Danbooru',
      hosts: ['donmai.us'],
      tags: {
        artist: '.artist-tag-list [data-tag-name]',
        character: '.character-tag-list [data-tag-name]',
        copyright: '.copyright-tag-list [data-tag-name]',
        general: '.general-tag-list [data-tag-name]',
        meta: '.meta-tag-list [data-tag-name]',
      },
      postPage: (url) => /^\/posts\/\d+/.test(url.pathname),
      main: '#image-container',
      original: (doc) => doc.querySelector('#image-container[data-file-url]')?.dataset.fileUrl
        ?? doc.querySelector('#post-info-size a[href], .image-view-original-link')?.href
        ?? linkByText(doc, /^download$/i),
    }),
    booru({ name: 'Gelbooru', hosts: ['gelbooru.com'], tags: gelbooruTags, postPage: gelbooruPost, main: '#image, #gelcomVideoContainer, #gelcomVideoPlayer', original: gelbooruOriginal }),
    booru({ name: 'Safebooru', hosts: ['safebooru.org'], tags: gelbooruTags, postPage: gelbooruPost, main: '#image', original: gelbooruOriginal }),
    booru({
      name: 'Rule 34',
      hosts: ['rule34.xxx'],
      tags: gelbooruTags,
      title: ({ doc, h }) => {
        const artist = h.texts(doc, gelbooruTags.artist).slice(0, 2).join(', ');
        const subject = h.texts(doc, `${gelbooruTags.character}, ${gelbooruTags.copyright}`).slice(0, 2).join(', ');
        return [subject, artist && `by ${artist}`].filter(Boolean).join(' ');
      },
      postPage: gelbooruPost,
      main: '#image, #gelcomVideoContainer, #gelcomVideoPlayer',
      original: gelbooruOriginal,
    }),
    booru({ name: 'yande.re', hosts: ['yande.re'], tags: gelbooruTags, postPage: (url) => /^\/post\/show\/\d+/.test(url.pathname), main: '#image', original: moebooruOriginal }),
    booru({ name: 'Konachan', hosts: ['konachan.com', 'konachan.net'], tags: gelbooruTags, postPage: (url) => /^\/post\/show\/\d+/.test(url.pathname), main: '#image', original: moebooruOriginal }),
    booru({
      name: 'e621',
      hosts: ['e621.net', 'e926.net'],
      tags: {
        artist: '.artist-tag-list [data-name], .category-1 a.search-tag',
        copyright: '.copyright-tag-list [data-name], .category-3 a.search-tag',
        character: '.character-tag-list [data-name], .category-4 a.search-tag',
        general: '.general-tag-list [data-name], .category-0 a.search-tag',
        meta: '.meta-tag-list [data-name], .category-7 a.search-tag',
      },
      postPage: (url) => /^\/posts\/\d+/.test(url.pathname),
      main: '#image-container',
      original: (doc) => doc.querySelector('#image-container[data-file-url]')?.dataset.fileUrl ?? linkByText(doc, /^download$/i),
    }),
    kemonoRule('Kemono', ['kemono.cr', 'kemono.su', 'kemono.party']),
    // A Kemono-based archive; its posts are visible only when logged in, so files go through the browser.
    kemonoRule('Pawchive', ['pawchive.pw', 'pawchive.st', 'pawchive.cc', 'pawchive.co'], { needsSession: true }),
    {
      name: 'Pixiv',
      hosts: ['pixiv.net'],
      async info(ctx) {
        const id = pximgPage(ctx.srcUrl)?.[0] ?? pixivArtworkId(ctx.url);
        if (!id) return null;
        const illust = await pixivIllust(ctx.h, id);
        return {
          title: illust.title || illust.illustTitle,
          tags: [
            { name: illust.userName, category: 'artist' },
            ...(illust.tags?.tags ?? []).map((tag) => ({ name: tag.tag, category: 'general' })),
          ],
          source: { name: 'Pixiv', url: `https://www.pixiv.net/artworks/${id}` },

        };
      },
      async original(ctx) {
        const page = pximgPage(ctx.srcUrl);
        if (!page) return null;
        if ((await pixivIllust(ctx.h, page[0])).illustType === 2) return await pixivUgoira(ctx.h, page[0], ctx.srcUrl);
        const pages = await pixivPages(ctx.h, page[0]);
        return pages[page[1]]?.urls?.original ?? null;
      },
      async collect(ctx) {
        const id = pixivArtworkId(ctx.url);
        if (!id) return null;
        const pages = await pixivPages(ctx.h, id);
        if ((await pixivIllust(ctx.h, id)).illustType === 2)
          return [await pixivUgoira(ctx.h, id, pages[0]?.urls?.small ?? pages[0]?.urls?.regular)];
        return pages.map((page) => ({
          url: page.urls.original, fallbackUrl: page.urls.regular ?? null, thumbUrl: page.urls.small ?? page.urls.regular,
          width: page.width, height: page.height,
        }));
      },
    },
    {
      name: 'Pixiv Fanbox',
      hosts: ['fanbox.cc'],
      // Files are only served to the logged-in browser, so nodeck cannot download them itself.
      needsSession: true,
      async info(ctx) {
        const id = fanboxPostId(ctx.url);
        if (!id) return null;
        const post = await fanboxPost(ctx.h, id);
        return {
          title: post.title,
          tags: [
            { name: post.user?.name ?? post.creatorId, category: 'artist' },
            ...(post.tags ?? []).map((name) => ({ name, category: 'general' })),
          ],
          source: { name: 'Pixiv Fanbox', url: `https://www.fanbox.cc/@${post.creatorId}/posts/${id}` },
          warning: post.body ? undefined : 'This post is not available on your plan, so its files cannot be saved.',
        };
      },
      // Thumbnails live under /w/<width>/; the original is the same file without it.
      original: ({ srcUrl }) => srcUrl?.replace(/(downloads\.fanbox\.cc\/images\/post\/\d+\/)w\/\d+\//, '$1') ?? null,
      fullImage: (url) => url.replace(/(downloads\.fanbox\.cc\/images\/post\/\d+\/)w\/\d+\//, '$1'),
      async collect(ctx) {
        const id = fanboxPostId(ctx.url);
        return id ? fanboxFiles(await fanboxPost(ctx.h, id)) : null;
      },
    },
    {
      name: 'X',
      hosts: ['x.com', 'twitter.com'],
      info(ctx) {
        const article = ctx.element?.closest('article') ?? xFocalArticle(ctx);
        const tweet = xTweet(article);
        const handle = tweet?.handle ?? ctx.url.pathname.split('/')[1];
        const text = article?.querySelector('[data-testid="tweetText"]')?.textContent.replace(/\s+/g, ' ').trim() ?? '';
        const tags = [...(article?.querySelectorAll('[data-testid="tweetText"] a[href^="/hashtag/"]') ?? [])]
          .map((a) => ({ name: a.textContent.trim().replace(/^#/, ''), category: 'general' }));
        if (handle && !['home', 'i', 'search', 'explore', 'notifications'].includes(handle))
          tags.unshift({ name: handle, category: 'artist' });
        return {
          title: text ? text.slice(0, 120) : handle ? `@${handle}` : undefined,
          tags,
          source: { name: 'X', url: tweet ? `https://x.com/${tweet.handle}/status/${tweet.id}` : ctx.url.href },
        };
      },
      original: ({ srcUrl }) => (srcUrl ? xOriginal(srcUrl) : null),
      fullImage: xOriginal,
      video: (ctx) => xVideo(ctx, ctx.element) ?? { error: X_VIDEO_MISSING },
      collect(ctx) {
        const article = xFocalArticle(ctx);
        if (!article) return null;
        const items = [];
        for (const el of article.querySelectorAll('img[src*="pbs.twimg.com/media/"], video')) {
          if (el.tagName === 'IMG') items.push({ url: xOriginal(el.src), fallbackUrl: el.src, thumbUrl: el.src });
          else {
            const url = xVideo(ctx, el);
            const thumbUrl = el.getAttribute('poster');
            items.push(url ? { url, mediaType: 'video', thumbUrl } : { url: null, mediaType: 'video', error: X_VIDEO_MISSING, thumbUrl });
          }
        }
        return items;
      },
    },
    {
      name: 'PornHub',
      hosts: ['pornhub.com'],
      title: ({ doc, h }) => h.text(doc, 'h1.title .inlineFree') || h.text(doc, 'h1.title'),
      tags: {
        artist: '.video-detailed-info .usernameWrap a, .userInfo .usernameWrap a',
        character: '.pornstarsWrapper a.pstar-list-btn',
        general: '.tagsWrapper a.item, .categoriesWrapper a.item',
      },
      video: phVideo,
      async collect(ctx) {
        if (!/view_video/.test(ctx.url.pathname)) return null;
        const url = await phVideo(ctx);
        const thumbUrl = ctx.doc.querySelector('meta[property="og:image"]')?.content ?? null;
        return [url ? { url, mediaType: 'video', thumbUrl } : { url: null, mediaType: 'video', error: STREAM_ONLY, thumbUrl }];
      },
    },
    {
      name: 'DeviantArt',
      hosts: ['deviantart.com'],
      info: ({ doc, h }) => ({
        tags: [
          ...h.texts(doc, 'a[href*="deviantart.com/tag/"], a[href^="/tag/"]').map((name) => ({ name, category: 'general' })),
          ...h.texts(doc, 'a[data-hook="user_link"][data-username]').slice(0, 1).map((name) => ({ name, category: 'artist' })),
        ],
      }),
    },
    {
      name: 'ArtStation',
      hosts: ['artstation.com'],
      info: ({ doc, h }) => ({
        tags: [
          ...h.texts(doc, '.project-tags a').map((name) => ({ name, category: 'general' })),
          ...h.texts(doc, '.project-author-name a, .artist-name a').slice(0, 1).map((name) => ({ name, category: 'artist' })),
        ],
      }),
    },
    {
      name: 'E-Hentai',
      hosts: ['e-hentai.org', 'exhentai.org'],
      title: ({ doc, h }) => h.text(doc, '#gj') || h.text(doc, '#gn') || h.text(doc, '#i1 h1'),
      info: ({ doc }) => ({
        tags: [...doc.querySelectorAll('#taglist a[id^="ta_"]')].map((a) => {
          const [namespace, ...rest] = a.id.slice(3).split(':');
          const name = (rest.length ? rest.join(':') : namespace).replace(/_/g, ' ');
          const category = { artist: 'artist', group: 'artist', parody: 'copyright', character: 'character' }[namespace]
            ?? 'general';
          return { name, category };
        }),
      }),
    },
    {
      name: 'nhentai',
      hosts: ['nhentai.net'],
      title: ({ doc, h }) => h.text(doc, '#info h1.title') || h.text(doc, '#info h1'),
      info: ({ doc }) => ({
        tags: [...doc.querySelectorAll('#tags .tag-container')].flatMap((container) => {
          const label = container.firstChild?.textContent?.trim().toLowerCase() ?? '';
          const category = label.startsWith('artist') || label.startsWith('group') ? 'artist'
            : label.startsWith('parod') ? 'copyright'
            : label.startsWith('character') ? 'character'
            : label.startsWith('tag') ? 'general' : null;
          if (!category) return [];
          return [...container.querySelectorAll('a .name')].map((el) => ({ name: el.textContent.trim(), category }));
        }),
      }),
      fullImage: (url) => url.replace(/\/\/t(\d*)\.nhentai\.net\/galleries\/(\d+)\/(\d+)t\.(\w+)/,
        '//i$1.nhentai.net/galleries/$2/$3.$4'),
    },
  ];
})();
