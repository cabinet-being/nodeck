# Changelog

All notable changes to nodeck are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

### Added

- **Open a random card.** A shuffle button in the top bar and **Random card** in the command palette (Ctrl/⌘K) open a random media card, comic or set, never the one already open. The gallery's **Random** button picks from what the gallery shows: the same search, tag and source filters and Collections or Pages mode (on a deck page, from that deck). API: `GET /api/cards/random` takes the card list's filters plus `exclude` and returns `{ "id": … }`, or 404 when nothing matches; it uses a count and a random offset instead of `ORDER BY RAND()`.
- **Make a comic or set from cards you already have.** Gallery, deck pages and Favorites have a **Select** button: tap media cards in page order (each shows its number, and the choice carries across result pages), then **Make comic**, **Make set** or **Add to…** an existing comic or set. The panel lets you name it and drag pages into order before saving. A media card's ··· menu has **Add to comic or set**; a comic's or set's ··· menu has **Add or reorder pages**. Page lists on **New card → Group existing** and the edit page can now be reordered by dragging.
- `GET /api/cards` accepts `collapse_pages=true` and returns `parentCardId` on each card.
- **Find and merge duplicates.** **Library → Duplicates** lists cards with the same file and images or GIFs that look alike (a resized or re-encoded copy), with previews, size, resolution, tags, decks and comic membership. Pick the card to keep and **Merge**: tags, sources, decks, Favorites, comic or set page places, relations, tag suggestions and decisions, votes and views move to it, an empty title and missing properties are filled in, and every merged card's own title, properties and file details are kept in its metadata before the copies and their files are removed. The kept card's page lists them under **Merged copies**. **Not duplicates** hides a group for good, and **Merge all exact** merges every identical-file group at once. API: `GET /api/duplicates`, `POST /api/duplicates/merge`, `POST /api/duplicates/dismiss`.
- **Browser extension.** **Library → Browser extension** offers a Chrome/Chromium and a Firefox package built from `extension/`. Right-click an image or video → **Save to nodeck…** saves it with its title, the tags the site lists (artist, character, series, general, meta), the site as a source and the page link; everything is editable before saving. The toolbar button collects a comic or gallery page's images in order; remove pages, drag or arrow them into order, and save them as a comic or set. Rules for common booru and art sites are in `extension/src/sites.js`, with a generic fallback. Chrome loads it with **Load unpacked**; Firefox loads it temporarily or needs it signed (see the README). API: `GET /api/extension`, `GET /api/extension/{chrome|firefox}`.
- Schema migration 14 (`card-duplicates-v1`) adds `card_perceptual_hashes` and `card_duplicate_dismissals`. As with earlier migrations, a populated library needs a current backup manifest (`NODECK_MIGRATION_BACKUP_MANIFEST`) before the upgrade; the backup script is unchanged.

### Changed

- **"Similar" now follows the open card's content.** Before, the card's own votes (up to +8 for a card liked on several days), freshness and the viewing profile were added to every card's Similar list, so a few liked or new cards filled most lists. On a seeded 6,550-card test library, one card was on all 200 lists checked and 36 cards took 86% of the places; now no card is on more than 4% of lists and 99% of the cards share the open card's topic (was 7%). Shared tags and sources count by rarity and category, system meta tags (`image`, `horizontal`, `lowres`…) are ignored, and a cosine keeps cards with very many tags from matching everything. The visual tagger's label probabilities and perceptual hashes add to the match when they exist, so an untagged lookalike can appear. Near-identical results are spread out, recently viewed cards step back for three days, and the open card's comic or set and its pages are left out. A request is also faster (124 ms instead of 365 ms on that library). No migration. The `Recommendations` settings `WContext`, `ContextTagWeight`, `ContextScale`, `ContextCandidateLimit`, `ContextCandidateTagLimit` and `ContextAffinityFactor` are gone; Similar has its own `Similar*` settings (see the README).
- **Browser extension 0.4.0: a download queue, animations, originals and more sites.** Saving goes into a queue that survives closing the panel, leaving the page and restarts of the extension's background; files cut short are sent again without duplicates. A **Downloads** page (from the panel or the right-click menu) lists every save with each file's state and progress, links to the cards, **Retry**, filters and **Clear finished**; the toolbar button counts the files still to go. Pixiv animations (ugoira) are saved as MP4 with each frame's exact delay through the new `POST /api/cards/import-ugoira`. On booru post pages and X the original file is saved instead of the resized or WebP copy the page shows. New rules for Patreon/Fanbox archive sites.
- **Fixed:** in the extension panel a click on a preview could scroll the list and leave the tile unclickable until the panel was reopened; clicks now always toggle, and reordering uses a drag handle.
- **Browser extension 0.3.0: a toolbar panel with progress, Cards by default, no full downloads to preview.** The extension opens as a panel under its toolbar button, bound to the tab, instead of a separate window. It shows the page's own previews and no longer downloads every original before you can save; nodeck downloads the files itself through the new `POST /api/cards/import-url` (public addresses only, or the page's own host; upload size limit and `Idempotency-Key` apply), and the browser sends a file only when nodeck cannot get it. Each file shows its progress (preparing, downloading with percent, sending, adding tags) and ends with a link to its card or an error with **Retry**; saving continues in the background when the panel closes. **Cards** is the default; comic and set are chosen explicitly. Tags and the source are looked up once per save instead of once per card. A thumbnail that links to its full image now saves the full image when right-clicked.
- **Browser extension 0.2.0: videos, single pictures and more sites.** **Save to nodeck…** is offered anywhere on a page and saves the image or video under the pointer, also behind a site's cover layer or video player controls. Videos are saved when a single file exists (the player's file, the page's `og:video`/`VideoObject` data or a site rule); streamed-only players now say they cannot be saved instead of failing. The gallery window can save files as separate **Cards** (also one picture from a gallery), shows videos, and a comic or set may have one page. New and improved site rules: Pixiv (all pages of a work in original size, artist and tags), Pixiv Fanbox (post images and files), X (original-size pictures, videos and GIFs as MP4, author and hashtags) and more video sites. Download the new package from **Library → Browser extension** and replace the old one.
- **Pages no longer appear next to their comic or set.** Deck pages and Favorites hide a page when its comic or set is in the same deck (**With pages** shows them); Manage cards hides pages unless **Show pages of comics and sets** is ticked; the search palette lists the comic or set instead of its pages. Search now also finds a comic or set by the title of one of its pages.

### Fixed

- **Kemono files failed when the full-size file could not be had.** The archive's file servers often refuse or stall on originals, and nothing was saved. Kemono and Pawchive images now fall back to the thumbnail (or the copy the page shows), marked "smaller copy"; downloads that send nothing for 45 seconds are given up instead of hanging, in nodeck and in the browser, and a failure names the reason for each copy tried.
- **Browser extension packages showed nodeck's version.** The Docker build stamped the server version (0.1.5) into the extension instead of its own; the packages now carry the version from `extension/manifest.json`.
- **Actual size cut off the top of tall images.** A long comic strip opened at actual size could not be scrolled to its first part; the viewer now starts at the image's top-left edge and scrolls to every side.
- **Import stuck at "0 of N analyzed".** Speech recognition of a long video shares the analysis lock with image tagging and can hold it for up to 22 minutes per attempt, retried up to five times, so new uploads waited for hours. Speech now waits while regular image jobs are ready; tagging an image takes seconds.
- **A comic or set needed two pages to be created, and a page could not be added anywhere else.** One page is now enough (from **Select**, **Group existing** or an upload). Pages of another comic or set can be selected and are moved out of it, with a note in the panel saying how many; a page's ··· menu offers **Move to another comic or set**. `POST /api/cards/collections` and `PUT /api/cards/{id}/children` accept `moveFromOtherCollections: true` (default false keeps the old refusal); the old collection keeps its other pages in order.
- **Favorites showed two heart buttons on every card** (since 0.1.5). Favorites now uses the regular deck view: one heart per card, search and tag/source filters like the gallery and other decks, and un-hearting a card removes it from the list at once. The page stays at `/favorites`.

## [0.1.5] — 2026-11-13

### Added

- **Page selection on long lists.** Gallery, deck pages, Manage cards, Tags, Sources, Decks, Favorites, For you and Today's picks show numbered pages with the total count (and a "go to page" field when there are more than seven). The page is kept in the URL, so links and Back return to it. Tags and sources are no longer cut off at 200, and For you and Today's picks are no longer limited to one screen (For you ranks up to `Recommendations:MaxRankedCards`, default 500).
- List APIs accept `limit`/`offset` and, with `include_total=true`, report the number of matching items in the `X-Total-Count` header (`/api/cards`, `/api/tags`, `/api/sources`, `/api/decks`); `/api/recommendations` and `/api/recommendations/daily` accept `offset` and return `total`. `GET /api/favorites?include_cards=false` returns the favorites deck without its cards.
- **Own video player with looping.** Videos (single cards, comic and set pages) play in nodeck's player instead of the browser's: loop the whole video (on by default and remembered), loop an A–B segment, playback speed 0.25–2×, frame stepping, volume, and fullscreen. Keys while the player is focused: Space/K play, ←/→ seek 5 s, ↑/↓ volume, M mute, R loop, A segment, `,`/`.` frame, `[`/`]` speed, F fullscreen.

### Changed

- **Suggested tags open like accepted ones.** Clicking a suggested tag on a card shows the gallery filtered by that tag. Accept, Reject and Correct still appear on hover or keyboard focus; on touch screens they open from the ··· button next to the tag.

## [0.1.4] — 2026-11-12

### Fixed

- **Cards could not be created when nodeck is opened over plain HTTP** (for example `http://<server-ip>:5080` on ZimaOS). Browsers provide `crypto.randomUUID` and `crypto.subtle` only on HTTPS or localhost, so every bulk-import upload failed with "randomUUID is not a function", files chosen for a comic or set disappeared, and card views were never recorded. nodeck now falls back to `crypto.getRandomValues` and a built-in SHA-256, so uploads, duplicate checks, and view tracking work on any address.
- **Comics and sets accept GIFs and videos.** Uploading a comic or set with GIF, MP4, MOV or WebM pages created only image pages before; pages now go through the same media pipeline as single cards (poster, browser playback copy, analysis). The comic reader and set viewer play video pages, and contained cards report `mediaType` (`image`, `gif`, `video`) in the API.
- **"Similar" follows the open card.** Candidates are now the cards that share the most specific tags with it, from the whole library rather than only the newest cards of a few tags, and your viewing profile only nudges the order (`Recommendations:ContextAffinityFactor`, default 0.25). Before, the list was dominated by recently viewed cards and the same cards repeated on every page.

### Added

- The **New card** page accepts a dropped file for a single media card.

## [0.1.3] — 2026-11-11

### Added

- **Learned custom tags.** nodeck learns each of your custom tags from the cards that already carry it (at least 5, added by hand or accepted) and proposes it on other cards. The visual analysis now keeps every card's WD label probabilities as features; a per-tag classifier trained on them proposes a tag only where cross-validation on your examples shows at least 80 % estimated precision. Proposals use the source `learned` and go through the usual review: Accept, Reject, Correct, and Accept all work as before, and rejected or corrected proposals teach the model as negative examples. Models retrain in the background when examples change. `GET /api/learned-tags` shows each tag's examples, threshold, precision, and recall.
- **Background backfill for older cards.** Media analysed before this version, or never analysed, is re-analysed with low priority so it can serve as examples and receive learned tags; new uploads always go first. `NODECK_LEARNED_TAGS_BACKFILL=false` stops it, and `NODECK_LEARNED_TAGS=false` turns learned tags off.

### Changed

- Schema migration 13 (`learned-custom-tags-v1`): analysis job priority, the `learned` suggestion source, and tables for features and models. Like every migration on a populated library, it needs a current backup first (see README, Database upgrades and recovery); the backup script is unchanged.

## [0.1.2] — 2026-11-11

### Changed

- **Images are tagged first.** The automatic tagging queue now analyses still images before videos and GIFs. An image takes about a second, a video minutes (many frames), so after a bulk import images get their tags within the hour instead of waiting behind every earlier video.

### Fixed

- **ZimaOS import.** ZimaOS put the imported containers on Docker's default `bridge` network, where nodeck could not find `nodeck-mysql` and restarted forever. `docker-compose.zima.yml` now declares its own network. It also no longer contains `$` (ZimaOS substitutes variables when it stores the file, which emptied the MySQL `change-me` check; nodeck itself still refuses the placeholder).
- README troubleshooting for the ZimaOS install covers the two failures above. The install is now tested on ZimaOS 1.6.1.

## [0.1.1] — 2026-11-11

### Added

- **Install on ZimaOS from the dashboard.** `docker-compose.zima.yml` is imported through **Install a customized app → Import**; it pulls `ghcr.io/cabinet-being/nodeck:latest` and MySQL, keeps data in `/DATA/AppData/nodeck`, and shows nodeck as a dashboard tile. GitHub Actions publish the image to GHCR (`:main` for every push to `main`, `:X.Y.Z` and `:latest` for release tags).
- **Models download themselves.** On start the backend downloads the pinned WD tagger and Whisper models when they are missing (SHA-256 verified, retried while offline). `NODECK_MODEL_AUTO_DOWNLOAD=false` turns this off.
- **Empty database setup without init scripts.** The backend creates the base schema in an empty database itself, so MySQL no longer needs `database/init` mounted next to the compose file.
- The backend builds its connection string from `MYSQL_HOST`, `MYSQL_DATABASE`, `MYSQL_USER` and `MYSQL_PASSWORD` when `ConnectionStrings__Default` is not set.

### Fixed

- Uploads larger than about 30 MB (typical videos) were rejected with HTTP 413 because the server kept the framework's default request limit. The limit is now 8 GB and can be changed with `NODECK_MAX_UPLOAD_MB`.

### Known limitations

- The dashboard install has not yet been tested on a real ZimaOS device.
- Schema-changing upgrades still need a verified backup made with the backup scripts from the repository or the release bundle.

## [0.1.0] — 2026-11-11

First release.

### Added

- **Library and import.** Cards for media, comics and sets with ordered child pages. Uploads recognize JPEG, PNG, WebP, GIF, MP4, MOV and WebM from content; the original is kept and incompatible video gets an H.264/AAC playback copy. GIF and video get an animated preview and a poster (start time adjustable). Bulk import with a resumable local queue, content-hash duplicate detection, and idempotent creation keys.
- **Tagging.** Local WD ViT v3 image tagger (images, GIF and sampled video frames); speech recognition with Whisper and Silero VAD, matching English phrases to existing tags; system meta tags derived from file properties; Danbooru tag vocabulary and categories (general, artist, character, copyright, meta, custom); reviewable automatic tags with accept, reject and correct, and a decision log.
- **Cards, collections and decks.** Reusable tags and sources, decks that reference cards, favorites, daily thumbs votes and view tracking, gallery search and filters with a Collections/Pages switch.
- **Recommendations.** "For you", "Today's picks" and per-card "Recommended" rails driven by views, votes, tags and freshness.
- **Redesigned UI.** Card-and-node look, command palette (Ctrl/Cmd+K), dark and light themes, mobile bottom navigation, full-height carousel edges with chevrons, whole-stage tap zones for comics and sets, and a Back button that restores tabs, search, filters, comic page, scroll and carousel position.
- **Backups and migrations.** Versioned schema migrations that refuse to upgrade a populated library without a verified backup; `library-backup.sh` and a Docker-only variant `library-backup-docker.sh`; `export-db.sh` for a readable SQL dump; models excluded from backups and kept on restore.
- **Release packaging.** One Docker image serving the UI and API (`/health` reports the version); `scripts/build-release.sh` builds an amd64 bundle with a compose file, `.env.example`, helper scripts and checksums; `scripts/install-models.sh` installs models using only Docker; WD tag vocabulary is seeded automatically; placeholder (`change-me`) passwords are refused; MySQL LAN access is opt-in (`MYSQL_BIND_ADDRESS`). Installation guide for ZimaOS in the README.

### Known limitations

- The release image is amd64 only.
- Tag quality thresholds are not calibrated; this needs a labelled sample of real files.
- Visual similarity (S2.4) is not implemented; similarity is based on tags.
- iOS Safari has not been verified.
- Tag and source lists are capped at 200 entries without paging.
- There are no automated frontend tests.
- The ZimaOS installation has not been tested on a real ZimaOS device.
