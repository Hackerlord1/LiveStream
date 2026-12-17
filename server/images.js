const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const portal = require("./portal");
const { catalogue } = require("./catalogue");
const { imageType } = require("./logos");

// =============================
// POSTERS OVER HTTPS
// =============================
// Most of the provider's newer posters are plain-HTTP links, which browsers block on the HTTPS
// site. /api/img?u=<poster url> fetches a poster once, keeps it in server/cache/images/, and
// serves it over HTTPS. Only images on hosts the catalogue itself uses are fetched, so this
// can't be used as an open proxy.
const IMAGE_DIR = path.join(__dirname, "cache", "images");
const IMAGE_MAX_BYTES = 3 * 1024 * 1024;
const FETCH_TIMEOUT_MS = 10000;
const FAILURE_TTL_MS = 60 * 60 * 1000;
// A host that doesn't answer is skipped for a while, so its other posters fail fast
const HOST_DOWN_MS = 10 * 60 * 1000;
// The disk cache is trimmed to this size (oldest first) when it grows past it
const CACHE_MAX_BYTES = 2 * 1024 * 1024 * 1024;
const PRUNE_EVERY_MS = 6 * 60 * 60 * 1000;

const failures = new Map(); // url -> time it failed
const hostsDown = new Map(); // host -> time it timed out
const inFlight = new Map(); // url -> fetch shared by concurrent requests

// Hosts the catalogue's posters live on; rebuilt when a catalogue is reloaded
let knownHosts = { vodItems: null, seriesItems: null, hosts: new Set() };
// Hosts seen in movie details (cover/backdrop), which aren't in the list catalogue
const detailHosts = new Set();

function hostOf(url) {
  try {
    const u = new URL(url);
    return u.protocol === "http:" || u.protocol === "https:" ? u.host.toLowerCase() : null;
  } catch {
    return null;
  }
}

function catalogueHosts() {
  if (knownHosts.vodItems !== catalogue.vod.items || knownHosts.seriesItems !== catalogue.series.items) {
    const hosts = new Set();
    for (const kind of ["vod", "series"]) {
      for (const item of catalogue[kind].items) {
        const host = item.screenshot_uri && hostOf(item.screenshot_uri);
        if (host) hosts.add(host);
      }
    }
    knownHosts = { vodItems: catalogue.vod.items, seriesItems: catalogue.series.items, hosts };
  }
  return knownHosts.hosts;
}

/** Lets /api/img fetch images from this URL's host (for images found in movie details). */
function allowImageHost(url) {
  const host = url && hostOf(url);
  if (host && detailHosts.size < 500) detailHosts.add(host);
}

async function fetchImage(url) {
  const res = await fetch(url, { headers: { "User-Agent": portal.USER_AGENT }, signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
  if (!res.ok) throw new Error(`image host returned ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  const type = buf.length > 0 && buf.length <= IMAGE_MAX_BYTES ? imageType(buf) : null;
  // Posters only: no SVG (it can carry scripts)
  if (!type || type === "image/svg+xml") throw new Error("not an image");
  return buf;
}

function notFound(res) {
  res.writeHead(404, { "Cache-Control": "public, max-age=600" });
  res.end();
}

async function serveImage(req, res, url) {
  const src = String(url.searchParams.get("u") || "").trim();
  const host = hostOf(src);
  if (!host || src.length > 1000 || !(catalogueHosts().has(host) || detailHosts.has(host))) return notFound(res);

  const file = path.join(IMAGE_DIR, crypto.createHash("sha1").update(src).digest("hex"));
  let buf = await fs.promises.readFile(file).catch(() => null);

  if (buf) {
    // Mark it as recently used, so pruning removes the posters nobody looks at first
    const now = new Date();
    fs.promises.utimes(file, now, now).catch(() => {});
  } else {
    const failedAt = failures.get(src);
    const downAt = hostsDown.get(host);
    if ((failedAt && Date.now() - failedAt < FAILURE_TTL_MS) || (downAt && Date.now() - downAt < HOST_DOWN_MS)) return notFound(res);
    if (!inFlight.has(src)) inFlight.set(src, fetchImage(src).finally(() => inFlight.delete(src)));
    try {
      buf = await inFlight.get(src);
      await fs.promises.mkdir(IMAGE_DIR, { recursive: true });
      await fs.promises.writeFile(file, buf).catch(() => {});
    } catch (err) {
      if (failures.size > 20000) failures.clear();
      failures.set(src, Date.now());
      if (err.name === "TimeoutError" || err instanceof TypeError) hostsDown.set(host, Date.now());
      return notFound(res);
    }
  }

  res.writeHead(200, {
    "Content-Type": imageType(buf),
    "Content-Length": buf.length,
    // A poster URL always shows the same picture: browsers can keep it for a month
    "Cache-Control": "public, max-age=2592000, immutable",
  });
  res.end(buf);
}

/** Deletes the least recently used posters while the cache is over CACHE_MAX_BYTES. */
async function pruneImageCache() {
  const names = await fs.promises.readdir(IMAGE_DIR).catch(() => []);
  const files = [];
  let total = 0;
  for (const name of names) {
    const stat = await fs.promises.stat(path.join(IMAGE_DIR, name)).catch(() => null);
    if (!stat?.isFile()) continue;
    files.push({ name, size: stat.size, mtime: stat.mtimeMs });
    total += stat.size;
  }
  if (total <= CACHE_MAX_BYTES) return;
  files.sort((a, b) => a.mtime - b.mtime);
  for (const f of files) {
    if (total <= CACHE_MAX_BYTES * 0.8) break;
    await fs.promises.unlink(path.join(IMAGE_DIR, f.name)).catch(() => {});
    total -= f.size;
  }
}

setTimeout(() => pruneImageCache().catch(() => {}), 60 * 1000).unref();
setInterval(() => pruneImageCache().catch(() => {}), PRUNE_EVERY_MS).unref();

module.exports = { serveImage, allowImageHost };
