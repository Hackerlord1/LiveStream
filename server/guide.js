// Portal data fetched on demand and cached briefly: programme guides, movie details, series seasons.
const portal = require("./portal");
const { allowImageHost } = require("./images");

// EPG changes often but is expensive, so cache it briefly
let epgCache = { data: null, fetchedAt: 0 };
const EPG_TTL_MS = 10 * 60 * 1000;

async function fetchEpgData() {
  if (epgCache.data && Date.now() - epgCache.fetchedAt < EPG_TTL_MS) return epgCache.data;
  try {
    console.log("📡 Fetching EPG");
    const parsed = await portal.portalGet({ type: "itv", action: "get_epg_info", period: "5" });
    const channels = parsed?.js?.data || {};
    console.log(`📡 EPG contains data for ${Object.keys(channels).length} channels`);
    epgCache = { data: parsed, fetchedAt: Date.now() };
    return parsed;
  } catch (err) {
    console.error(`❌ EPG fetch failed: ${err.message}`);
    return epgCache.data;
  }
}

// Per-channel programme guide. This portal answers get_epg_info (the all-channels EPG)
// with an empty list, but get_short_epg works for most regular channels. It starts
// hours in the past, so only programmes that haven't ended yet are kept.
const channelEpgCache = new Map(); // channel id -> { programmes, expiresAt }
const CHANNEL_EPG_TTL_MS = 5 * 60 * 1000;

async function getChannelEpg(channelId) {
  const cached = channelEpgCache.get(channelId);
  if (cached && cached.expiresAt > Date.now()) return cached.programmes;
  const data = await portal.portalGet({ type: "itv", action: "get_short_epg", ch_id: channelId, size: "10" });
  const programmes = (Array.isArray(data?.js) ? data.js : [])
    .map((p) => ({
      title: String(p.name || "").trim(),
      description: String(p.descr || "").trim(),
      start: Number(p.start_timestamp) * 1000,
      stop: Number(p.stop_timestamp) * 1000,
    }))
    .filter((p) => p.title && p.stop > p.start)
    .sort((a, b) => a.start - b.start);
  if (channelEpgCache.size > 2000) channelEpgCache.clear();
  channelEpgCache.set(channelId, { programmes, expiresAt: Date.now() + CHANNEL_EPG_TTL_MS });
  return programmes;
}

// Movies from the Xtream list come without description, cast etc.: fetched once, when a
// movie's page is opened, and kept on the item (a failed fetch is tried again next time)
async function withVodDetails(movie) {
  if (movie.description !== undefined) return movie;
  try {
    const info = (await portal.xtreamGet("get_vod_info", { vod_id: movie.id }))?.info || {};
    Object.assign(movie, {
      description: info.plot || info.description || "",
      director: info.director || "",
      actors: info.cast || info.actors || "",
      genres_str: info.genre || "",
      age: info.age || info.mpaa_rating || "",
      country: info.country || "",
      year: info.releasedate || movie.year,
      rating_imdb: info.rating || movie.rating_imdb,
      screenshot_uri: info.cover_big || info.movie_image || movie.screenshot_uri,
      // A wide scene image, when the provider has one (the movies page's hero uses it)
      backdrop: (Array.isArray(info.backdrop_path) ? info.backdrop_path[0] : info.backdrop_path) || "",
    });
    allowImageHost(movie.screenshot_uri);
    allowImageHost(movie.backdrop);
  } catch (err) {
    console.warn(`⚠️ Details for movie ${movie.id} failed: ${err.message}`);
  }
  return movie;
}

// A series' seasons (each with its episode numbers and the cmd used to play them).
// Cached briefly: the detail page and every episode play need them.
const seasonsCache = new Map();
const SEASONS_TTL_MS = 10 * 60 * 1000;

async function getSeasons(seriesId) {
  const cached = seasonsCache.get(seriesId);
  if (cached && cached.expiresAt > Date.now()) return cached.seasons;
  const data = await portal.portalGet({
    type: "series", action: "get_ordered_list", movie_id: seriesId,
    season_id: "0", episode_id: "0", category: "*", sortby: "added", p: "1",
  });
  const seasons = (data?.js?.data || []).map((s) => ({ id: s.id, name: s.name, series: s.series, cmd: s.cmd }));
  if (seasonsCache.size > 500) seasonsCache.clear();
  seasonsCache.set(seriesId, { seasons, expiresAt: Date.now() + SEASONS_TTL_MS });
  return seasons;
}

module.exports = { fetchEpgData, getChannelEpg, withVodDetails, getSeasons };
