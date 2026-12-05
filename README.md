<h1 align="center"> 🎴 nodeck 🎴 </h1>

<p align="center">
  <img src="https://img.shields.io/github/repo-size/TimCixo/nodeck">
  <img src="https://img.shields.io/github/license/TimCixo/nodeck">
  <img src="https://img.shields.io/github/last-commit/TimCixo/nodeck">
</p>
<p align="center">
  <img src="https://img.shields.io/badge/ASP.NET%20Core-Minimal%20API-512BD4?logo=dotnet">
  <img src="https://img.shields.io/badge/.NET-9-512BD4?logo=dotnet">
  <img src="https://img.shields.io/badge/MySQL-4479A1?logo=mysql&logoColor=white">
  <img src="https://img.shields.io/badge/Docker%20Compose-2496ED?logo=docker&logoColor=white">
  <img src="https://img.shields.io/badge/react-18-61DAFB?logo=react">
  <img src="https://img.shields.io/badge/vite- -9135FF?logo=vite">
  <img src="https://img.shields.io/badge/shadcn%2Fui- -000000?logo=shadcnui">
  <img src="https://img.shields.io/badge/tailwindcss-4-06B6D4?logo=tailwindcss">
</p>

Nodeck is a card-centered gallery for organizing media, comics, sets, tags, and decks. Cards represent content; tags and sources are reusable catalog entries. Decks collect references to cards without duplicating them.

## Overview

The backend exposes an ASP.NET Core Minimal API powered by .NET 9 and MySQL. The frontend uses React 18, Vite, Tailwind CSS, and shadcn/ui. Existing tag and source cards remain in the database during migration, while new entries use dedicated catalog tables.

## Features

- Card gallery for browsing saved objects.
- Reusable tags and sources that can be assigned to content cards.
- Comics and sets with ordered child media; decks can reference cards from anywhere in the library.
- **Library → Duplicates** finds identical files and pictures that look alike and merges each group into one card without losing tags, decks, favorites, pages, votes or views.
- **Library → Browser extension** offers a Chrome and Firefox extension: right-click an image or video on any site to save it with the site's tags and its source, or collect a comic or gallery page, drop and reorder pages, and save it as a comic or set.
- Card pages record a view after two uninterrupted seconds of visible, loaded media or playing video. They also offer a daily thumbs-up, neutral, or thumbs-down vote, separate from Favorites.
- Media uploads recognize JPEG, PNG, WebP, GIF, MP4, MOV, and WebM from file content. The original is retained; video that fails the current browser compatibility check also gets an H.264/AAC MP4 playback copy.
- GIF and video uploads generate a short animated preview and a still poster. The edit page lets you choose the preview start time or reset it to automatic selection. Animated WebP files stay images and get a static first-frame preview.
- MySQL-backed storage for cards, tags, decks, and related gallery data.
- Minimal API backend with a compact, predictable HTTP surface.
- Docker Compose setup with the backend and database running in separate containers.
- React 18 frontend optimized for fast gallery navigation.
- shadcn/ui component setup for simple, consistent interface building.
- Tailwind CSS 4 styling pipeline integrated through Vite.
- Vite development workflow with quick reloads.

## Screenshots

<table>
  <tr>
    <td><img src="image1.png" width="200"></td>
    <td><img src="image2.png" width="200"></td>
  </tr>
</table>

## Installation

1. Install the required SDKs and tooling:
   - .NET 9 SDK;
   - Node.js with npm;
   - Docker and Docker Compose.

2. Clone the repository:

```bash
git clone https://github.com/TimCixo/nodeck.git
cd nodeck
```

3. Restore backend and frontend dependencies from their project directories when developing outside containers.

```bash
dotnet restore
npm install
```

4. Create a `.env` file for Docker Compose and MySQL settings, then set both passwords (see **Passwords and ports** below).

```bash
cp .env.example .env
```

To install a ready-made release on a NAS instead of building from source, see **Installing on ZimaOS**.

## Usage

<p align="center">
  <img src="docs/mermaid/tree.svg" width="50%">
</p>

The root `Dockerfile` builds one image that contains the React UI and the API (plus ffmpeg and whisper.cpp). Compose runs that image next to a MySQL 8.4 container. The backend serves the built UI itself, so no separate web server is needed:

```bash
docker compose up --build
```

Open `http://HOST:BACKEND_HTTP_PORT` (default `http://localhost:5080`). Deep links such as `/cards/12` work because the backend falls back to the UI for non-API paths; unknown `/api/...` paths still return 404. `GET /health` returns `{"status":"ok","version":"..."}`; the version is `dev` for a source build and `0.1.0` in the release image (`NODECK_VERSION`).

For frontend development, keep the backend running and use the Vite dev server instead:

```bash
npm run dev
```

In development, Vite proxies `/api` to `http://localhost:5080`, matching `.env.example`. If you choose another `BACKEND_HTTP_PORT`, start Vite with `VITE_API_PROXY_TARGET=http://localhost:YOUR_PORT npm run dev`. For a separately hosted production frontend, set `VITE_API_BASE_URL` when building or route `/api` to the backend.

### Passwords and ports

`.env.example` ships `MYSQL_PASSWORD=change-me` and `MYSQL_ROOT_PASSWORD=change-me` as placeholders. Docker Compose refuses to start with either password empty, and both the MySQL container and the backend refuse to start while one is still `change-me`. The reason: MySQL stores the password inside `volumes/mysql_data` the first time it starts, so editing `.env` later no longer changes it and the backend would not be able to log in. Set both before the first `docker compose up`. To generate a password without openssl:

```bash
tr -dc A-Za-z0-9 </dev/urandom | head -c 24
```

| Variable | Default | Meaning |
| --- | --- | --- |
| `BACKEND_HTTP_PORT` | `5080` | Host port for the UI and API. |
| `MYSQL_BIND_ADDRESS` | `127.0.0.1` | Address MySQL is published on. `0.0.0.0` exposes MySQL to the whole LAN (for desktop DB tools); use strong passwords. |
| `NODECK_MAX_UPLOAD_MB` | `8192` | Largest upload request in MB: one file, or all pages of a comic or set together. |
| `NODECK_MODEL_AUTO_DOWNLOAD` | `true` | Download the tagging and speech models on start when they are missing. |
| `NODECK_LEARNED_TAGS` | `true` | Learn your custom tags from tagged cards and suggest them on other cards (see [Learned custom tags](#learned-custom-tags)). |
| `NODECK_LEARNED_TAGS_BACKFILL` | `true` | Re-analyse older media cards in the background, after all new uploads, so they can serve as examples and receive learned tags. |
| `MYSQL_HOST_PORT` | `3306` in the repository, `33306` in the release bundle | Host port for MySQL; change it if the port is taken. |
| `TZ` | `UTC` | Time zone of both containers. |

By default MySQL is reachable only from the same machine. A fresh copy may include `.gitkeep` files under `volumes/app_data`; these are empty directory placeholders and do not require a migration backup.

Open the Vite URL in a browser. Create media, comic, or set cards; add reusable tags and sources from a card page; organize cards in decks.

### Using the app

- **Navigation.** The top bar has Home, Gallery, Decks, Favorites, a **Library** menu (Tags, Sources, Manage cards at `/cards`), an **Add** menu (Import files, New deck, New card), and a theme toggle (system, light, or dark; stored in localStorage as `nodeck.theme`). On narrow screens a bottom tab bar replaces the top links, with a **More** sheet for the rest.
- **Command palette.** Press Ctrl/⌘K to search cards, tags, and sources and to run actions, including **Random card**. Free text opens the gallery with that search. Card results list comics and sets, not their pages; a page title finds its comic or set.
- **Gallery.** One search field, a **+ Filter** popover for tags and sources, connected filter chips, a **Collections**/**Pages** switch, a **Select** button (see below), a **Random** button, and a **View** menu (Grid or Masonry). Search, filters, view, and page stay in the URL.
- **Random card.** The shuffle button in the top bar and **Random card** in the command palette open a random media card, comic, or set (never the card already open). The gallery's **Random** button picks from what the gallery lists: the same search, tag and source filters, and Collections or Pages mode; on a deck page, from that deck.
- **Card page.** The media stage offers Fit / Actual size, fullscreen, and download. The inspector holds favorite, thumbs vote, the **Deck** popover, and a **⋯** menu (Edit, Download, Details, Delete). Tags are listed with unreviewed auto tags inline, where each can be confirmed, rejected, or corrected; **Select** mode with **Accept all** / **Reject all** handles batches. Unassigned suggestions, sources, decks, related cards, and a file row follow. The **Details** sheet shows the relations graph and the technical JSON.
- **Decks and favorites.** Decks appear as fanned card stacks whose covers load lazily. A deck page and Favorites show tile grids with a remove port on each tile. Pages of a comic or set are hidden when that comic or set is in the same deck; **With pages** (`view=pages`) shows them. A page saved to a deck without its comic or set is always shown.
- **Making comics and sets from existing cards.** In the gallery, a deck or Favorites, press **Select** and tap media cards in the order you want them as pages; each tile shows its number, and selection carries across result pages. Comics and sets cannot be chosen; a page of another comic or set can, and is moved out of it when you save (the panel says how many). One page is enough to start a comic or set. **Make comic** or **Make set** opens a panel with an optional title and the page list: drag a row by its handle (or use the arrows) to change the order, or remove a row. **Add to…** appends the chosen media to an existing comic or set instead. A media card's ··· menu has **Add to comic or set** (**Move to another comic or set** when it is already a page), and a comic's or set's ··· menu has **Add or reorder pages**, which opens the contents section of its edit page. **New card → Group existing** and the edit page use the same draggable page list.
- **Manage cards** hides pages of comics and sets unless **Show pages of comics and sets** is ticked (`pages=1`); a shown page links to its comic or set.
- **Import.** One primary button changes its label with the state of the queue. The page has a drop zone, an apply-to-all control for tags and source, a progress bar with a summary, and queue rows with a status pill and a details popover. Behavior is described under Bulk import below.
- **Tags and Sources.** Catalogs with category tabs (all, general, artist, character, copyright, meta, custom). Each list shows at most 200 entries, without paging.
- **Wall view and navigation.** A single Grid/Masonry preference (localStorage `nodeck.cardView`) applies to all card walls. Carousels page by their visible width; their edges are full-height gradients with chevrons (on touch, swipe). On a card page, **Similar** is a growing grid under the media that reveals more cards as you scroll. On a comic or set single page, the tap zones cover the whole stage: the left third turns to the previous page, the right third to the next, and the middle opens that page's card; the chevrons are only hints. In actual-size mode the set uses side buttons instead. The tag dialog lets you pick a category when creating or editing a tag.
- **Back keeps your place.** Going Back restores the page state: tabs, search, filters, the comic page (`p`), the set item, Similar mode, scroll position, and carousel offsets. Opening a page from the menu starts fresh.
- **Not by colour alone.** Every tag category has its own glyph as well as a colour, and an unreviewed suggestion is drawn with a dashed outline and a wand glyph.

Use **Import files** in the Add menu (`/cards/import`) to select or drop a mixed batch of JPEG, PNG, WebP, GIF, MP4, MOV, and WebM files. Each file starts as a standalone media card with a title taken from its filename; edit the title before uploading. Optionally assign files to a comic or set group, give the group a title, and move its files up or down before uploading. Before importing, search for existing tags and select any number, plus one existing source with an optional original URL for the batch. The choice locks when the first import starts and is assigned to each created media card and each created comic or set group card. **Upload / retry** uploads up to three media files in parallel, then creates or updates each group; first creation waits until all files assigned to that group are uploaded and requires at least two. The page shows each file's queued, uploading, created, error, or needs review state, links to created cards, group errors, and counts of total, uploaded, upload errors, needs review, and pending files. **Pause after current request** stops before the next request; it lets requests already in flight finish and does not abort them. **Cancel** aborts in-flight uploads; an interrupted upload keeps its creation key and is checked through the creation-request lookup before any repeat, so a repeated run does not create extra cards. Each row shows an Image, GIF, or Video label. Use **Upload / retry** to continue: created card IDs and completed tag/source steps on media and group cards are retained, while remaining steps are retried. Tag/source assignment has its own status and errors, separate from upload errors. After a media card is created, the page checks its image analysis status every five seconds, with at most four checks in flight, until it is done or failed; use **Refresh analysis** to check manually. Analysis status, retry details, and analysis check errors appear separately from upload errors. Files matching a queued name, size, and modified time are added with a possible duplicate warning for review. For new bulk-import rows, the browser stores a stable creation key in the local draft before each media or group creation POST. After a network or server error, **Upload / retry** checks the server's creation-request lookup with that key before sending the same request again. A matching completed request returns the existing card; a missing result can be retried with the same key. The original file is still needed to resend a media POST. Older keyless draft rows retain the manual review flow: check the gallery and enter an existing ID to reconcile it. That check compares media type, original name and size, or a group's type and ordered child IDs; it does not prove whole-file identity. Retrying a keyless creation POST can create a duplicate. The browser saves queue details, catalog choices, created IDs, and retry state in localStorage, but not file bytes. After a reload, reselect missing files: a unique match of name, size, modified time, type, and a sampled SHA-256 fingerprint can reattach from a batch selection; ambiguous or older rows without a fingerprint need the per-row **Attach file to this row** control. The fingerprint covers the first and last 64 KiB, so it does not prove whole-file identity. An interrupted keyed POST is checked by its saved key on retry; an interrupted older keyless POST returns as needs review before another POST. **Clear local draft** asks for confirmation and removes the local queue only; cards already created on the server remain. If browser storage cannot save the recovery marker, the create POST is not sent; free storage and retry. Browser storage can be unavailable or full. The creation key survives a reload with the local draft, so keyed creation requests can be reconciled across browser sessions. The queue itself remains local; there is no persistent server batch or background import queue.

Before uploading, the browser computes the full-file SHA-256 of each file (lowercase hex) and asks the server which cards already have that content. Files that match are shown as "Duplicate of #id" and skipped unless you choose **Upload anyway**. A file with the same content as an earlier row in the same batch is held as "Same content as … in this batch" until you choose **Upload anyway**. Files larger than 1 GiB are not checked, and hashing reads the whole file into browser memory. If the duplicate check fails, the upload continues and a notice is shown. Tags and the source stay batch-wide; they cannot be set per card. The queue runs in the browser, not on the server.

`POST /api/cards/duplicates` accepts `{ "sha256": [...] }` with 1 to 500 lowercase hex SHA-256 values and returns `{ "matches": [{ "sha256", "cardIds" }] }`; invalid input returns 400. The hash is stored in `cards.content_sha256` for every upload and replacement. At startup `ContentHashBackfillService` hashes existing media files one by one; set `Media:BackfillContentHash` to `false` to turn it off (default on). It logs a warning for each card whose original file is missing or outside app data.

### Duplicates

**Library → Duplicates** (`/duplicates`) lists groups of duplicate media cards. **Same file** groups share the content SHA-256. **Looks alike** groups are images or GIFs whose 64-bit difference hash (dHash of the stored preview, 9×8 grey pixels) is at most 4 bits apart, which catches a resized, re-encoded or slightly recompressed copy; videos are compared only by content hash. `PerceptualHashBackfillService` computes these fingerprints in the background at startup and then every minute for new or replaced files (set `Media:BackfillPerceptualHash` to `false` to turn it off), so a fresh upload can take up to a minute to appear. A fingerprint is kept per content hash in `card_perceptual_hashes`; an unreadable preview is recorded without a hash and not retried until the file changes. Each card shows its preview, size, resolution, type, tags, sources, decks, favorite, views and the comic or set it belongs to.

Pick the card to keep (by default a comic or set page, then the most pixels, the largest file, the oldest card) and choose **Merge**; in a Looks alike group you can leave a card out with its **Merge** checkbox. **Not duplicates** remembers every pair in the group (`card_duplicate_dismissals`), so it does not come back. **Merge all exact** merges every Same file group with its suggested card, one group per request, and can be stopped.

A merge never just deletes: in one transaction the kept card receives the union of manual and automatic tags (a manual assignment wins), sources with their URLs, tag suggestions (accepted beats rejected beats pending), the tag decision log, views, daily votes (the latest vote of a day wins), deck memberships (the earliest position in each deck, Favorites included), `related_to` and other relations, creation-request results, and "not duplicates" decisions. If a merged card is a page of a comic or set, the kept card takes that page's place; cards from two different comics or sets are not merged (move one page out first). An empty title and missing properties are filled from the merged cards, the oldest `created_at` is kept, and each merged card's id, title, properties, original file name, size, resolution and content hash are stored in the kept card's `metadata.merged_cards`. Meta tags are synced from the kept file. The merged cards are then deleted with their analysis jobs and fingerprints, and their files are removed after the commit. Repeating a merge is harmless: cards that are already gone are reported in `skippedCardIds`.

API: `GET /api/duplicates?kind=all|exact|similar&limit=1..100&offset=` returns `{ groups: [{ key, kind, maxDistance, suggestedSurvivorId, conflict, cards }], total, exactGroups, similarGroups, exactRedundantCards, pendingHashes }`. `POST /api/duplicates/merge` takes `{ "survivorId", "cardIds": [...] }` (1 to 100 media cards) and returns `{ survivorId, mergedCardIds, skippedCardIds }`; 404 when the card to keep is missing, 409 for non-media cards, pages of different collections, or a busy library. `POST /api/duplicates/dismiss` takes `{ "cardIds": [...] }` (2 to 100) and returns 204.

On the edit page, a comic or set can be saved with zero or one child, and each child has a **Move to...** action. `POST /api/cards/{id}/children/{childId}/move` with `{ "targetParentId", "position" }` (0-based; null or out of range appends) returns 204 on success, 400 when the target is not a comic or set or is the same parent, and 404 when a card or relation is missing. It recomputes order, preview, and item count for both parents; the source parent may end up empty.

At startup the API logs `cards/{id}` and `cache/cards/{id}` directories that have no database row and are older than one hour. It only reports them and never deletes anything. Set `Storage:OrphanScanOnStartup` to `false` to turn the scan off (default on).

The API accepts an optional `Idempotency-Key` header containing a canonical lowercase UUID on `POST /api/cards` for `media` and on `POST /api/cards/collections` for a comic or set built from existing cards. Omit it for the legacy keyless behavior; keyed multipart creation of a comic or set is unsupported. The server compares a SHA-256 request hash: media includes the complete uploaded file, filename, size, type, title, properties, and relations; collection creation includes its type, normalized title, and ordered child IDs. The first creation returns `201`, an identical replay returns `200` with the existing card, and reuse with a changed request returns `409`. If the created card was deleted, its key remains as a tombstone and returns `410`. A temporary database lock conflict returns `425`; retry later with the same key. `GET /api/cards/creation-requests/{scope}/{key}` uses `media` or `collection` and returns `200` with the card, `404` for an unknown key, or `410` for a deleted card. Invalid scope or noncanonical key returns `400`.

The Home page has **Recently added**, **For you**, and **Today's picks** rails. **Today's picks** loads a server-generated selection for the browser's IANA time zone and shows the first 12 of up to 30 cards. The rails link to **View all** pages: `/feed/daily` shows up to 30 daily picks, while `/feed/recommended` shows up to 50 recommendations with a **Collections**/**Pages** switch. These pages have fixed result limits, not pagination. The daily selection refreshes after local midnight. On narrow screens navigation moves to a bottom tab bar (see **Using the app**).

In the gallery, search by card title, ID, assigned tag name, or tag alias. Search also finds a comic or set when one of its child pages has a matching title or tag. Tag and source filters can be combined with the search; choosing or removing a filter applies it immediately. The gallery has a **Collections**/**Pages** switch (`view=pages` in the URL; on a deck page the same parameter is **With pages**): Pages lists media cards, including individual comic and set pages, without collapsing them under their parent. Changing the mode returns to page 1 and keeps the search and filters. The gallery shows 48 cards per page with Previous and Next controls. Search, filters, and page stay in the URL, and each page is filtered across the full library before pagination. `GET /api/cards` keeps its existing array response and defaults to 200 cards; `limit` (1–200) and `offset` (nonnegative) request other slices. The gallery shows loading, empty-result (with **Clear filters**), and error (with **Retry**) states. Active filters appear as removable chips with **Clear all**. There is no total count, only Previous and Next; paging uses offsets.

`GET /api/cards` also accepts `deck_id` (positive integer; 400 otherwise, 404 for an unknown deck) to list one deck's cards; search, tag/source filters, `exclude_contained_media`, `limit`, and `offset` apply inside the deck. `collapse_pages=true` hides a page whose comic or set is also listed: in deck scope when the comic or set is a member of the deck, otherwise when its type is among the requested types; `X-Total-Count` counts the same rows. List summaries carry `parentCardId`, the comic or set a media card is a page of (`null` otherwise). `sort=position` orders by deck position then ID, is the default with `deck_id`, and returns 400 without it. Summaries then carry `deckPosition` (0-based) and `membershipProperties`, both `null` outside deck scope. `GET /api/decks/{id}?include_cards=false` returns `cards: []`; deck details include `cardCount`.

`GET /api/cards/random` returns `{ "id": … }` for one random card matching the same filters as `GET /api/cards` (`type`/`types`, `media_type`, `search`, `catalog_tags`, `catalog_source`, `deck_id`, `exclude_contained_media`, `collapse_pages`); `exclude=<id>` skips one card. Without a type it picks a media card, comic, or set; outside a deck it skips pages of comics and sets unless `exclude_contained_media=false`. It counts the matches and reads the one at a random offset of the ID order, so there is no `ORDER BY RAND()` over the table. No match returns 404; an invalid type or `exclude` returns 400; an unknown deck returns 404.

`GET /api/tags` lists up to 200 tags and accepts `search`, `sort=name|usage`, and `category=general|artist|character|copyright|meta|custom`. `sort` defaults to `name`; `usage` without a search also lists unused user tags, most used first. The category filter matches `tags.category` regardless of origin (`custom` is the category `custom`) and applies before the 200-row limit; an invalid `sort` or `category` returns 400. The response shape is unchanged. `POST /api/tags` and `PUT /api/tags/{id}` take an optional `category` (default `custom` on create; an invalid value returns 400). For imported (Danbooru) tags only the category may change; a different name or aliases return 409 "Imported tag names cannot be changed." System meta tags cannot be edited (409). `DELETE` is allowed for unused user tags of any category.

**Meta tags.** Nodeck derives system tags from file properties; the metadata stays the source of truth. They have category `meta`, origin `system`, and assignment source `system`: `image`, `gif`, `video`, `animated` (GIF, video, or animated image), `sound` / `silent` (video with or without audio), `horizontal` / `vertical` / `square_image` (square when |w/h − 1| ≤ 0.05), `highres` (long side ≥ 1600), `absurdres` (≥ 3200), `lowres` (< 500), `comic_book`, and `set`. They are synced after upload or replace and by a backfill at startup. If another tag already uses a meta name, that meta tag is skipped with a warning. `PUT` or `DELETE` of a meta tag on a card returns 409 "Meta tags are set from the file." They work in search and `catalog_tags` filters and count in recommendations as `meta` (multiplier 0.3). The card page shows them as orange chips in a **File** group.

The gallery and deck pages share one card browser, so search, filters, and paging behave the same on both. Cards on a deck page appear in deck order as tiles showing position, type, ID, and title; each tile has a remove port that removes only that membership. Membership properties, when present, and deck metadata are available on the page.

The card page gives the media most of the space (a media stage beside an inspector; see **Using the app**); relations and technical JSON are in the **Details** sheet. Images offer Fit / Actual size, fullscreen (when the browser supports it), and download; video uses the native player. A set page shows the selected child large, with previous/next buttons, arrow keys, swipe, thumbnails, an "n / total" counter, **Open card**, and a **Wall** toggle; set children are shown as images, so a video child shows its preview rather than playing.

On a card page, open the **Deck** popover to add the card to or remove it from regular decks without editing the deck form. A card can belong to multiple decks. The Decks control searches decks by title and can create a new deck inline with **Create and add**. **Remove from deck** on a deck page removes only that membership; the card and its other deck memberships remain. The API exposes non-system memberships through `GET /api/cards/{cardId}/decks` and adds or removes a link idempotently through `PUT` or `DELETE /api/decks/{deckId}/cards/{cardId}`.

On a comic card, the reader starts in **Single page** mode. Use **Previous**/**Next**, choose a page from the thumbnail strip, press Left/Right while the reader has focus, or swipe horizontally on the page to move through it. Select **Long scroll** to view all pages in order. Click a displayed page to open its child card.

At the bottom of a media, comic, or set card, the **Recommended** rail uses that card as context. Switch between **Collections**, which groups child pages under their comic or set, and **Pages**, which can show individual pages. Scroll the rails horizontally by touch, trackpad, or their arrow buttons.

Video and GIF processing requires `ffmpeg` and `ffprobe`. The backend Docker image includes them; install FFmpeg separately when running the backend outside Docker. Video transcoding runs during the upload request with a 10-minute timeout, so an incompatible video may take longer to save. The card API keeps `contentUrl` for the original and supplies `playbackUrl` when it creates a playback copy; the card page uses that copy for playback and links to the original file. A video's stored width and height are its displayed size: a phone video with a display rotation of 90 or 270 degrees reports the rotated size, matching playback and poster. Existing cards are not re-probed.

For GIF and video, automatic preview selection samples up to ten points across the file and generates an animation of up to about three seconds with a poster. The card API exposes `posterUrl`; the video viewer uses it before playback. On the media edit page, use the Preview start slider or seconds field and **Save preview** to regenerate both files at that point. **Reset to automatic** selects a new start automatically. The API equivalent is `PUT /api/cards/{id}/preview` with `{ "startSeconds": 12.5 }`, or `null` to reset. GIF metadata is read without decoding all frames and frames above 16,777,216 pixels are rejected. Selection quality has not yet been measured on real anime and realistic media.

Each processed file records how its preview was chosen in card metadata as `preview_selection`: `auto` (an automatic candidate scored at or above `Media:PreviewQualityThreshold`), `fallback` (the best candidate scored below it, shown on the edit page as **Auto (low quality)**), `poster_only`, `manual` (a start time chosen with the Preview start control), or `first_frame` (animated WebP). `preview_score` holds the automatic candidate's score and is absent for `manual`. If every animated render fails but the poster renders, the upload still succeeds and the preview is `poster.webp` (the edit page shows **Poster only**); if the poster also fails, the upload fails as before. Videos also store `frame_rate`, taken from ffprobe `avg_frame_rate` and, if that is unusable, `r_frame_rate`. GIFs with more than one frame and animated WebP files store `animated: true`.

An animated WebP keeps `media_type` `image`. Its frame count and duration are read from the RIFF `ANMF` chunks, the preview is a static image of the first frame, and ffmpeg is not involved. Images are checked with a header-only identify before full decoding: one whose width times height exceeds `Media:MaxImagePixels` is rejected for that file with `Image is too large: WxH exceeds N pixels.`

Uploads, replacements, and preview overrides each take one processing slot per file. The number of concurrent slots is `Media:MaxConcurrentProcessing`; further files wait for a slot without a timeout. Configure the media settings through `appsettings.json` or environment variables (for example `Media__MaxConcurrentProcessing`):

| Key | Default | Meaning |
| --- | --- | --- |
| `Media:MaxConcurrentProcessing` | `2` | Files processed at the same time. Values below 1 or non-numeric values fall back to the default. |
| `Media:PreviewQualityThreshold` | `0.25` | Minimum automatic preview score for `auto`; lower scores are marked `fallback`. This default has not been calibrated on real files. |
| `Media:MaxImagePixels` | `50000000` | Largest accepted still or WebP image, in pixels. |

The frame sampler that feeds image analysis runs ffmpeg outside this slot limit.

## Browser extension

The extension in `extension/` saves things from any web page into nodeck. One set of sources builds both the Chrome (and Edge, Brave, other Chromium) and the Firefox package; the Docker image includes both.

- **The popup.** Click the extension's button in the toolbar: a panel drops down under it with the images and videos of the current tab, shown with the previews the page already has (nothing large is downloaded to look at it). Click a preview to choose it or leave it out (icons and logos start unchosen); change the order by dragging a tile's ⠿ handle or with the arrows, or use **Reverse** and **All**/**None**. Title, tags the site lists, the site as a source and the page link as the source URL are filled in; remove or add tags (`artist:name`, `character:name`, `copyright:name`, `general:name`, `meta:name`; anything else is a custom tag). **Save as** is **Cards** by default (each file its own media card with the tags and source); **Comic** and **Set** make one comic or set from the chosen files in the order shown (one page is enough).
- **Right-click → Save to nodeck…** opens the same panel with just the image or video under the pointer, also when the site covers it with a transparent layer or player controls. A thumbnail that links to its full image saves the full image. **Save page images to nodeck…** and **All on page** list everything on the page.
- **Downloads.** **Save** puts the chosen files in the extension's download queue and you can move on at once: close the panel, leave the page, save from other tabs. The queue is kept by the browser and continues after the extension's background restarts; a file cut short is sent again without making a second card. **⬇ Downloads** in the panel (or **nodeck downloads** in the right-click menu) opens a page with every save: the page it came from, the files with their previews, what each file is doing — waiting, nodeck is downloading, downloading (with percent), sending to nodeck, adding tags — then **✓ Saved** with a link to its card (and to the comic or set), or the error and **Retry**. Filter by in progress, failed or done, and **Clear finished**. The toolbar button shows how many files are still to go.
- **How files get to nodeck.** nodeck downloads each file itself (`POST /api/cards/import-url`, with the page as Referer, which sites such as Pixiv require), so the bytes do not pass through the browser. When nodeck cannot get a file — the site refuses it, it is on a private address other than the page's own host, the format needs converting (AVIF, BMP, SVG become PNG) or the site serves files only to the logged-in browser (Pixiv Fanbox) — the extension downloads it in the browser, with the site's cookies and the page as Referer, and uploads it. If only the copy shown on the page (or the archive's thumbnail, on Kemono-based sites) can be downloaded, that is saved and marked **smaller copy**. A download that sends nothing for 45 seconds, in nodeck or in the browser, is given up so the next way can be tried. Cookies are never sent to nodeck.
- **Videos:** a video is saved when there is a single file to download: the player's own MP4/WebM/MOV file, a file named in the page's `og:video` or `VideoObject` data, or one a site rule finds (on X the MP4 of a video or GIF, picked from X's own data as you browse, so reload a post that was open before the extension was installed). Players that only stream pieces (HLS/DASH, `blob:` sources) without such a file cannot be saved; the panel says so instead of failing.
- **Animations.** A Pixiv animation (ugoira) is a zip of frames with each frame's delay; nodeck builds an H.264 MP4 from it (`POST /api/cards/import-ugoira`) in which every frame is shown for exactly its delay. GIFs and animated WebP files are saved as they are.
- Tags and sources are matched by name or alias (`long hair` and `long_hair` count as the same) and created when missing, with the category the site gave. A tag or source that cannot be applied is listed after saving; the card is kept.
- Site rules live in `extension/src/sites.js`. Among them:
  - **Pixiv:** the work's title, artist and tags; every page of a multi-page work in original size (toolbar button), or the original of the page you right-clicked; animations as MP4.
  - **Pixiv Fanbox:** a post's title, creator and tags, and its images and video files in post order, as your logged-in account sees them (posts above your plan say so).
  - **X:** pictures in original size (`name=orig`), all pictures and videos of a post, videos and GIFs as MP4, the author as an artist tag, hashtags as tags, and the post as the source.
  - Booru sites (Danbooru, Gelbooru, Safebooru, yande.re, Konachan, e621) with tag categories; on a post page, and when you right-click the post's picture, the original file is saved, not the resized sample.
  - Patreon/Fanbox archive sites: a post's file and attachments in post order as originals, the creator as an artist tag and the service (Patreon, Fanbox…) as a tag. Archives that show posts only to logged-in users send the files from the browser.
  - DeviantArt, ArtStation, E-Hentai and nhentai.

  Each rule is a few CSS selectors or small functions, and uses only what the page already shows to your logged-in browser; the extension stores no passwords or cookies. On other sites it uses `meta` keywords, `article:tag`, `rel="tag"` links, the author and `og:site_name`. Sites change their pages, so a rule may need updating.

**Installing.** Open **Library → Browser extension** in nodeck and download the package for your browser. Each download contains the address it came from, so the extension saves to that nodeck; it can be changed (and tested) in the extension's settings.

- **Chrome and other Chromium browsers** install packaged extensions only from the Chrome Web Store or through enterprise policy; a `.crx` from your own server is refused. For a private, self-hosted extension the practical way is **Load unpacked**: unpack the zip into a folder you keep, open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked** and pick the folder. It stays installed across restarts. To update, download again, replace the folder's contents and press the reload button on the extension's card.
- **Firefox** (128 or newer) installs only add-ons signed by Mozilla. To try it, load the zip from `about:debugging#/runtime/this-firefox` → **Load Temporary Add-on…** (removed on restart). To keep it, sign the zip for yourself as an unlisted add-on on addons.mozilla.org (free, needs a Mozilla account), or use Firefox Developer Edition, Nightly or ESR with `xpinstall.signatures.required` set to `false` and install the zip from **about:addons**.
- There is no bookmarklet: a script running inside an `https` site may not send files to nodeck at an `http` address on your network, and cannot read images from other servers.

The extension asks for access to all sites so it can read tags and download images from the page you are on and send them to nodeck; it does nothing until you use the menu item or the button.

`node extension/build.mjs` builds `extension/dist/chrome/` and `extension/dist/firefox/` (unpacked, for loading during development) and the two zips; the Docker build runs it and copies the zips to `/app/extension` (`NODECK_EXTENSION_DIR` overrides the location). `GET /api/extension` lists the packages, and `GET /api/extension/{chrome|firefox}` returns one with a `defaults.json` holding the address it was downloaded from.

`POST /api/cards/import-url` takes `{ url, referer, pageUrl, title }` (and an optional `Idempotency-Key`) and creates a media card from a file nodeck downloads itself. Only `http` and `https` are accepted, and nodeck connects only to public addresses: a loopback, private, link-local or similar address is refused, also after a redirect, unless it is the same host as `pageUrl` (a site on your own network). Files over `NODECK_MAX_UPLOAD_MB` are refused with 413; a site's refusal is reported as 502.

`POST /api/cards/import-ugoira` builds a media card from an animation given as a zip of frames: JSON `{ url, referer, pageUrl, title, frames: [{ file, delay }] }` (nodeck downloads the zip, with the same address checks), or multipart `file`, `frames` and `title` (the zip is uploaded). `delay` is in milliseconds (1–60000), at most 5000 frames, and frame names must be plain image file names in the zip. The MP4 runs at 1000/gcd(delays) frames per second, so every frame starts exactly on time; when that would exceed 120 fps it keeps millisecond timestamps instead. The card's metadata records `animation_source`, `animation_frames` and `animation_duration_ms`.

## Interest signals

On a media, comic, or set page, a view is recorded once per opening after two uninterrupted seconds with loaded content meaningfully visible in the viewport; video must be playing. Switching tabs, scrolling content out of view, or pausing video interrupts the timer. `POST /api/cards/{id}/views` accepts a UUID `eventId` and `durationMs` from 2,000 to 600,000; repeating an event ID does not create another view. The library retains the most recent 500 view events.

The card page also offers a thumbs vote: up (`+1`), neutral (`0`), and down (`-1`). `GET /api/cards/{id}/vote?timeZone=Europe/Kyiv` reads today's vote; `PUT /api/cards/{id}/vote` accepts `{ "value": 1, "timeZone": "Europe/Kyiv" }` and can replace today's choice. The browser supplies its IANA time zone; the server derives the local date from its own clock. A new date allows a new vote. An unset vote has a `null` value. Favorites remain a separate action and are not changed by votes. These signals apply to one local library, without individual viewer accounts.

`GET /api/recommendations` returns ranked cards and scores. Use `mode=collections` (the default) or `mode=pages`, `limit` from 1 to 50 (default 20), and optional `contextCardId` for the **Similar** list of a card (described below). Without it, the feed is "For you": views from the last 30 days and daily votes from the last 90 days build a tag profile; assigned tags also drive candidates. A tag's specificity is `spec(t) = categoryMultiplier · ln(1 + N/(1 + df)) / ln(1 + N)`, where `N` is the number of top-level cards and `df` the tag's card count, so rarer tags and categories such as artist and character count more than common or meta tags. A card's score is the sum of: `WAffinity` · `AffinityScale` (default 8) · Σ spec(t) · clamp((profile(t) − own share) / max|profile|, −1, 1) / (Σ spec(t) over the card's tags + `AffinitySpecPrior` (default 2)), a specificity-weighted mean of normalised profile weights. The card's own votes and views are removed from the profile before it is scored (leave-one-out), and the prior shrinks sparsely tagged cards, so a single-tag card does not rank first. Repeated daily votes raise their tags relative to the rest of the profile; `WSuggest` · up to 3 from pending, not yet assigned tag suggestions with confidence of at least `SuggestMinConfidence` (reduced-weight signal; rejected suggestions are ignored; pending suggestions also add candidates); `WSelfVote` · the card's own votes (+2 / −3, clamped to ±8); minus `WSeen` · up to 3 for decayed views in the last `SeenWindowDays`; it applies to every viewed card, including one whose latest vote is `+1`, which therefore returns after the window; plus `WFresh` · 2/(1 + age_days/7). Views no longer raise the viewed card's own score; they feed the tag profile. Freshness also ranks a library with no history. During selection, the first related follow-up is unpenalized; each tag repeated beyond the second incurs a `WDiversity` penalty (default 4). The response score is the card's score at selection, after this penalty. Equal scores favor the higher card ID. A card's latest negative vote excludes it from recommendations. The collections mode folds child pages into their parent; pages mode can show individual pages, capped at three per comic or set. Ranking uses one UTC instant per request. Weights live in the `Recommendations` section of `backend/appsettings.json` (`WAffinity` 1, `WSuggest` 0.5, `WSelfVote` 1, `WSeen` 1.5, `WFresh` 1, `WDiversity` 4, `SuggestMinConfidence` 0.5, `SeenWindowDays` 3, `AffinityScale` 8, `AffinitySpecPrior` 2, `CategoryMultipliers` artist 1.5, character 1.3, copyright 1.2, custom 1.2, general 1.0, meta 0.3, `UnknownCategoryMultiplier` 1.0); other constants, such as window lengths and caps, have defaults in `RecommendationOptions`. Weights have not been calibrated; they were only checked on one real library (see the journal in `docs/product-plan.md`). Limits: `card_tag_suggestions` has no index on `tag_id`, so the suggestion candidate query scans that table; `N` counts top-level cards without a file-availability check; the seen penalty considers only the 500 most recent views.

**Similar** (`contextCardId`) is ranked by the open card's content only; votes, freshness, and the viewing profile do not lift a card there, so liked or new cards no longer repeat on every card's list. The open card is described by its tags and sources: a page adds its comic's or set's own tags at half weight, and a comic or set adds its pages' tags weighted by √(share of pages that carry the tag). System meta tags (`image`, `horizontal`, `lowres`, and the rest of the automatic file tags) are ignored, and other `meta`-category tags count `SimilarMetaMultiplier` (0.1). Each tag or source counts with the specificity above (a source with `SimilarSourceMultiplier`, 1.2), and the content score is the cosine between the open card's and the candidate's weighted vectors, so a card with very many tags no longer matches everything. Confident pending suggestions of the open card's tags count as tags scaled by confidence. When the visual tagger has stored label probabilities (`card_visual_features`), their cosine above the candidates' median adds up to `SimilarVisualWeight` (0.3); a perceptual hash within `SimilarHashMaxDistance` (12) bits adds up to `SimilarHashWeight` (0.2). The score is `SimilarScale` (10) × that sum, minus `SimilarSeenPenalty` (1) for a card viewed in the last `SeenWindowDays`. Candidates are the `SimilarCandidateLimit` (400) cards sharing the open card's `SimilarContextTagLimit` (48) most specific tags, cards from the same sources, cards with a pending suggestion of one of its tags, and the 50 closest perceptual hashes; the newest cards (score 0) fill the list only when there are too few. During selection, a card loses `SimilarScale` × `SimilarDiversity` (0.25) × its largest cosine to an already chosen card over tags the open card does not have, which spreads near-identical variants. The open card, its comic or set, and that collection's other pages never appear; the **Collections**/**Pages** switch works as above, a collection scoring as its best page. A card whose latest vote is negative is excluded. On a seeded test library of 6,550 cards and 213,000 tag assignments (`SimilarBenchmark` in `backend/tests/SimilarBenchmarkTests.cs`, run with `NODECK_SIMILAR_BENCHMARK=1`), 200 cards' first 24 Similar cards changed from 174 distinct cards with one card on every list, 36 cards taking 86% of all places and 7% sharing the open card's topic, to 3,204 distinct cards, no card on more than 4% of lists and 99% on topic; a request took 124 ms instead of 365 ms. No migration or new index is needed.

In collections mode, up to three strongest child signal weights contribute to a parent, so longer comics and sets do not gain a score merely from having more pages. `GET /api/recommendations/daily?timeZone=Europe/Kyiv&limit=30` accepts an IANA time zone and a limit from 1 to 50 (default 30), returning `{items, localDate, timeZone}`. The server orders eligible top-level cards deterministically by local date, time zone, and card ID. Cards created on the current local day cannot change an established selection; a library with no older cards can show its first day's cards. Deleted cards and cards whose latest vote is `-1`, including a negative vote on a child, are excluded. The daily selection is not a saved deck. The recommended feed draws from bounded candidate pools, including up to 200 newest top-level cards, and does not provide pagination.

Both recommendation endpoints check stored files before returning a card. Media needs a readable original and, when its metadata declares a playback file path, a readable playback copy; a JSON `null` playback path needs no copy. A comic or set needs a readable cover preview and at least one readable child media file. Missing, unreadable, and paths that resolve lexically outside the storage root fail the check. The daily endpoint scans its deterministic order in pages of 100, up to 5,000 candidates per mode, filling result slots with readable cards; it considers today's uploads only if no older readable card is found. Child checks scan at most 10,000 rows per batch of 100 collections. These caps can leave a result short of its requested limit even when readable cards exist beyond them. If a preview URL fails in the browser, its tile shows the card type instead.

## Danbooru tag vocabulary (optional full import)

The WD label seed in the next section is enough to start image tagging. To add the complete Danbooru tag and alias vocabulary later, use a contactable User-Agent. Keep MySQL running; the import command starts a one-off backend container and does not start the API server:

```bash
docker compose up -d mysql
docker compose run --rm -e NODECK_DANBOORU_USER_AGENT='nodeck/1.0 (contact: you@example.com)' backend import-danbooru-tags
```

The importer fetches tags before aliases, maps Danbooru categories to general, artist, copyright, character, and meta, and preserves local tags and assignments when names collide. It reports conflicts per page. Each completed page saves its cursor in MySQL, so rerun the same command after an interruption. `--max-pages N` limits a run for an initial trial; a later run resumes. `--refresh` starts a complete pass over an already finished import to pick up changes from Danbooru. Use it once, then resume without `--refresh` if interrupted. The importer limits requests to about one per second and retries temporary server errors. The API and gallery remain usable while the vocabulary is imported, but importing a large dictionary can take time.

Inferred tags appear on the card immediately with `assignmentSource: "auto"` and remain reviewable. Approving one changes it to `"confirmed"`; rejecting one removes its assignment and remembers the rejection. Tags added directly remain `"manual"`. The card page supports individual decisions, all pending tags, or a selected subset. Existing pending proposals are activated when the API next starts. The API reads pending proposals at `GET /api/cards/{id}/tag-suggestions`, records one decision at `PUT /api/cards/{id}/tag-suggestions/{tagId}/decision`, and records a batch at `PUT /api/cards/{id}/tag-suggestions/decision` with `{ "decision": "accepted", "tagIds": [1, 2] }` (omit `tagIds` to decide all pending tags).

To replace a wrong suggestion, use **Correct** in the card catalog panel and pick another tag with the tag search. The API call is `PUT /api/cards/{cardId}/tag-suggestions/{tagId}/correction` with `{ "replacementTagId": 7 }` and returns `204`. It returns `400` when the replacement is the same tag or an invalid ID, `404` when the replacement tag or the suggestion does not exist, and `409` when the suggestion was already accepted. The suggestion becomes rejected and the replacement is assigned as `"manual"`, unless it is already assigned as confirmed or manual. Repeating a correction of an already rejected suggestion whose replacement is assigned changes nothing.

Every actual accept, reject, correction, and removal of an assigned tag is appended to the `card_tag_decisions` table, with the suggested and chosen tag, decision, suggestion source, model key, and confidence, as examples for future suggestions. Idempotent repeats are not logged. Decisions made before migration 11 are not backfilled. Learned custom tags read rejections and corrections from this log as negative examples; nothing else reads it yet.

## Local image tagging

Since 0.1.1 the backend downloads the pinned WD tagger and Whisper models itself on start when they are missing (about 520 MB, SHA-256 verified, retried while offline) and seeds the WD vocabulary once they are there, so no manual step is needed. Set `NODECK_MODEL_AUTO_DOWNLOAD=false` to turn this off and use the scripts below instead.

Install the pinned [WD ViT Tagger v3](https://huggingface.co/SmilingWolf/wd-vit-tagger-v3) ONNX model and labels into the backend data volume, then seed its general and character Danbooru tags from `selected_tags.csv`. The script checks both SHA-256 hashes. The model is about 362 MB; it runs locally on CPU. After the normal `docker compose up --build` setup, run:

```bash
scripts/install-wd-tagger.sh
docker compose run --rm backend seed-wd-tags
```

`scripts/install-models.sh [wd|whisper|all]` does the same for both models in one step using only Docker: it runs the installers inside a throwaway `alpine` container, so the host needs no curl or sha256sum. No backend restart is needed, because the analysis workers look for the model files on every cycle. The WD tag vocabulary is then seeded automatically the first time the backend sees the model files (about 10 seconds); the manual `docker compose run --rm backend seed-wd-tags` command still works.

The seed is safe to rerun: it preserves existing tags, reports name or ID conflicts, and records readiness separately from the complete Danbooru import. The running backend then processes queued image jobs automatically; a full Danbooru import can follow later. The model and labels persist in `volumes/app_data/`, and the seeded catalog persists in MySQL under `volumes/mysql_data/`. Keep these data directories out of Git; the seed needs no Danbooru User-Agent. Speech recognition has its own setup below, unchanged by this step.

Once the model is installed and either the WD seed or the full Danbooru tag import is complete, the backend automatically analyzes newly uploaded or replaced JPEG, PNG, WebP, GIF, MP4, MOV, and WebM media cards, including pages added to a comic or set. Static images use their preview; GIF and video use up to 30 baseline frames sampled across ten parts of the original file, plus up to ten frames probed between visibly different parts. The optional scene probes have a 15-second budget and are kept only when distinct from both neighboring baseline frames. Repeated frames reuse one inference, and tags are combined by peak confidence and appearances in different parts. MySQL stores each job so a restart does not discard it. The worker runs one analysis at a time, retries failures up to five times, and discards results when the media was replaced during analysis. Automatic tags can then be reviewed on the card page. `GET /api/cards/{id}/analysis` shows a job's state, attempt count, next attempt time, and last error; a card without an analysis job returns 404.

To analyze an older media card, run `docker compose run --rm backend analyze-card 123`, replacing `123` with its ID. The schema upgrade does not queue existing cards at once; the learned-tag backfill re-analyses them in small low-priority batches (see [Learned custom tags](#learned-custom-tags)). The model submits up to 40 general or character tag proposals matched by Danbooru ID. Custom tags are proposed by the learned classifiers described below; calibration of both on anime and realistic samples remains separate work. The model and labels are stored under `volumes/app_data/models/wd-vit-tagger-v3/`. Set `NODECK_TAGGER_MODEL_DIR` to use another model directory.

## Learned custom tags

The WD model only knows Danbooru tags. Your own custom tags (for example a kink, subject, toy, or presentation type) are learned from the cards that already carry them, and then proposed on other cards.

- **Features.** Each visual analysis also stores the card's feature vector: the WD probabilities of all its labels (Danbooru general, character, and rating), kept sparse (values of at least 0.02, at most 384 per card). For a GIF or video each label takes its peak over the analysed frames. Features are stored in `card_visual_features` for the analysed revision; replaced media is not scored until its new analysis finishes.
- **Examples.** A custom tag (`origin` user, category `custom`, not a legacy tag card) is learned once at least 5 analysed cards carry it as `manual` or `confirmed`. Unreviewed `auto` assignments and pending suggestions are not examples. Cards where the tag was rejected or corrected away (`card_tag_suggestions` and `card_tag_decisions`) are hard negatives with triple weight. All other analysed cards are ordinary negatives, sampled to at most 3000 per tag; pages of a comic or set that carries the tag are left out, because the tag may describe only some pages.
- **Model.** One L2-regularised logistic regression per tag. Three-fold cross-validation chooses the threshold: the lowest cut where the estimated precision on the whole library is at least 0.8, with at least 3 correct examples above it and never below 0.5. A tag that cannot reach this proposes nothing until it has better examples. The model, threshold, cross-validated precision and recall are stored in `learned_tag_models`.
- **Proposals.** A card gets at most 10 learned tags, those scoring above their tag's threshold, except tags already assigned by hand, accepted, or rejected on that card. They use `suggestion_source` `learned` and model key `learned-lr-v1:g<generation>`, so they appear like other automatic tags (dashed outline until reviewed), and **Accept**, **Reject**, **Correct**, **Accept all**, and the decision log work unchanged. The confidence is the classifier's probability; it is not calibrated across tags.
- **Retraining.** A background worker checks every minute. It retrains all tags when examples, decisions, or features have changed, at most every 10 minutes, then rescores every analysed card with the new generation. Learned proposals that no longer pass are withdrawn, with their unreviewed automatic assignment; reviewed tags and proposals from other sources are kept.
- **Backfill.** Cards analysed before this version have no stored features, and cards imported without analysis have none either. With `NODECK_LEARNED_TAGS_BACKFILL=true` (the default) the worker queues 25 such image, GIF, or video cards at a time with low priority: every regular job, such as a new upload, runs first. A backfill job is an ordinary analysis, so it also refreshes the card's pending Danbooru suggestions; earlier accepted and rejected decisions are kept. Videos take minutes each, so a large library takes hours to days; set the variable to `false` to stop queuing more.
- **Status.** `GET /api/learned-tags` returns the generation, last training time, number of analysed cards and of cards still to score, and per tag its example counts, threshold, cross-validated precision and recall, and whether it proposes. There is no per-tag switch or threshold setting yet; reject wrong proposals to teach the model, or remove the tag's examples.

The thresholds come from your own examples and have not been measured on a real library. With few or inconsistent examples a tag proposes nothing, which is intended. Set `NODECK_LEARNED_TAGS=false` to turn the feature off; stored features and models stay in the database and are unused.

## Local speech recognition

Install the pinned multilingual Whisper base and Silero VAD models, then build the backend with its bundled [whisper.cpp v1.9.5](https://github.com/ggml-org/whisper.cpp/releases/tag/v1.9.5) CLI:

```bash
scripts/install-whisper-models.sh
docker compose up -d --build backend
```

New or replaced videos with an audio stream receive a separate speech job. The worker reads up to ten minutes of the original video's audio, converts it to mono 16 kHz WAV, runs locally on two CPU threads, and renews its database lease during recognition. Jobs retry up to five times. `GET /api/cards/{id}/speech-analysis` returns the job state, detected language, processed duration, truncation flag, and separate speech and English-speech flags; it returns 404 when no job exists. A silent audio stream does not count as English speech: empty or inconclusive recognition leaves the flags and language `null`. Existing videos are not queued by migration 7.

When English speech is detected, the worker checks exact phrases of two to four English words against existing tag names and aliases. Eligible tags are Danbooru `general` tags or custom tags previously assigned manually or confirmed on any card. It can add up to ten reviewable automatic speech tags with a heuristic confidence of at most `0.72`; this score has not been calibrated on real media. Negated or quoted phrases and nearby mentions of tag terminology are excluded conservatively, so some spoken matches may be missed. Matching does not infer general semantic similarity or create tags from transcript words. The transcript remains transient: proposals store tag IDs, scores, and a model key; match evidence stores tag IDs, a rule ID, and numeric segment start/end times. Transcript text is not stored in MySQL or returned by the API. Reanalysis replaces pending speech tags while preserving accepted, rejected, and manually assigned tags. A pending visual proposal for the same card and tag takes precedence over a speech proposal; visual reanalysis can replace a pending speech proposal. Accuracy on real media remains to be measured.

The installer verifies SHA-256 hashes and stores models under `volumes/app_data/models/whisper/`; keep them out of Git. Set `NODECK_WHISPER_MODEL_DIR` for another directory and `NODECK_WHISPER_CLI` for another CLI path. An absent or invalid model leaves jobs pending without consuming their attempts. Recognition has a 20-minute process limit and may be slow on CPUs; videos longer than ten minutes are marked `truncated` because only their first ten minutes are analyzed.

## Database upgrades and recovery

Schema changes are recorded in `schema_migrations` and run once, in order, while the API holds a migration lock. A populated library will not upgrade until a matching backup is available. The API checks its database name, schema version, row counts, app file count, and both backup checksums before changing the schema. MySQL schema changes cannot be rolled back as one transaction, so a failed upgrade must be restored from backup while the backend is stopped.

Migration 7 creates a separate durable speech-analysis job table for video audio. New or replaced videos with an audio stream receive a pending speech job; replacing one with silent media removes that job. Existing cards are not queued by the migration. A backup for this migration must be created with the updated backup script so its manifest includes the speech-job row count.

Migration 8 adds `suggestion_source` to tag proposals with `visual` as the default for existing rows. It distinguishes visual and speech proposals while keeping prior decisions intact.

Migration 9 creates separate `card_view_events` and `card_daily_votes` tables. The updated backup script includes both tables' row counts in its manifest, which the API verifies before a populated-library upgrade.

Migration 10 adds `card_creation_requests` to retain keyed creation results and deleted-card tombstones. The backup script records `count.card_creation_requests` in its manifest; the migration check accepts a missing count only for backups made before version 10, when the table did not exist. Create a current backup before upgrading a populated library.

Migration 11 (`tag-decision-log-v1`) creates the append-only `card_tag_decisions` table. The backup script records `count.card_tag_decisions` in its manifest, and the migration verifies that count. A manifest without that key, made before version 11, is accepted only while the database is below version 11. Existing rows and files must be unchanged by the migration.

Migration 12 (`card-content-hash-v1`) adds `cards.content_sha256`, the lowercase hex SHA-256 of the full original file. It adds no counted table, so the backup script is unchanged. Existing media is hashed at startup by the backfill service (see Bulk import).

Migration 13 (`learned-custom-tags-v1`) adds `priority` to `card_image_analysis_jobs` (0 for existing and new jobs, 1 for backfill), allows `learned` as a suggestion source in `card_tag_suggestions` and `card_tag_decisions`, and creates `card_visual_features`, `learned_tag_models`, and `learned_tag_state`. The new tables hold derived data that is rebuilt from analyses and tag assignments, so they are not counted in the backup manifest and the backup script is unchanged. Existing rows are unchanged.

Migration 14 (`card-duplicates-v1`) creates `card_perceptual_hashes` (derived fingerprints, rebuilt in the background) and `card_duplicate_dismissals` (pairs marked as not duplicates). Neither is counted in the backup manifest, so the backup script is unchanged; a populated library still needs a current backup manifest before the upgrade. Existing rows and files are unchanged.

Before upgrading an existing library, keep MySQL running and create a backup from the project root:

```bash
scripts/library-backup.sh backup ./backups
```

The command stops the backend, writes `database.sql`, `app_data.tar`, and `manifest.txt` into a new timestamped directory, and leaves the backend stopped. Downloaded models under `volumes/app_data/models` are excluded from the archive (re-download them with `scripts/install-models.sh`), and a restore keeps the models that are already installed. Add the generated directory name to `.env` (do not commit `.env`):

```dotenv
NODECK_MIGRATION_BACKUP_DIR=./backups
NODECK_MIGRATION_BACKUP_MANIFEST=/app/migration-backup/nodeck-YYYYMMDDTHHMMSSZ-XXXXXXXX/manifest.txt
```

Then start the updated backend with `docker compose up -d --build backend` (from a release bundle: `docker load` the new image, then `docker compose up -d`). For an installation running the backend outside Docker, set `NODECK_MIGRATION_BACKUP_MANIFEST` to the host's absolute manifest path. A fresh empty database needs no backup acknowledgement. The backup script also works after a schema version is already installed, when preparing for a later upgrade.

If the upgrade fails, keep the backend stopped and restore the same snapshot:

```bash
scripts/library-backup.sh restore ./backups/nodeck-YYYYMMDDTHHMMSSZ-XXXXXXXX --confirm-restore
```

The restore command verifies both archives, replaces the configured database, and moves the current `volumes/app_data` aside before installing the saved files. Review the error before starting the API again; use the previous application version or fix the migration first. Do not resume writes between taking the backup and completing the upgrade.

On hosts without GNU tar, awk, `find -printf`, `sha256sum` or `mktemp` (such as ZimaOS), use the Docker-only variant. It takes the same arguments and runs `library-backup.sh` inside a container, so only Docker is needed:

```bash
scripts/library-backup-docker.sh backup ./backups
scripts/library-backup-docker.sh restore ./backups/nodeck-YYYYMMDDTHHMMSSZ-XXXXXXXX --confirm-restore
```

`scripts/export-db.sh [dir]` writes a readable SQL dump (`nodeck-db-<UTC timestamp>.sql`, default directory `./backups`) with `mysqldump` inside the MySQL container. It does not stop the app and needs only Docker; it is a way to read or move the data, not a replacement for the full backup above, because it does not include files.

## Building a release

`scripts/build-release.sh` builds `nodeck-app:<VERSION>` for `linux/amd64` (version from the `VERSION` file) and assembles `release/nodeck-<version>-amd64.tar.gz`. Nothing is pushed anywhere. The archive extracts to a `nodeck/` folder containing:

- `images/nodeck-app-<version>-amd64.tar` (the image, from `docker save`);
- `docker-compose.yml` (from `deploy/docker-compose.release.yml`, referencing the image instead of building it);
- `.env.example` (with `MYSQL_HOST_PORT=33306`), `VERSION`, `database/init/`, and `scripts/`;
- empty `volumes/app_data/*` folders and `backups/`;
- `SHA256SUMS`.

The archive carries no `.env`, no `volumes/mysql_data`, and no user data, so unpacking a newer version over an existing install does not overwrite them. Only amd64 is built. The target host needs only Docker.

**Published image.** `.github/workflows/docker.yml` builds the same image on GitHub Actions. A push to `main` publishes `ghcr.io/cabinet-being/nodeck:main`; a tag `vX.Y.Z` (which must match `VERSION`) publishes `:X.Y.Z` and moves `:latest`, which `docker-compose.zima.yml` uses. The GHCR package must be public for ZimaOS to pull it without logging in.

## Installing on ZimaOS

nodeck installs on ZimaOS (and CasaOS) through the dashboard by importing one compose file, the same way as other custom apps. ZimaOS pulls the image `ghcr.io/cabinet-being/nodeck:latest` (published by GitHub Actions for every release) and `mysql:8.4`; no SSH, archive or build is needed. Tested on ZimaOS 1.6.1; menu names may differ in other versions.

**Requirements.** ZimaOS on x86_64 (the image is amd64 only); about 2 GB of free RAM recommended; about 1.5 GB of disk for the images plus about 520 MB for models and space for your library; internet access.

1. Open [`docker-compose.zima.yml`](docker-compose.zima.yml) and copy its whole content (or download the file).
2. In the ZimaOS dashboard click **+** in the apps area, choose **Install a customized app**, then click the **Import** icon in the top right corner of the dialog and paste the content (or upload the file).
3. Replace **every** `change-me` with your own password: `MYSQL_PASSWORD` in both services and `MYSQL_ROOT_PASSWORD`. Use letters and digits; the same password in all three places is fine. Do this before the first start: MySQL keeps the first password it starts with, and nodeck refuses to start while a password is `change-me`. When you reinstall over an existing `/DATA/AppData/nodeck`, use the same password as before.
4. Optionally change the host port `5080` (avoid 80 and 443, which ZimaOS uses), `TZ`, or the `/DATA/AppData/nodeck` paths if your AppData folder lives on another disk (for example `/ZimaOS-HD/AppData`).
5. Click **Install**. When both containers run, open nodeck from its dashboard tile or at `http://ZIMA-IP:5080`.

On the first start nodeck creates its database and downloads the tagging and speech models (about 520 MB) in the background into `/DATA/AppData/nodeck/data/models`. You can use the app right away; automatic tags appear once the download finishes. Set `NODECK_MODEL_AUTO_DOWNLOAD` to `false` to skip the download.

**Updating.** Releases move the `latest` image tag. Use the app's update action in the dashboard if your ZimaOS version offers one. Otherwise, over SSH (`sudo -i` first):

```bash
docker pull ghcr.io/cabinet-being/nodeck:latest
```

Then recreate the container, for example by opening the app's settings in the dashboard and saving them. Your data stays in `/DATA/AppData/nodeck`. When the release notes say an update changes the database schema, follow their steps: nodeck refuses to migrate a populated library without a verified backup (see **Database upgrades and recovery**).

**Backing up.** Copy `/DATA/AppData/nodeck/data` (originals and settings; `cache` and `models` can be skipped) and save a database dump. Over SSH:

```bash
docker exec nodeck-mysql sh -c 'exec mysqldump -u"$MYSQL_USER" -p"$MYSQL_PASSWORD" --single-transaction --routines "$MYSQL_DATABASE"' > /DATA/AppData/nodeck/backups/nodeck-$(date +%F).sql
```

**Uninstalling.** Uninstall the app in the dashboard. The `/DATA/AppData/nodeck` folder stays; delete it only if you also want to delete your library.

**Troubleshooting.**

- nodeck stops right after start with a message about `change-me`: a password in the compose file is still the placeholder. Edit the app's settings, set the passwords and save.
- nodeck keeps restarting with `Access denied for user 'nodeck'`: MySQL kept the password from its first start (for example from an earlier install). Put that password back. If the library is still empty, you can instead stop the app and move `/DATA/AppData/nodeck/mysql` aside; MySQL then starts fresh with the current password.
- nodeck keeps restarting with `Unable to connect to any of the specified MySQL hosts`: the containers cannot see each other. The compose file must keep its `networks` section; without it ZimaOS puts both containers on Docker's default `bridge` network, where names do not resolve. Reinstall from the current [`docker-compose.zima.yml`](docker-compose.zima.yml).
- Port already in use: change the host side of `5080:8080`.
- The app does not open or tagging never starts: look at the container logs in the dashboard (or `docker logs nodeck` over SSH); model download progress is logged there.
- Slow or killed containers: check free memory; about 2 GB is recommended, and image analysis and video transcoding use several CPU cores.

### Alternative: release bundle over SSH

`scripts/build-release.sh` produces an archive with the image, a compose file and Docker-only helper scripts (see **Building a release**). Use it for a device without access to GHCR. Installed this way, the app is managed from the command line and does not appear in the dashboard.

1. Enable **Settings → Developer Mode → SSH Access**, connect, and run `sudo -i`.
2. Put the archive into the AppData folder (`/DATA/AppData`, or the folder shown in the **Files** app), unpack it, and load the image:

```bash
cd /DATA/AppData && tar -xzf nodeck-VERSION-amd64.tar.gz && cd nodeck
docker load -i images/nodeck-app-VERSION-amd64.tar
```

3. Create `.env` with two generated passwords and start the stack:

```bash
cp .env.example .env
sed -i "s/^MYSQL_PASSWORD=.*/MYSQL_PASSWORD=$(tr -dc A-Za-z0-9 </dev/urandom | head -c 24)/; s/^MYSQL_ROOT_PASSWORD=.*/MYSQL_ROOT_PASSWORD=$(tr -dc A-Za-z0-9 </dev/urandom | head -c 24)/" .env
docker compose up -d
```

4. Open `http://ZIMA-IP:5080` (`BACKEND_HTTP_PORT` in `.env`). Models download automatically on the first start.

To update, back up with `bash scripts/library-backup-docker.sh backup ./backups`, unpack the new archive over the same folder (it contains no data, `.env` or backups), `docker load` the new image and run `docker compose up -d`. To restore, run `docker compose stop backend`, then `bash scripts/library-backup-docker.sh restore ./backups/<backup directory name> --confirm-restore`, then `docker compose up -d`. `docker compose down` removes the containers; the folder keeps your library.

## Where your data lives (and what you may touch)

With the ZimaOS import, data lives in `/DATA/AppData/nodeck`: `data/` holds what the table below calls `volumes/app_data/`, `mysql/` is `volumes/mysql_data`, and `backups/` is `backups/`. With the release bundle or a source checkout, everything is stored as plain folders next to `docker-compose.yml` (for example `/DATA/AppData/nodeck`):

| Path | What it holds | Notes |
| --- | --- | --- |
| `volumes/app_data/cards/<id>/original.<ext>` | The original file as uploaded, renamed by card id. | The mapping card to file, titles, tags and decks live in MySQL. |
| `volumes/app_data/cache/cards/<id>/` | Previews and posters. | Regenerable. |
| `volumes/app_data/uploads`, `tmp` | Uploads in progress. | |
| `volumes/app_data/models` | WD tagger and Whisper models. | Downloaded again automatically when missing. |
| `volumes/app_data/config`, `user-data` | Application settings and user data. | |
| `volumes/mysql_data` | MySQL internal files. | Binary. Do not copy or edit while MySQL runs. |
| `backups/` | Backup snapshots and SQL dumps. | |

**Ownership.** Files written by the app are owned by root (a ZimaOS SSH session runs as root after `sudo -i`). `mysql_data` is owned by the MySQL user (uid 999).

**Safe while the app runs:** reading or copying originals and previews, and reading SQL dumps.

**Not safe:** deleting or renaming files under `cards/` (the database still points at them; delete cards in the app instead) and touching `mysql_data`. To move the database use a SQL dump or a backup, never a copy of `mysql_data`. Copying files into `cards/` does not import them; use the **Import** page.

**Moving to another app.** Originals are plain files. A SQL dump (`scripts/export-db.sh`, or the `mysqldump` command under **Backing up**) has the tables `cards`, `tags`, `card_tags`, `decks` and others to map card ids to titles, tags and decks. Desktop database tools can connect too: with the release bundle set `MYSQL_BIND_ADDRESS=0.0.0.0` in `.env` (port `MYSQL_HOST_PORT`); with the ZimaOS import add a port such as `3306:3306` to `nodeck-mysql` in the app's settings. Use the user and password you set.

## Project Structure

```text
nodeck/
├── docker-compose.yml
├── .env
│
├── backend/
│   ├── Dockerfile
│   ├── MyApp.Api.csproj
│   ├── Program.cs
│   ├── appsettings.json
│   └── src/
│
├── frontend/
│   ├── components.json
│   ├── package.json
│   ├── vite.config.ts
│   ├── index.html
│   └── src/
│       ├── components/
│       │   └── ui/
│       ├── lib/
│       └── index.css
│
└── volumes/
    ├── app_data/
    │   ├── config/
    │   ├── uploads/
    │   ├── cache/
    │   ├── cards/
    │   └── user-data/
    │
    └── mysql_data/
        └── /var/lib/mysql
```

## Configuration

The backend should keep application settings in the standard ASP.NET Core configuration files and environment variables. MySQL connection settings should be provided through `.env` and passed into the backend container by Docker Compose.

The MySQL container should store database files in `volumes/mysql_data`, while application files such as uploads, cache, generated card assets, and user data should live under `volumes/app_data`.

The frontend should keep Vite configuration in the frontend project and use an environment variable for the API base URL when the backend address differs from the default development setup.

shadcn/ui is configured through `frontend/components.json`. Shared UI primitives live in `frontend/src/components/ui`, shared helpers live in `frontend/src/lib`, and the `@` import alias points to `frontend/src`.

## Development

- Backend: ASP.NET Core Minimal API on .NET 9.
- Database: MySQL in a dedicated Docker container.
- Runtime: backend container composed together with the MySQL container.
- Frontend: React 18 with Vite.
- UI: shadcn/ui components on top of Tailwind CSS 4.
- UI model: media, comics, and sets are cards; tags and sources are catalog entries; decks contain card references.

Recommended development flow:

1. Start the composed backend and MySQL services.
2. Start the Vite dev server.
3. Build interface pieces from shadcn/ui primitives in `frontend/src/components/ui`.
4. Update card, tag, or deck behavior in small increments.
5. Keep API contracts and UI state aligned when changing gallery data models.

## Roadmap

```mermaid
timeline
    Step 1
    Step 2
    Step 3
    Step 4
    Step 5
```

## Development Board

```mermaid
---
config:
  kanban:
    ticketBaseUrl: 'https://github.com/TimCixo/nodeck/issues/#TICKET#'
---
kanban
    backlog[Backlog]
    todo[Todo]
    inProgress[In Progress]
    testing[Testing]
    done[Done]
```

## Contributing

Contributions are welcome.

You can help by:
- reporting bugs;
- suggesting new features;
- improving documentation;
- testing the gallery with different card, tag, and deck structures;
- submitting pull requests.

Before making large changes, please open an issue first to discuss the idea.

## License

This project is licensed under the terms of the license included in the repository.

See the LICENSE file for details.

## Credits

Created by [TimCixo](https://github.com/TimCixo).

Built as a card-first gallery for collecting, tagging, and arranging visual objects into decks.
