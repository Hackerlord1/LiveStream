// GET /api/browse: everything the Movies & Shows home page shows on first load, in one
// small response (the full lists are 60k+ titles): the hero slides, a Top 10, themed rows
// built from the provider's categories, and the category tiles.

const { catalogue } = require("./catalogue");
const { withVodDetails } = require("./guide");
const { listFields } = require("./fields");

const ROW_SIZE = 24;
const HERO_SLIDES = 6;
// The hero only shows movies with a wide scene image (backdrop). Those come with a movie's
// details from the portal, so candidates are checked a few at a time until there are enough,
// within a time limit so a slow portal can't hold up the page
const HERO_CANDIDATES = 40;
const HERO_BATCH = 8;
const HERO_DETAILS_TIMEOUT_MS = 10000;
// Rebuilt this often, or as soon as a catalogue is reloaded
const BROWSE_TTL_MS = 10 * 60 * 1000;
// Only titles added recently compete for the Top 10 and the hero
const RECENT_POOL = 400;

// Never shown on the browse page, in rows or tiles
const HIDDEN_CATEGORY = /ADULT|XXX|COVID/i;

// Rows, in page order. `match` is tested against the provider's category titles
// ("EN | MOVIES LATEST"); a row whose category doesn't exist is left out.
const ROWS = [
  { key: "latest-movies", title: "Latest Movies", kind: "vod", match: /^EN \| MOVIES LATEST$/i },
  { key: "latest-shows", title: "New TV Shows", kind: "series", match: /^EN \| TV SHOWS$/i },
  { key: "christmas", title: "Christmas Movies", kind: "vod", match: /^EN \| CHRISTMAS MOVIES$/i, months: [10, 11, 0] },
  { key: "kids", title: "Kids & Family", kind: "vod", match: /^EN \| MOVIES KIDS$/i },
  { key: "anime", title: "Anime", kind: "vod", match: /^EN \| ANIME$/i },
  { key: "cartoons", title: "Cartoon Series", kind: "series", match: /^EN \| TV SHOWS KIDS CARTOON$/i },
  { key: "documentaries", title: "Documentaries", kind: "vod", match: /^EN \| DOCUMENTARY$/i },
  { key: "doc-series", title: "Documentary Series", kind: "series", match: /^EN \| TV SHOWS DOCUMENTARY$/i },
  { key: "standup", title: "Stand-up Comedy", kind: "vod", match: /STAND-UP/i },
  { key: "anime-series", title: "Anime Series", kind: "series", match: /^EN \| TV SHOWS ANIME$/i },
  { key: "bollywood", title: "Bollywood", kind: "vod", match: /^IN \| MOVIES HINDI$/i },
  { key: "classics", title: "Timeless Classics", kind: "vod", match: /^EN \| MOVIES OLD$/i },
  { key: "concerts", title: "Live Concerts", kind: "vod", match: /^EN \| LIVE CONCERTS$/i },
  { key: "fight-night", title: "Fight Night", kind: "vod", match: /BOXING|UFC/i },
];

const rating = (item) => Number(item.rating_imdb) || Number(item.rating_kinopoisk) || 0;
const added = (item) => Number(item.added) || 0;
const newestFirst = (a, b) => added(b) - added(a);

function card(item, kind) {
  return { ...listFields(item), rating_imdb: item.rating_imdb, kind };
}

/** "EN | MOVIES KIDS" -> { lang: "EN", title: "Movies Kids" } */
function categoryLabel(title) {
  const [, lang, rest] = String(title).match(/^([A-Z]{2})\s*\|\s*(.+)$/) || [null, null, String(title)];
  const words = rest.trim().toLowerCase().replace(/\b(\w)/g, (c) => c.toUpperCase()).replace(/\b(Tv|Uhd|Hevc|Ufc|4k|3d)\b/gi, (w) => w.toUpperCase());
  return { lang, title: words };
}

function categoryIds(kind, match) {
  return new Set(catalogue[kind].categories.filter((c) => match.test(c.title || "")).map((c) => String(c.id)));
}

function rowItems(kind, ids, limit = ROW_SIZE) {
  return catalogue[kind].items
    .filter((item) => ids.has(String(item.category_id)) && item.screenshot_uri)
    .sort(newestFirst)
    .slice(0, limit)
    .map((item) => card(item, kind));
}

/** Recently added, well-rated titles with a poster: the pool for the Top 10 and the hero. */
function recentHighlights(kind, match) {
  const ids = categoryIds(kind, match);
  return catalogue[kind].items
    .filter((item) => ids.has(String(item.category_id)) && item.screenshot_uri && rating(item) >= 6)
    .sort(newestFirst)
    .slice(0, RECENT_POOL)
    .sort((a, b) => rating(b) - rating(a));
}

// Each category tile shows a small stack of its own posters
const TILE_POSTERS = 3;
// Posters are picked from a category's newest titles, so the stack stays current
const TILE_POSTER_POOL = 150;

// A poster URL that names an image file. Some provider entries stop at the folder
// ("https://image.tmdb.org/t/p/w600_and_h900_bestv2"), which never loads.
const isPosterUrl = (url) => /^https?:\/\/[^/]+\/.*[^/]\.[a-z0-9]{2,5}([?#].*)?$/i.test(String(url || ""));

/** The best-rated posters among a category's newest titles, each picture once. */
function tilePosters(items) {
  const urls = items
    .filter((item) => isPosterUrl(item.screenshot_uri))
    .sort(newestFirst)
    .slice(0, TILE_POSTER_POOL)
    .sort((a, b) => rating(b) - rating(a))
    .map((item) => item.screenshot_uri);
  return [...new Set(urls)].slice(0, TILE_POSTERS);
}

function tiles() {
  const result = [];
  for (const kind of ["vod", "series"]) {
    const byCategory = new Map();
    for (const item of catalogue[kind].items) {
      const id = String(item.category_id);
      if (!byCategory.has(id)) byCategory.set(id, []);
      byCategory.get(id).push(item);
    }
    for (const c of catalogue[kind].categories) {
      const items = byCategory.get(String(c.id));
      if (c.id === "*" || HIDDEN_CATEGORY.test(c.title || "") || !items) continue;
      result.push({ kind, id: String(c.id), ...categoryLabel(c.title), count: items.length, posters: tilePosters(items) });
    }
  }
  // English first (the site's main audience), then the biggest
  return result.sort((a, b) => (b.lang === "EN") - (a.lang === "EN") || b.count - a.count);
}

const withTimeout = (promise, ms) => Promise.race([promise, new Promise((resolve) => setTimeout(resolve, ms))]);

const hasBackdrop = (item) => /^https?:\/\//.test(String(item.backdrop || ""));

function heroSlide(item, kind) {
  return {
    ...card(item, kind),
    description: item.description || "",
    genres_str: item.genres_str || "",
    year: item.year || "",
    backdrop: item.backdrop || "",
  };
}

async function heroSlides(movies, shows) {
  const deadline = Date.now() + HERO_DETAILS_TIMEOUT_MS;
  const candidates = movies.slice(0, HERO_CANDIDATES).map((p) => p.item);
  const picked = [];
  for (let i = 0; i < candidates.length && picked.length < HERO_SLIDES; i += HERO_BATCH) {
    const left = deadline - Date.now();
    if (left <= 0) break;
    const batch = candidates.slice(i, i + HERO_BATCH);
    await withTimeout(Promise.all(batch.map((item) => withVodDetails(item))), left);
    for (const item of batch) {
      if (picked.length < HERO_SLIDES && hasBackdrop(item)) picked.push(heroSlide(item, "vod"));
    }
  }
  if (picked.length > 0) return picked;

  // No wide images to be had (portal down or slow): fall back to posters, so the page still
  // opens on a hero; it's rebuilt with backdrops on the next refresh
  const fallback = [...movies.slice(0, HERO_SLIDES - 2), ...shows.slice(0, 2)];
  return fallback.map(({ item, kind }) => heroSlide(item, kind));
}

let cache = { data: null, builtAt: 0, vodItems: null, seriesItems: null };
let building = null;

async function build() {
  const movies = recentHighlights("vod", /^EN \| MOVIES( LATEST)?$/i).map((item) => ({ item, kind: "vod" }));
  const shows = recentHighlights("series", /^EN \| TV SHOWS$/i).map((item) => ({ item, kind: "series" }));

  // Top 10: the best-rated recent titles, movies and shows together
  const top10 = [...movies.slice(0, 10), ...shows.slice(0, 10)]
    .sort((a, b) => rating(b.item) - rating(a.item))
    .slice(0, 10)
    .map(({ item, kind }) => card(item, kind));

  const month = new Date().getMonth();
  const rows = ROWS
    .filter((row) => !row.months || row.months.includes(month))
    .map((row) => {
      const ids = categoryIds(row.kind, row.match);
      return { key: row.key, title: row.title, kind: row.kind, categoryId: [...ids][0] || null, items: rowItems(row.kind, ids) };
    })
    .filter((row) => row.items.length > 0);

  // The hero uses titles from after the Top 10, so the two don't repeat each other
  const topIds = new Set(top10.map((t) => `${t.kind}:${t.id}`));
  const notTop = (p) => !topIds.has(`${p.kind}:${p.item.id}`);
  const hero = await heroSlides(movies.filter(notTop), shows.filter(notTop));

  return { hero, top10, rows, tiles: tiles() };
}

/** The browse data, rebuilt when stale or when a catalogue was reloaded. */
async function getBrowse() {
  const fresh =
    cache.data &&
    Date.now() - cache.builtAt < BROWSE_TTL_MS &&
    cache.vodItems === catalogue.vod.items &&
    cache.seriesItems === catalogue.series.items;
  if (fresh) return cache.data;
  if (!building) {
    const vodItems = catalogue.vod.items;
    const seriesItems = catalogue.series.items;
    building = build()
      .then((data) => {
        cache = { data, builtAt: Date.now(), vodItems, seriesItems };
        return data;
      })
      .finally(() => {
        building = null;
      });
  }
  return building;
}

/** Ids of a catalogue's categories the movies page never shows (see HIDDEN_CATEGORY). */
function hiddenCategoryIds(kind) {
  return categoryIds(kind, HIDDEN_CATEGORY);
}

module.exports = { getBrowse, hiddenCategoryIds };
