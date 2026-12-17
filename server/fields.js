// Catalogue lookups and the trimmed shapes the API sends (the raw portal objects are ~10x bigger).
const { catalogue } = require("./catalogue");

function findChannel(channelId) {
  return catalogue.channels.items.find((c) => String(c.id) === String(channelId));
}

// Logos are proxied over HTTPS (see logos.js)
function logoUrlFor(item) {
  return item?.logo ? `/api/logo/${item.id}` : "";
}

// Only what the channel grid and player show (the raw portal objects are ~10x bigger)
function channelFields(ch) {
  return {
    id: ch.id,
    number: ch.number,
    name: ch.name,
    logo: logoUrlFor(ch), // proxied over HTTPS (see serveLogo)
    hd: ch.hd,
    genreId: ch.tv_genre_id,
  };
}

// Categories that actually have items, with counts, for the app's filters (cached per list)
const appCategoryCache = new Map(); // kind -> { items, list }
function appCategories(kind, items, categories) {
  const cached = appCategoryCache.get(kind);
  if (cached && cached.items === items) return cached.list;
  const counts = new Map();
  for (const item of items) counts.set(String(item.category_id), (counts.get(String(item.category_id)) || 0) + 1);
  const list = categories
    .filter((c) => c.id !== "*" && counts.has(String(c.id)))
    .map((c) => ({ id: String(c.id), title: c.title, count: counts.get(String(c.id)) }));
  appCategoryCache.set(kind, { items, list });
  return list;
}

// Only what the movie/series grids show; full items come from /api/vod/:id and /api/series/:id
function listFields(item) {
  return {
    id: item.id,
    name: item.name,
    screenshot_uri: item.screenshot_uri,
    rating_kinopoisk: item.rating_kinopoisk,
    genres_str: item.genres_str,
    year: item.year,
    hd: item.hd,
    category_id: item.category_id,
  };
}

module.exports = { findChannel, logoUrlFor, channelFields, appCategories, listFields };
