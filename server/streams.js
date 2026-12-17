// Live TV for the website: one ffmpeg per watched channel restreams the provider's feed as
// HLS (server/hls/), started when the first viewer arrives and stopped after the last leaves.
const { spawn } = require("child_process");
const fs = require("fs");
const path = require("path");
const portal = require("./portal");
const tools = require("./tools");
const { findChannel } = require("./fields");

const FFMPEG = tools.FFMPEG;
// Live restream retries: give up after this many failures in a row
const MAX_RESTARTS = 3;
// ...but a stream that ran this long counts as healthy and resets the count
const HEALTHY_RUN_MS = 60 * 1000;
// A running stream with no new frames for this long is reconnected
const NO_FRAMES_TIMEOUT_MS = 20 * 1000;

const HLS_DIR = path.join(__dirname, "hls");

// Hard cap on concurrent ffmpeg processes so the box can't be exhausted
const MAX_ACTIVE_STREAMS = Number(process.env.MAX_ACTIVE_STREAMS) || 20;
// Re-encoding a channel takes about a CPU core; past this many at once every encode falls
// behind real time, stalls and restarts, and the whole server (website too) slows to a crawl.
// Channels beyond the budget play the provider's original video instead.
const MAX_REENCODES = Number(process.env.MAX_REENCODES) || 2;

function parseChannelId(value) {
  return typeof value === "string" && /^\d{1,10}$/.test(value) ? value : null;
}

if (!fs.existsSync(HLS_DIR)) fs.mkdirSync(HLS_DIR, { recursive: true });

// ✅ STREAMING STATE
const streams = {};
const viewers = {};
const stopTimers = {};
const healthChecks = {};
const reencodeAttempts = {};
// Channels seen carrying HEVC video (re-encoded from the start next time)
const hevcChannels = new Set();
// Channels whose copied video a viewer's player couldn't play (re-encoded from then on)
const copyFailedChannels = new Set();
// Live video is passed through untouched by default (the provider's original picture).
// HEVC channels are still re-encoded, since browsers can't play HEVC. LIVE_VIDEO_MODE=reencode
// re-encodes every channel: even segments and clean timestamps across the provider's
// reconnects, at the cost of CPU and some picture quality.
const LIVE_COPY = process.env.LIVE_VIDEO_MODE !== "reencode";
// Channels currently being re-encoded (see MAX_REENCODES)
const reencoding = new Set();
const canReencode = () => reencoding.size < MAX_REENCODES;
const restartCount = {};

// Who is watching. Every player re-fetches its playlist every few seconds, so a viewer
// counts while their player keeps asking: closing a tab, killing the browser or losing
// signal never sends /leave, and counting /watch and /leave alone only ever went up
// (streams then ran for hours for nobody). /leave just frees the spot sooner.
const WATCHER_TIMEOUT_MS = 30 * 1000;
const watchers = {}; // channelId -> Map(viewer key -> time of their last request)

/** The player's own id (?v=), or for older pages without one, their address. */
function viewerKey(req, url) {
  const v = url.searchParams.get("v");
  if (v && /^[\w-]{8,64}$/.test(v)) return v;
  return String(req.headers["x-forwarded-for"] || req.socket.remoteAddress || "").split(",")[0].trim();
}

/** Viewers seen within WATCHER_TIMEOUT_MS (forgets the others). */
function countWatchers(channelId) {
  const seen = watchers[channelId];
  if (!seen) return 0;
  const now = Date.now();
  for (const [key, at] of seen) if (now - at > WATCHER_TIMEOUT_MS) seen.delete(key);
  if (seen.size === 0) delete watchers[channelId];
  return seen.size;
}

function setViewers(channelId, count) {
  if ((viewers[channelId] || 0) === count) return;
  console.log(`👁️ ${channelId}: ${count} viewer(s)`);
  if (count > 0) {
    viewers[channelId] = count;
  } else {
    delete viewers[channelId];
    scheduleStop(channelId);
  }
}

function touchWatcher(channelId, key) {
  (watchers[channelId] ||= new Map()).set(key, Date.now());
  setViewers(channelId, countWatchers(channelId));
}

// Viewers whose player stopped asking drop out; a channel left with nobody stops
setInterval(() => {
  for (const id of Object.keys(viewers)) setViewers(id, countWatchers(id));
}, 10 * 1000).unref();

// =============================
// CLEANUP HLS FILES
// =============================
// Files ffmpeg writes per channel: <id>.m3u8 (playlist) and <id>_00012.ts (segments).
// Also matches <id>_720p.m3u8 / <id>_720p_00012.ts left over from the old multi-quality encoding.
const HLS_FILE_RE = /^(\d{1,10})(\.m3u8|_\d{3,4}p\.m3u8|_(?:\d{3,4}p_)?\d+\.ts)$/;

function cleanupHLSFiles(channelId) {
  try {
    const files = fs.readdirSync(HLS_DIR).filter((file) => HLS_FILE_RE.exec(file)?.[1] === String(channelId));
    for (const file of files) fs.unlinkSync(path.join(HLS_DIR, file));
    if (files.length) console.log(`🧹 Cleaned up ${files.length} HLS files for ${channelId}`);
  } catch (err) {
    console.error(`❌ Cleanup error for ${channelId}: ${err.message}`);
  }
}

async function getStreamLink(channelId) {
  const url = await portal.createLiveLink(channelId, findChannel(channelId)?.cmd);
  return { url };
}

// Segments are cut every 4 s; one much longer means the source timestamps jumped
const MAX_COPY_SEGMENT_SECONDS = 15;
// No new segment for this long, while frames keep arriving, means the segmenter is stuck
const MAX_PLAYLIST_IDLE_MS = 25000;

/** Why a copy-mode channel's playlist is broken (see the health check), or null if it's fine. */
function copyPlaylistProblem(channelId, framesArriving) {
  const file = path.join(HLS_DIR, `${channelId}.m3u8`);
  let text, modifiedAt;
  try {
    text = fs.readFileSync(file, "utf8");
    modifiedAt = fs.statSync(file).mtimeMs;
  } catch {
    return null; // no playlist yet
  }
  const longest = Math.max(0, ...[...text.matchAll(/#EXTINF:([\d.]+)/g)].map((m) => Number(m[1])));
  if (longest > MAX_COPY_SEGMENT_SECONDS) return `a ${Math.round(longest)} s segment`;
  const idle = Date.now() - modifiedAt;
  if (framesArriving && idle > MAX_PLAYLIST_IDLE_MS) return `no new segment for ${Math.round(idle / 1000)} s`;
  return null;
}

function getFFmpegArgs(streamUrl, channelId, useReencode = false) {
  const m3u8Path = path.join(HLS_DIR, `${channelId}.m3u8`);
  const baseArgs = [
    "-analyzeduration", "5000000",
    "-probesize", "5000000",
    "-fflags", "+genpts+discardcorrupt+igndts",
    "-flags", "low_delay",
    "-max_delay", "1000000",
    // create_link URLs carry their own play_token, so only a player-like UA is needed
    "-user_agent", portal.USER_AGENT,
  ];

  baseArgs.push(
    "-reconnect", "1",
    "-reconnect_streamed", "1",
    "-reconnect_delay_max", "2",
    "-reconnect_at_eof", "1",
    "-reconnect_on_network_error", "1",
    "-timeout", "15000000",
    "-rw_timeout", "15000000",
    "-err_detect", "ignore_err",
    "-correct_ts_overflow", "1",
    "-copytb", "0",
    "-multiple_requests", "1",
    // Real-time input speed: some channels arrive faster than real time, which made the
    // stream run ahead of viewers and players skip forward (see tools.liveReadRateArgs)
    ...tools.liveReadRateArgs,
    "-i", streamUrl,
  );

  // First video + first audio only (sources can carry DVB subtitles / data streams)
  baseArgs.push("-map", "0:v:0", "-map", "0:a:0?");

  if (useReencode) {
    baseArgs.push(
      // Deinterlace only frames flagged interlaced (1080i broadcasts); progressive passes through
      // ...and at most 720p: about half the CPU of 1080p, so the budget goes further
      "-vf", "yadif=mode=0:deint=interlaced,scale=-2:'min(720,ih)'",
      ...tools.fpsPassthroughArgs,
      "-c:v", "libx264",
      // Only HEVC channels and channels whose copied video broke are re-encoded, so spend
      // the CPU on picture quality: ultrafast/CRF 23 turned grass into blocks
      "-preset", "veryfast",
      "-crf", "20",
      // A ceiling so a busy scene can't flood viewers' connections
      "-maxrate", "6000k",
      "-bufsize", "12000k",
      "-pix_fmt", "yuv420p", // browsers can't decode 10-bit
      "-g", "48",
      "-sc_threshold", "0",
    );
  } else {
    baseArgs.push("-c:v", "copy");
  }

  // Always AAC: browsers can't play the AC3/E-AC3/MP2 audio many channels carry
  baseArgs.push("-c:a", "aac", "-b:a", "128k", "-ac", "2");

  baseArgs.push(
    "-f", "hls",
    "-hls_time", "4",
    "-hls_list_size", "15",
    "-hls_flags", "delete_segments+append_list+omit_endlist",
    "-hls_segment_type", "mpegts",
    "-hls_segment_filename",
    path.join(HLS_DIR, `${channelId}_%05d.ts`),
    "-force_key_frames", "expr:gte(t,n_forced*4)",
    m3u8Path
  );

  return baseArgs;
}

async function startStream(channelId, forceReencode = false) {
  if (!tools.ffmpegOk) return;
  if (streams[channelId]) {
    if (streams[channelId] instanceof Promise) {
      console.log(`⏳ Stream ${channelId} is initializing, waiting...`);
      await streams[channelId];
    }
    return;
  }

  // Channels already known to be HEVC go straight to re-encode (browsers can't play
  // HEVC), instead of opening a copy-mode connection only to throw it away
  if (!LIVE_COPY || hevcChannels.has(channelId) || copyFailedChannels.has(channelId)) forceReencode = true;
  if (forceReencode && !canReencode()) {
    console.warn(`⚖️ ${channelId}: ${reencoding.size} channels already re-encoding, playing the original video instead`);
    forceReencode = false;
  }

  if (!forceReencode) {
    reencodeAttempts[channelId] = 0;
  }

  console.log(`🚀 Starting stream ${channelId}${forceReencode ? ' (re-encode mode)' : ' (copy mode)'}`);

  const initPromise = (async () => {
    try {
      const streamInfo = await getStreamLink(channelId);

      if (!streamInfo || !streamInfo.url) {
        console.log(`❌ No stream URL for ${channelId}`);
        delete streams[channelId];
        return;
      }

      console.log(`🔗 Got stream link for ${channelId}`);

      const args = getFFmpegArgs(streamInfo.url, channelId, forceReencode);
      const ffmpeg = spawn(FFMPEG, args, {
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true, // no console window per ffmpeg on Windows
      });
      if (forceReencode) reencoding.add(channelId);

      let lastOutput = Date.now();
      let streamStarted = false;
      let errorCount = 0;
      let hevcDetected = false;
      // Frame counter from ffmpeg's progress lines. ffmpeg keeps printing progress even when
      // the provider switches feeds mid-stream and no new frames arrive (viewers then see a
      // frozen/blank picture with no sound), so "any output" alone doesn't prove it's healthy.
      let lastFrames = -1;
      let lastProgress = Date.now();

      // Last lines of ffmpeg output, printed if it exits unexpectedly
      const recentOutput = [];

      ffmpeg.stderr.on("data", (d) => {
        const logMessage = d.toString();
        lastOutput = Date.now();
        const frameCounts = logMessage.match(/frame=\s*(\d+)/g);
        if (frameCounts) {
          const frames = Number(frameCounts[frameCounts.length - 1].replace(/\D/g, ""));
          if (frames > lastFrames) {
            lastFrames = frames;
            lastProgress = Date.now();
          }
        }
        recentOutput.push(...logMessage.split(/\r?\n/).filter((l) => l.trim() && !l.startsWith("frame=")));
        if (recentOutput.length > 8) recentOutput.splice(0, recentOutput.length - 8);
        if (logMessage.includes("ffmpeg version") ||
            logMessage.includes("built with") ||
            logMessage.includes("configuration:") ||
            logMessage.includes("Copyright") ||
            (logMessage.includes("libav") && logMessage.includes("/"))) {
          return;
        }
        if (logMessage.includes("Video: hevc") && !forceReencode && !hevcDetected && canReencode()) {
          hevcDetected = true;
          hevcChannels.add(channelId);
          killAndRestart("HEVC video detected", true);
          return;
        }
        if (logMessage.includes("Opening") || logMessage.includes("Starting") || logMessage.includes("Input #")) {
          streamStarted = true;
        }
        if (logMessage.includes("speed=")) {
          const speedMatch = logMessage.match(/speed=\s*(\d+\.?\d*)x/);
          if (speedMatch) {
            const speed = parseFloat(speedMatch[1]);
            if (speed < 0.5) {
              console.warn(`⚠️ ${channelId} encoding too slow: ${speed}x`);
            }
          }
        }
        if (logMessage.includes("Unrecognized option") ||
            logMessage.includes("Error opening") ||
            logMessage.includes("Error splitting") ||
            logMessage.includes("HTTP error") || 
            logMessage.includes("Connection refused") ||
            logMessage.includes("No route to host") ||
            logMessage.includes("403 Forbidden") ||
            logMessage.includes("404 Not Found") ||
            logMessage.includes("401 Unauthorized") ||
            logMessage.includes("406 Not Acceptable") ||
            logMessage.includes("Invalid data found")) {
          console.error(`❌ ${channelId} stream error: ${logMessage.trim()}`);
          if (logMessage.includes("401 Unauthorized")) portal.reportRefusedLink();
          errorCount++;
        }
        if (logMessage.includes("Stream #") || logMessage.includes("Duration:")) {
          console.log(`[ffmpeg ${channelId}] ${logMessage.trim()}`);
        }
      });

      const startedAt = Date.now();
      let exitHandled = false;

      // The single place that decides whether to restart, so one failure is never
      // counted (or restarted) twice, and attempts really stop at MAX_RESTARTS.
      function handleExit(reason, reencode) {
        if (exitHandled) return;
        exitHandled = true;
        if (forceReencode) reencoding.delete(channelId);
        clearInterval(healthCheck);
        delete streams[channelId];
        delete healthChecks[channelId];
        if (stopTimers[channelId]) {
          clearTimeout(stopTimers[channelId]);
          delete stopTimers[channelId];
        }
        if (!(viewers[channelId] > 0)) {
          cleanupHLSFiles(channelId);
          return;
        }

        // A stream that played for a while earns a fresh set of attempts
        if (Date.now() - startedAt > HEALTHY_RUN_MS) restartCount[channelId] = 0;
        restartCount[channelId] = (restartCount[channelId] || 0) + 1;
        if (restartCount[channelId] > MAX_RESTARTS) {
          console.log(`🛑 ${channelId} failed ${MAX_RESTARTS} times, giving up`);
          cleanupHLSFiles(channelId);
          delete viewers[channelId];
          delete watchers[channelId];
          delete restartCount[channelId];
          delete reencodeAttempts[channelId];
          return;
        }
        // Same mode: keep the segments so players carry on (ffmpeg's append_list continues
        // the playlist with a discontinuity marker). A mode change starts a fresh playlist.
        if (reencode !== forceReencode) cleanupHLSFiles(channelId);
        console.log(`🔄 ${reason}: restarting ${channelId}${reencode ? " in re-encode mode" : ""} (attempt ${restartCount[channelId]}/${MAX_RESTARTS})`);
        setTimeout(() => startStream(channelId, reencode), 2000);
      }

      function killAndRestart(reason, reencode) {
        handleExit(reason, reencode); // mark handled first so the resulting "close" is ignored
        ffmpeg.kill("SIGTERM");
      }

      const healthCheck = setInterval(() => {
        const timeSinceLastOutput = Date.now() - lastOutput;
        // Copy mode passes the provider's timestamps through. When they jump (seen: +25 h),
        // the playlist gets absurd segments (0.1 s, 92,197 s) or stops growing while frames
        // still arrive, and players stall with video already downloaded. Re-encoding writes
        // clean timestamps, so switch this channel to it for good.
        if (!forceReencode && streamStarted && canReencode()) {
          const problem = copyPlaylistProblem(channelId, Date.now() - lastProgress < 10000);
          if (problem) {
            copyFailedChannels.add(channelId);
            killAndRestart(`Copied video broke (${problem})`, true);
            return;
          }
        }
        if (!streamStarted && timeSinceLastOutput > 10000) {
          killAndRestart("Stream didn't start", forceReencode || canReencode());
        } else if (timeSinceLastOutput > 15000) {
          const tryReencode = !forceReencode && (reencodeAttempts[channelId] || 0) < 2 && canReencode();
          if (tryReencode) reencodeAttempts[channelId] = (reencodeAttempts[channelId] || 0) + 1;
          killAndRestart(`Stream stalled (${timeSinceLastOutput}ms without output)`, tryReencode || forceReencode);
        } else if (lastFrames >= 0 && Date.now() - lastProgress > NO_FRAMES_TIMEOUT_MS) {
          // Running, but no new frames: reconnect to pick up the provider's current feed
          killAndRestart(`No new video for ${Math.round((Date.now() - lastProgress) / 1000)}s (feed changed or stuck)`, forceReencode);
        } else if (errorCount > 10 && !forceReencode && canReencode()) {
          killAndRestart("Too many stream errors", true);
        }
      }, 5000);

      ffmpeg.on("close", (code) => {
        console.log(`ffmpeg ${channelId} exited (${code})`);
        if (!exitHandled && code !== 0 && recentOutput.length) {
          console.log(`   last ffmpeg output:\n     ${recentOutput.join("\n     ")}`);
        }
        handleExit("ffmpeg exited", forceReencode);
      });

      ffmpeg.on("error", (err) => {
        console.error(`❌ ffmpeg error for ${channelId}: ${err.message}`);
        handleExit("ffmpeg error", true);
      });

      // Used by /watch?forceTranscode=1 when a player can't play this copy-mode stream
      if (!forceReencode) ffmpeg.switchToReencode = () => canReencode() && killAndRestart("Player couldn't play the copied video", true);
      streams[channelId] = ffmpeg;
      healthChecks[channelId] = healthCheck;
      console.log(`▶️ ffmpeg launched for ${channelId} (${forceReencode ? "re-encode" : "copy"} mode)`);
    } catch (err) {
      console.error(`❌ Failed to start stream ${channelId}: ${err.message}`);
      delete streams[channelId];
    }
  })();

  streams[channelId] = initPromise;
  await initPromise;
}

function scheduleStop(channelId) {
  if (stopTimers[channelId]) clearTimeout(stopTimers[channelId]);

  stopTimers[channelId] = setTimeout(() => {
    if ((viewers[channelId] || 0) === 0) {
      console.log(`🛑 Stopping ${channelId}`);
      if (streams[channelId]) {
        if (healthChecks[channelId]) {
          clearInterval(healthChecks[channelId]);
          delete healthChecks[channelId];
        }
        
        if (!(streams[channelId] instanceof Promise)) {
          streams[channelId].kill("SIGTERM");
        }
        delete streams[channelId];
        delete reencodeAttempts[channelId];
        delete restartCount[channelId];
      }
      cleanupHLSFiles(channelId);
    }
  }, 30000);
}

// =============================
// WHAT THE ROUTES USE
// =============================

const isRunning = (id) => Boolean(streams[id]) && !(streams[id] instanceof Promise);

/**
 * /watch/:id: counts the viewer and starts the channel if it isn't running.
 * `forceTranscode`: the player couldn't play the copied video, so re-encode from now on.
 * Returns null when the server is at its stream limit.
 */
function watch(channelId, key, { forceTranscode = false } = {}) {
  if (!streams[channelId] && Object.keys(streams).length >= MAX_ACTIVE_STREAMS) return null;

  touchWatcher(channelId, key);

  if (forceTranscode && LIVE_COPY && !copyFailedChannels.has(channelId)) {
    copyFailedChannels.add(channelId);
    const running = streams[channelId];
    if (isRunning(channelId) && running.switchToReencode) {
      running.switchToReencode();
      return { ok: true, viewers: viewers[channelId] };
    }
  }

  startStream(channelId).catch((err) => {
    console.error(`Failed to start stream for viewer: ${err.message}`);
  });
  return { ok: true, viewers: viewers[channelId] };
}

/** /leave/:id: frees the viewer's spot now instead of when their player stops asking. */
function leave(channelId, key) {
  watchers[channelId]?.delete(key);
  setViewers(channelId, countWatchers(channelId));
  return viewers[channelId] || 0;
}

/** A player asking for a running channel's playlist is still watching. */
function touchPlaylist(channelId, key) {
  if (streams[channelId]) touchWatcher(channelId, key);
}

/** /debug/restart-stream/:id: kills the channel and starts it again in re-encode mode. */
function restartStream(id) {
  if (isRunning(id)) streams[id].kill("SIGTERM");
  if (healthChecks[id]) {
    clearInterval(healthChecks[id]);
    delete healthChecks[id];
  }
  cleanupHLSFiles(id);
  delete streams[id];
  delete reencodeAttempts[id];
  delete restartCount[id];
  startStream(id, true);
  return viewers[id] || 0;
}

/** /api/stream-status/:id */
function streamStatus(id) {
  const stream = streams[id];
  return {
    channelId: id,
    active: isRunning(id),
    initializing: stream instanceof Promise,
    viewers: viewers[id] || 0,
    reencodeAttempts: reencodeAttempts[id] || 0,
    restartCount: restartCount[id] || 0,
  };
}

/** /debug/streams: every stream, plus playlists left on disk without one. */
function allStreamStatus() {
  const status = {};
  for (const id of Object.keys(streams)) {
    const stream = streams[id];
    status[id] = {
      type: stream instanceof Promise ? "initializing" : "active",
      pid: stream instanceof Promise ? null : stream.pid,
      viewers: viewers[id] || 0,
      reencodeAttempts: reencodeAttempts[id] || 0,
      restartCount: restartCount[id] || 0,
      hasHealthCheck: !!healthChecks[id],
    };
  }
  if (fs.existsSync(HLS_DIR)) {
    for (const f of fs.readdirSync(HLS_DIR).filter((f) => f.endsWith(".m3u8"))) {
      const id = f.replace(".m3u8", "");
      status[id] ||= { type: "orphaned_files", pid: null, viewers: 0, reencodeAttempts: 0, restartCount: 0, hasHealthCheck: false };
    }
  }
  return status;
}

/** Counts for /health. */
function summary() {
  const ids = Object.keys(streams);
  return {
    activeStreams: ids.filter(isRunning).length,
    initializingStreams: ids.filter((id) => streams[id] instanceof Promise).length,
    totalViewers: Object.values(viewers).reduce((a, b) => a + b, 0),
  };
}

/** Anyone watching live TV on the website (the scheduled restart waits for a quiet moment). */
const hasViewers = () => Object.values(viewers).some((n) => n > 0);

/** Shutdown: kills every ffmpeg and removes its files. */
function stopAll() {
  for (const id of Object.keys(stopTimers)) {
    clearTimeout(stopTimers[id]);
    delete stopTimers[id];
  }
  for (const id of Object.keys(healthChecks)) {
    clearInterval(healthChecks[id]);
    delete healthChecks[id];
  }
  for (const channelId of Object.keys(streams)) {
    if (isRunning(channelId)) {
      console.log(`🛑 Killing stream ${channelId}`);
      streams[channelId].kill("SIGTERM");
      cleanupHLSFiles(channelId);
    }
    delete streams[channelId];
  }
  for (const id of Object.keys(viewers)) delete viewers[id];
  for (const id of Object.keys(restartCount)) delete restartCount[id];
  for (const id of Object.keys(reencodeAttempts)) delete reencodeAttempts[id];
}

module.exports = {
  HLS_DIR,
  HLS_FILE_RE,
  parseChannelId,
  viewerKey,
  watch,
  leave,
  touchPlaylist,
  restartStream,
  streamStatus,
  allStreamStatus,
  summary,
  hasViewers,
  stopAll,
};
