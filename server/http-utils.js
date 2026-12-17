// Small HTTP helpers shared by the routes.
const zlib = require("zlib");

// JSON response, gzipped when the client accepts it (the catalogues are large)
function sendJson(req, res, status, body, extraHeaders = {}) {
  const json = JSON.stringify(body);
  const headers = { "Content-Type": "application/json", ...extraHeaders };
  if (json.length > 1024 && /\bgzip\b/.test(req.headers["accept-encoding"] || "")) {
    zlib.gzip(json, (err, gz) => {
      if (err) {
        res.writeHead(status, headers);
        return res.end(json);
      }
      res.writeHead(status, { ...headers, "Content-Encoding": "gzip", Vary: "Accept-Encoding" });
      res.end(gz);
    });
    return;
  }
  res.writeHead(status, headers);
  res.end(json);
}

/** Reads and parses a JSON request body, with a size cap. */
function readJsonBody(req, limit = 64 * 1024) {
  return new Promise((resolve, reject) => {
    let body = "";
    req.on("data", (chunk) => {
      body += chunk;
      if (body.length > limit) {
        reject(new Error("request body too large"));
        req.destroy();
      }
    });
    req.on("end", () => {
      if (!body.trim()) return resolve({});
      try {
        resolve(JSON.parse(body));
      } catch {
        reject(new Error("invalid JSON body"));
      }
    });
    req.on("error", () => reject(new Error("could not read request body")));
  });
}

/** Plain 404 for anything the server doesn't serve. */
function notFound(res) {
  res.writeHead(404, { "Content-Type": "text/plain" });
  res.end("not found");
}

module.exports = { sendJson, readJsonBody, notFound };
