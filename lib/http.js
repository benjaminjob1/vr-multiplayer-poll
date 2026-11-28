/* Tiny helpers shared by the api/ functions. */
"use strict";

function json(res, status, obj) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(obj));
}

async function readJsonBody(req) {
  try {
    // Vercel's Node runtime (and `vercel dev`) already parses a JSON
    // request body and exposes it as req.body — and the stream is then
    // consumed, so reading it again yields nothing. Prefer req.body.
    if (req.body !== undefined && req.body !== null) {
      if (typeof req.body === "object") return req.body;
      if (typeof req.body === "string") return JSON.parse(req.body);
    }
    const chunks = [];
    for await (const chunk of req) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    const text = Buffer.concat(chunks).toString("utf8");
    if (!text) return {};
    return JSON.parse(text);
  } catch {
    return {};
  }
}

function bearerToken(req) {
  const h = req.headers.authorization || "";
  const m = h.match(/^Bearer\s+(.+)$/i);
  return m ? m[1].trim() : null;
}

module.exports = { json, readJsonBody, bearerToken };
