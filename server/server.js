// Always load server/.env, whichever folder the server is started from
require("dotenv").config({ path: require("path").join(__dirname, ".env") });

const http = require("http");
const { spawn } = require("child_process");
const fs = require("fs");
const path = require("path");
const portal = require("./portal");
const portalDiag = require("./portal-diagnostics");
const proxyChecker = require("./proxy-checker");
const { catalogue, start: startCatalogue, status: catalogueStatus } = require("./catalogue");
const vod = require("./vod");
// Raw live relay for the Android app (the website uses the HLS streams in streams.js)
const appRelay = require("./relay");
const { buildGames } = require("./games");
const { relatedChannels } = require("./related");
const tools = require("./tools");
const live = require("./streams");
const { serveLogo } = require("./logos");
const { serveImage } = require("./images");
const { buildLeagues } = require("./leagues");
const { fetchEpgData, getChannelEpg, withVodDetails, getSeasons } = require("./guide");
const { APP_APK, readAppRelease } = require("./app-release");
const { findChannel, channelFields, appCategories, listFields } = require("./fields");
const { sendJson, readJsonBody, notFound } = require("./http-utils");
const { getBrowse, hiddenCategoryIds } = require("./browse");

const PORT = Number(process.env.PORT) || 3477;
// Debug endpoints are disabled unless a token is configured and supplied
const DEBUG_TOKEN = process.env.DEBUG_TOKEN || "";
// Radio is transcoded per listener, so cap concurrent listeners too
const MAX_RADIO_PROXIES = Number(process.env.MAX_RADIO_PROXIES) || 50;
let activeRadioProxies = 0;

// Fixtures are derived from channel names; statuses (live/upcoming) depend on the clock
let gamesCache = { data: null, builtAt: 0 };
const GAMES_TTL_MS = 60 * 1000;

startCatalogue();

// =============================
// DEBUG / ADMIN (behind DEBUG_TOKEN, see the check in the request handler)
// =============================

// Token check for the admin page; returns nothing sensitive (no portal/MACs)
function debugConfig({ req, res }) {
  return sendJson(req, res, 200, { ok: true }, { "Cache-Control": "no-store" });
}

// IPTV portal/MAC tester: POST {portalUrl, macs[]} tests each MAC (login, stream link,
// account, catalogue counts)
async function debugIptvTest({ req, res }) {
  let body;
  try {
    body = await readJsonBody(req);
  } catch (err) {
    return sendJson(req, res, 400, { error: err.message });
  }
  if (!body.portalUrl || !String(body.portalUrl).trim()) return sendJson(req, res, 400, { error: "enter a portal URL to test" });
  const macList = Array.isArray(body.macs) ? body.macs.filter((m) => String(m).trim()) : [];
  if (macList.length === 0) return sendJson(req, res, 400, { error: "no MACs to test" });

  // Stream one NDJSON line per MAC as it finishes, so the admin page fills in live
  res.writeHead(200, { "Content-Type": "application/x-ndjson", "Cache-Control": "no-store", "X-Accel-Buffering": "no" });
  const write = (obj) => {
    try {
      res.write(JSON.stringify(obj) + "\n");
    } catch {}
  };
  try {
    await portalDiag.testPortal({
      portalUrl: body.portalUrl,
      // API path is fixed to portal.php; not caller-configurable
      macs: body.macs,
      onMeta: (meta) => write({ type: "meta", ...meta }),
      onResult: (r) => write({ type: "result", ...r }),
    });
    write({ type: "done" });
  } catch (err) {
    write({ type: "error", error: err.message });
  }
  return res.end();
}

// Bulk proxy checker: POST {proxies[], protocol, timeoutMs, concurrency, geo} streams one
// NDJSON line per proxy, plus "geo" lines as exit IPs are geolocated
async function debugProxyTest({ req, res }) {
  let body;
  try {
    body = await readJsonBody(req, 4 * 1024 * 1024); // ~20k proxy lines
  } catch (err) {
    return sendJson(req, res, 400, { error: err.message });
  }
  const list = Array.isArray(body.proxies) ? body.proxies : [];
  if (list.length === 0) return sendJson(req, res, 400, { error: "no proxies to test" });

  // Stop checking as soon as the admin page goes away (Stop button, tab closed)
  let cancelled = false;
  res.on("close", () => {
    cancelled = true;
  });
  res.writeHead(200, { "Content-Type": "application/x-ndjson", "Cache-Control": "no-store", "X-Accel-Buffering": "no" });
  const write = (obj) => {
    if (cancelled) return;
    try {
      res.write(JSON.stringify(obj) + "\n");
    } catch {}
  };
  // Keeps proxies/tunnels from closing the stream during quiet stretches
  const heartbeat = setInterval(() => write({ type: "ping" }), 15000);
  try {
    await proxyChecker.checkProxies({
      proxies: list,
      protocol: body.protocol,
      timeoutMs: body.timeoutMs,
      concurrency: body.concurrency,
      geo: body.geo !== false,
      isCancelled: () => cancelled,
      onMeta: (meta) => write({ type: "meta", ...meta }),
      onResult: (r) => write({ type: "result", ...r }),
      onGeo: (map) => write({ type: "geo", ips: map }),
    });
    write({ type: "done" });
  } catch (err) {
    write({ type: "error", error: err.message });
  } finally {
    clearInterval(heartbeat);
  }
  return res.end();
}

function debugRestartStream({ req, res, params }) {
  const id = live.parseChannelId(params[1]);
  if (!id) return sendJson(req, res, 400, { error: "Channel ID required" });
  const viewers = live.restartStream(id);
  return sendJson(req, res, 200, { ok: true, message: `Stream ${id} restarted with re-encode mode`, viewers });
}

function debugStreams({ req, res }) {
  return sendJson(req, res, 200, live.allStreamStatus());
}

// =============================
// STATUS AND CHANNELS
// =============================

function health({ req, res }) {
  return sendJson(req, res, 200, {
    status: "ok",
    catalogue: catalogueStatus(),
    ...live.summary(),
    appRelays: appRelay.status(),
    uptime: process.uptime(),
  });
}

// Small, cheap to poll: counts and load progress for every catalogue
function apiStatus({ req, res }) {
  return sendJson(req, res, 200, catalogueStatus());
}

function channelsAll({ req, res }) {
  const { items, categories, ready } = catalogue.channels;
  return sendJson(req, res, 200, {
    channels: items.map(channelFields),
    genres: categories.map((g) => ({ id: g.id, title: g.title })),
    total: items.length,
    ready,
  });
}

function games({ req, res }) {
  if (!gamesCache.data || Date.now() - gamesCache.builtAt > GAMES_TTL_MS) {
    gamesCache = {
      data: buildGames(catalogue.channels.items, catalogue.channels.categories),
      builtAt: Date.now(),
    };
  }
  return sendJson(req, res, 200, { games: gamesCache.data, ready: catalogue.channels.ready });
}

function channelRelated({ req, res, params }) {
  const channel = findChannel(params[1]);
  if (!channel) return sendJson(req, res, 404, { error: "Channel not found" });
  const related = relatedChannels(channel, catalogue.channels.items, 16).map(channelFields);
  return sendJson(req, res, 200, { related });
}

// Channels of the big football competitions, by language
function leagues({ req, res }) {
  return sendJson(req, res, 200, { leagues: buildLeagues(), ready: catalogue.channels.ready });
}

// What's on now and next (empty list when the channel has no guide)
async function channelEpg({ req, res, params }) {
  const channel = findChannel(params[1]);
  if (!channel) return sendJson(req, res, 404, { error: "Channel not found" });
  try {
    const now = Date.now();
    const programmes = (await getChannelEpg(String(channel.id))).filter((p) => p.stop > now).slice(0, 6);
    return sendJson(req, res, 200, { programmes });
  } catch (err) {
    console.error(`❌ EPG for ${channel.id} failed: ${err.message}`);
    return sendJson(req, res, 502, { error: "Programme guide unavailable" });
  }
}

function channel({ req, res, params }) {
  const ch = findChannel(params[1]);
  return ch
    ? sendJson(req, res, 200, { channel: channelFields(ch) })
    : sendJson(req, res, 404, { error: "Channel not found", ready: catalogue.channels.ready });
}

async function epg({ req, res }) {
  const epgData = await fetchEpgData();
  return epgData
    ? sendJson(req, res, 200, epgData)
    : sendJson(req, res, 502, { error: "Failed to fetch EPG" });
}

// =============================
// RADIO
// =============================

function radio({ req, res }) {
  const { items, ready } = catalogue.radio;
  return sendJson(req, res, 200, { stations: items.map(channelFields), ready });
}

// Radio arrives as MPEG-TS, which browsers can't play in <audio>, so ffmpeg converts it
// to MP3. Serving it from here also keeps plain-HTTP URLs off the HTTPS site.
async function radioListen({ req, res, params }) {
  const station = catalogue.radio.items.find((s) => String(s.id) === params[1]);
  if (!station) return sendJson(req, res, 404, { error: "Station not found" });
  if (!tools.ffmpegOk) return sendJson(req, res, 503, { error: tools.MISSING_MESSAGE });
  if (activeRadioProxies >= MAX_RADIO_PROXIES) return sendJson(req, res, 503, { error: "Server busy, try again shortly" });
  try {
    const upstreamUrl = await portal.createLiveLink(station.id, station.cmd);
    const ffmpeg = spawn(tools.FFMPEG, [
      "-loglevel", "error",
      "-user_agent", portal.USER_AGENT,
      "-reconnect", "1", "-reconnect_streamed", "1", "-reconnect_delay_max", "2",
      "-i", upstreamUrl,
      "-vn", "-c:a", "libmp3lame", "-b:a", "128k", "-f", "mp3", "pipe:1",
    ], { stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
    activeRadioProxies++;
    res.writeHead(200, { "Content-Type": "audio/mpeg", "Cache-Control": "no-cache" });
    ffmpeg.stdout.pipe(res);
    ffmpeg.stderr.on("data", (d) => console.error(`[radio ${station.id}] ${d.toString().trim()}`));
    ffmpeg.on("error", (err) => { console.error(`❌ Radio ffmpeg: ${err.message}`); res.end(); });
    ffmpeg.on("close", () => res.end());
    res.on("close", () => { activeRadioProxies--; ffmpeg.kill("SIGTERM"); });
  } catch (err) {
    console.error(`❌ Radio ${params[1]} failed: ${err.message}`);
    return sendJson(req, res, 502, { error: "Station unavailable" });
  }
}

// =============================
// ANDROID APP
// =============================

// The latest release (server/app-release/), read on every request so a new APK goes live
// by copying the files there, without a restart
function appVersion({ req, res }) {
  const release = readAppRelease();
  if (!release) return sendJson(req, res, 404, { error: "No app release published" });
  return sendJson(req, res, 200, release, { "Cache-Control": "no-cache" });
}

function appDownload({ req, res }) {
  const release = readAppRelease();
  if (!release) return sendJson(req, res, 404, { error: "No app release published" });
  res.writeHead(200, {
    "Content-Type": "application/vnd.android.package-archive",
    "Content-Length": release.size,
    "Content-Disposition": `attachment; filename="BraveStream-${release.versionName}.apk"`,
    "Cache-Control": "no-cache",
  });
  if (req.method === "HEAD") return res.end();
  return fs.createReadStream(APP_APK).pipe(res);
}

// The channel's original stream, relayed (see relay.js)
function appLive({ req, res, params }) {
  const ch = findChannel(params[1]);
  if (!ch) return sendJson(req, res, 404, { error: "Channel not found" });
  return appRelay.serve(req, res, ch);
}

// Movies and series a page at a time (the full lists are too big for a phone)
function appCatalog({ req, res, url, params }) {
  const kind = params[1];
  const { items, categories } = catalogue[kind];
  if (params[2]) {
    return sendJson(req, res, 200, { categories: appCategories(kind, items, categories) });
  }
  const page = Math.max(0, Number(url.searchParams.get("page")) || 0);
  const size = Math.min(100, Math.max(1, Number(url.searchParams.get("size")) || 60));
  const category = url.searchParams.get("category") || "";
  const words = (url.searchParams.get("q") || "").toLowerCase().split(/\s+/).filter(Boolean);
  // ?safe=1 (the website's movies page) leaves out the adult categories
  const hidden = url.searchParams.get("safe") === "1" ? hiddenCategoryIds(kind) : null;
  const matches = items.filter((item) =>
    (!hidden || !hidden.has(String(item.category_id))) &&
    (!category || String(item.category_id) === category) &&
    (words.length === 0 || words.every((w) => String(item.name || "").toLowerCase().includes(w))));
  const slice = matches.slice(page * size, (page + 1) * size).map(listFields);
  return sendJson(req, res, 200, { items: slice, total: matches.length, page, hasMore: (page + 1) * size < matches.length });
}

// The original movie / episode file (seekable, no conversion)
async function appVodFile({ req, res, params }) {
  const movie = catalogue.vod.items.find((m) => String(m.id) === params[1]);
  if (!movie?.cmd) return sendJson(req, res, 404, { error: "Movie not found" });
  try {
    return await vod.streamFile(req, res, `vod:${movie.id}`, () => portal.createVodLink(movie.cmd));
  } catch (err) {
    console.error(`❌ App movie ${movie.id} failed: ${err.message}`);
    if (!res.headersSent) return sendJson(req, res, 502, { error: "This movie can't be played right now" });
    return res.end();
  }
}

async function appEpisodeFile({ req, res, url, params }) {
  const id = params[1];
  const seasonId = url.searchParams.get("season") || "";
  const episode = url.searchParams.get("episode") || "";
  if (!/^[\w:-]{1,40}$/.test(seasonId) || !/^\d{1,4}$/.test(episode)) return sendJson(req, res, 400, { error: "Invalid episode" });
  try {
    const season = (await getSeasons(id)).find((s) => String(s.id) === seasonId);
    if (!season?.cmd) return sendJson(req, res, 404, { error: "Episode not found" });
    return await vod.streamFile(req, res, `ep:${seasonId}:${episode}`, () => portal.createVodLink(season.cmd, episode));
  } catch (err) {
    console.error(`❌ App episode ${id} ${seasonId}/${episode} failed: ${err.message}`);
    if (!res.headersSent) return sendJson(req, res, 502, { error: "This episode can't be played right now" });
    return res.end();
  }
}

// =============================
// MOVIES AND SERIES
// =============================

// The Movies & Shows home page: hero, Top 10, rows and category tiles in one response
async function browse({ req, res }) {
  const ready = catalogue.vod.ready && catalogue.series.ready;
  return sendJson(req, res, 200, { ...(await getBrowse()), ready }, { "Cache-Control": "public, max-age=60" });
}

function vodAll({ req, res }) {
  const { items, categories, ready } = catalogue.vod;
  return sendJson(req, res, 200, { movies: items.map(listFields), categories, total: items.length, ready });
}

function seriesAll({ req, res }) {
  const { items, categories, ready } = catalogue.series;
  return sendJson(req, res, 200, { series: items.map(listFields), categories, total: items.length, ready });
}

// /api/vod/:id/source (how to play + duration) and /stream
async function vodPlay({ req, res, url, params }) {
  const [, id, action] = params;
  const movie = catalogue.vod.items.find((m) => String(m.id) === id);
  if (!movie?.cmd) return sendJson(req, res, 404, { error: "Movie not found" });
  const key = `vod:${id}`;
  const createLink = () => portal.createVodLink(movie.cmd);
  try {
    if (action === "source") {
      const info = await vod.describe(key, createLink);
      return sendJson(req, res, 200, { mode: info.mode, duration: info.duration, height: info.height, stream: `/api/vod/${id}/stream` });
    }
    return await vod.stream(req, res, key, createLink, url.searchParams.get("start"));
  } catch (err) {
    if (err.unavailable) return sendJson(req, res, 503, { error: err.message });
    console.error(`❌ Movie ${id} playback failed: ${err.message}`);
    if (!res.headersSent) return sendJson(req, res, 502, { error: "This movie can't be played right now" });
    return res.end();
  }
}

/** Series ids look like "47441:47441" and arrive URL-encoded ("47441%3A47441"). */
function decodeSeriesId(raw) {
  let id;
  try { id = decodeURIComponent(raw); } catch { id = ""; }
  return /^[\w:-]{1,40}$/.test(id) ? id : null;
}

// /api/series/:id/(source|stream)?season=<seasonId>&episode=<n>
async function episodePlay({ req, res, url, params }) {
  const id = decodeSeriesId(params[1]);
  const seasonId = url.searchParams.get("season") || "";
  const episode = url.searchParams.get("episode") || "";
  if (!id || !/^[\w:-]{1,40}$/.test(seasonId) || !/^\d{1,4}$/.test(episode)) {
    return sendJson(req, res, 400, { error: "Invalid episode" });
  }
  try {
    const season = (await getSeasons(id)).find((s) => String(s.id) === seasonId);
    if (!season?.cmd) return sendJson(req, res, 404, { error: "Episode not found" });
    const key = `ep:${seasonId}:${episode}`;
    const createLink = () => portal.createVodLink(season.cmd, episode);
    if (params[2] === "source") {
      const info = await vod.describe(key, createLink);
      const qs = new URLSearchParams({ season: seasonId, episode });
      return sendJson(req, res, 200, {
        mode: info.mode,
        height: info.height,
        duration: info.duration,
        stream: `/api/series/${encodeURIComponent(id)}/stream?${qs}`,
      });
    }
    return await vod.stream(req, res, key, createLink, url.searchParams.get("start"));
  } catch (err) {
    if (err.unavailable) return sendJson(req, res, 503, { error: err.message });
    console.error(`❌ Episode ${id} ${seasonId}/${episode} playback failed: ${err.message}`);
    if (!res.headersSent) return sendJson(req, res, 502, { error: "This episode can't be played right now" });
    return res.end();
  }
}

async function movie({ req, res, params }) {
  const item = catalogue.vod.items.find((m) => String(m.id) === params[1]);
  return item
    ? sendJson(req, res, 200, { movie: await withVodDetails(item) })
    : sendJson(req, res, 404, { error: "Movie not found", ready: catalogue.vod.ready });
}

async function series({ req, res, params }) {
  const id = decodeSeriesId(params[1]);
  if (!id) return sendJson(req, res, 400, { error: "Invalid series ID" });
  if (!params[2]) {
    const item = catalogue.series.items.find((s) => String(s.id) === id);
    return item
      ? sendJson(req, res, 200, { series: item })
      : sendJson(req, res, 404, { error: "Series not found", ready: catalogue.series.ready });
  }
  try {
    const seasons = await getSeasons(id);
    // Season cmds are only needed server-side for playback
    return sendJson(req, res, 200, { episodes: seasons.map(({ cmd: _cmd, ...season }) => season) });
  } catch (err) {
    console.error(`❌ Episodes for ${id} failed: ${err.message}`);
    return sendJson(req, res, 502, { error: "Failed to load episodes" });
  }
}

// =============================
// LIVE TV (HLS, see streams.js)
// =============================

function streamStatus({ req, res, params }) {
  const id = live.parseChannelId(params[1]);
  if (!id) return sendJson(req, res, 400, { error: "Invalid channel ID" });
  return sendJson(req, res, 200, live.streamStatus(id));
}

function watch({ req, res, url, params }) {
  const id = live.parseChannelId(params[1]);
  if (!id) return sendJson(req, res, 400, { error: "Invalid channel ID" });
  if (!tools.ffmpegOk) return sendJson(req, res, 503, { error: tools.MISSING_MESSAGE });
  const result = live.watch(id, live.viewerKey(req, url), { forceTranscode: url.searchParams.get("forceTranscode") === "1" });
  if (!result) return sendJson(req, res, 503, { error: "Server busy, try again shortly" });
  return sendJson(req, res, 200, result);
}

function leave({ req, res, url, params }) {
  const id = live.parseChannelId(params[1]);
  if (!id) return sendJson(req, res, 400, { error: "Invalid channel ID" });
  const viewers = live.leave(id, live.viewerKey(req, url));
  return sendJson(req, res, 200, { ok: true, viewers });
}

function hlsFile({ req, res, url, params }) {
  const file = params[1];
  const playlistOf = file.match(/^(\d{1,10})\.m3u8$/)?.[1];
  if (playlistOf) live.touchPlaylist(playlistOf, live.viewerKey(req, url));
  // Only serve playlists and segments this server writes (see HLS_FILE_RE)
  if (!live.HLS_FILE_RE.test(file)) return notFound(res);
  const filePath = path.join(live.HLS_DIR, file);
  if (!fs.existsSync(filePath)) return notFound(res);

  res.writeHead(200, {
    "Content-Type": path.extname(file) === ".m3u8" ? "application/vnd.apple.mpegurl" : "video/mp2t",
    "Cache-Control": "no-cache, no-store, must-revalidate",
  });
  return fs.createReadStream(filePath).pipe(res);
}

// =============================
// ROUTES
// =============================
// [method, path, handler]: the first match wins. A string path matches exactly; a regex's
// capture groups reach the handler as `params`. A null method accepts any method.
const routes = [
  // Debug / admin (token checked in the request handler)
  [null, "/debug/iptv/config", debugConfig],
  ["POST", "/debug/iptv/test", debugIptvTest],
  ["POST", "/debug/proxy/test", debugProxyTest],
  [null, /^\/debug\/restart-stream\/([^/]*)/, debugRestartStream],
  [null, "/debug/streams", debugStreams],

  [null, "/health", health],
  [null, "/api/status", apiStatus],
  [null, "/api/channels-all", channelsAll],
  [null, "/api/games", games],
  [null, /^\/api\/channel\/(\d{1,10})\/related$/, channelRelated],
  [null, "/api/leagues", leagues],
  [null, /^\/api\/channel\/(\d{1,10})\/epg$/, channelEpg],
  [null, /^\/api\/logo\/(\d{1,10})$/, ({ req, res, params }) => serveLogo(req, res, params[1])],
  [null, "/api/img", ({ req, res, url }) => serveImage(req, res, url)],
  [null, /^\/api\/channel\/(\d{1,10})$/, channel],
  [null, "/api/epg", epg],

  [null, "/api/radio", radio],
  [null, /^\/api\/radio\/(\d{1,10})\/listen$/, radioListen],

  [null, "/api/app/version", appVersion],
  [null, "/download/bravestream.apk", appDownload],
  [null, /^\/api\/app\/live\/(\d{1,10})\.ts$/, appLive],
  [null, /^\/api\/app\/(vod|series)(\/categories)?$/, appCatalog],
  [null, /^\/api\/app\/vod\/(\d{1,12})\/file$/, appVodFile],
  [null, /^\/api\/app\/series\/([\w:-]{1,40})\/file$/, appEpisodeFile],

  [null, "/api/browse", browse],
  [null, "/api/vod/all", vodAll],
  [null, "/api/series/all", seriesAll],
  [null, /^\/api\/vod\/(\d{1,12})\/(source|stream)$/, vodPlay],
  [null, /^\/api\/series\/([^/]{1,80})\/(source|stream)$/, episodePlay],
  [null, /^\/api\/vod\/(\d{1,12})$/, movie],
  [null, /^\/api\/series\/([^/]{1,80})(\/episodes)?$/, series],

  [null, /^\/api\/stream-status\/([^/]*)/, streamStatus],
  [null, /^\/watch\/([^/]*)/, watch],
  [null, /^\/leave\/([^/]*)/, leave],
  [null, /^\/hls\/(.*)$/, hlsFile],
];

function findRoute(method, pathname) {
  for (const [routeMethod, pattern, handler] of routes) {
    if (routeMethod && routeMethod !== method) continue;
    if (typeof pattern === "string") {
      if (pattern === pathname) return { handler, params: [pathname] };
    } else {
      const params = pattern.exec(pathname);
      if (params) return { handler, params };
    }
  }
  return null;
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);

  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, X-Debug-Token");

  if (req.method === "OPTIONS") {
    res.writeHead(204);
    return res.end();
  }

  if (url.pathname.startsWith("/debug/")) {
    // Token may come in the query (easy with curl) or an X-Debug-Token header (keeps it
    // out of URLs and access logs, used by the admin page)
    const provided = url.searchParams.get("token") || req.headers["x-debug-token"];
    if (!DEBUG_TOKEN || provided !== DEBUG_TOKEN) return notFound(res);
  }

  const route = findRoute(req.method, url.pathname);
  if (!route) return notFound(res);
  try {
    await route.handler({ req, res, url, params: route.params });
  } catch (err) {
    // A bug in one route answers that request with a 500 instead of taking the server down
    console.error(`❌ ${req.method} ${url.pathname} failed:`, err);
    if (!res.headersSent) return sendJson(req, res, 500, { error: "Server error" });
    res.end();
  }
});

server.listen(PORT, () => {
  console.log(`🚀 Server running: http://localhost:${PORT}`);
});

// ✅ Cleanup on server shutdown
function gracefulShutdown(signal) {
  console.log(`\n🛑 ${signal}: shutting down gracefully...`);
  live.stopAll();
  appRelay.closeAll();

  server.close(() => {
    console.log("👋 Server closed");
    process.exit(0);
  });

  setTimeout(() => {
    console.error("⚠️ Forced shutdown after timeout");
    process.exit(1);
  }, 5000);
}

// =============================
// SCHEDULED RESTART
// =============================
// After RESTART_AFTER_HOURS of uptime the process exits and pm2 starts it again, which
// reloads the catalogues and frees memory. It waits for a quiet moment (nobody watching
// or listening, no catalogue loading), but restarts anyway once RESTART_MAX_WAIT_HOURS
// more have passed. 0 turns it off, e.g. in development where nothing restarts the server.
const RESTART_AFTER_HOURS = Number(process.env.RESTART_AFTER_HOURS ?? 6);
const RESTART_MAX_WAIT_HOURS = 6;

if (RESTART_AFTER_HOURS > 0) {
  console.log(`🔁 Restarting after ${RESTART_AFTER_HOURS} h of uptime (at a quiet moment)`);
  setInterval(() => {
    const uptimeHours = process.uptime() / 3600;
    if (uptimeHours < RESTART_AFTER_HOURS) return;
    const busy = live.hasViewers() || activeRadioProxies > 0 || vod.sessionCount() > 0
      || appRelay.status().viewers > 0
      || Object.values(catalogueStatus()).some((c) => c.loading);
    if (busy && uptimeHours < RESTART_AFTER_HOURS + RESTART_MAX_WAIT_HOURS) return;
    gracefulShutdown(`scheduled restart after ${Math.round(uptimeHours)} h uptime${busy ? " (still busy, restarting anyway)" : ""}`);
  }, 5 * 60 * 1000).unref();
}

process.on("SIGTERM", () => gracefulShutdown("SIGTERM"));
process.on("SIGINT", () => gracefulShutdown("SIGINT"));
process.on("uncaughtException", (err) => {
  console.error("❌ Uncaught exception:", err);
  gracefulShutdown("uncaughtException");
});
