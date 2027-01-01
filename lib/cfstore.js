"use strict";
/* Free state storage on Cloudflare D1 via the benjob-state Worker,
   replacing Vercel Blob after the Hobby Blob quota suspension
   (27 Dec 2026, advanced operations). Same get/put/list shape the
   callers already use. Requests are Ed25519-signed with
   CF_STATE_PRIVATE_KEY (pkcs8 DER, base64); the Worker only holds
   the public key. Without CF env (local dev/tests) this falls back
   to @vercel/blob exactly as before.
   Data preservation: on a Cloudflare miss we try one read from the
   old Blob store and import it, so when Blob access resumes
   (~30 days) any key not yet recreated is recovered automatically.
   Exception: weekly state-*.json files are never imported this way,
   only merged by lib/recovery.js.
   The old Blob stores are never written or deleted here. */
const crypto = require("node:crypto");
const NS = process.env.CF_STATE_NS || "poll";
const BASE = (process.env.CF_STATE_URL || "").replace(/\/$/, "");
const PRIV = process.env.CF_STATE_PRIVATE_KEY || "";
const enabled = !!(BASE && PRIV);
let blob = null;
try { blob = require("@vercel/blob"); } catch {}
let privKey = null;
function headers() {
  if (!privKey) privKey = crypto.createPrivateKey({
    key: Buffer.from(PRIV, "base64"), format: "der", type: "pkcs8" });
  const ts = String(Date.now());
  const sig = crypto.sign(null, Buffer.from(ts), privKey).toString("base64url");
  return { "x-ts": ts, "x-sig": sig, "content-type": "application/json" };
}
async function call(path, opts) {
  const r = await fetch(BASE + path, { ...opts, headers: headers() });
  const text = await r.text();
  let data = null; try { data = JSON.parse(text); } catch {}
  return { status: r.status, data };
}
function streamOf(text) {
  return new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode(text)); c.close(); } });
}
/* Managed by lib/recovery.js. A whole-file import would skip its
   validation and tombstones and bring back deleted data, including
   old votes. Recovery reads these through rawBlob(), which this does
   not affect. */
const RECOVERY_KEYS = /^state-.*\.json$/;
async function blobImport(pathname) {
  if (!blob || !process.env.BLOB_STORE_ID) return null;
  try {
    const r = await blob.get(pathname, { access: "private", useCache: false });
    if (!r || !r.stream) return null;
    const text = await new Response(r.stream).text();
    await call("/put", { method: "POST",
      body: JSON.stringify({ ns: NS, key: pathname, value: text, ifNoneMatch: "*" }) });
    return text;
  } catch { return null; } // suspended/unavailable: caller uses defaults
}
async function get(pathname) {
  if (!enabled) return blob.get(pathname, { access: "private", useCache: false });
  const { status, data } = await call(
    `/get?ns=${encodeURIComponent(NS)}&key=${encodeURIComponent(pathname)}`);
  if (status === 404) {
    if (RECOVERY_KEYS.test(pathname)) return null;
    const imported = await blobImport(pathname);
    if (imported == null) return null;
    const again = await call(
      `/get?ns=${encodeURIComponent(NS)}&key=${encodeURIComponent(pathname)}`);
    if (again.status !== 200) return null;
    return { stream: streamOf(again.data.value),
      blob: { etag: again.data.etag, pathname }, statusCode: 200 };
  }
  if (status !== 200 || !data) throw new Error("cf-state-get-" + status);
  return { stream: streamOf(data.value),
    blob: { etag: data.etag, pathname }, statusCode: 200 };
}
async function put(pathname, body, opts) {
  opts = opts || {};
  if (!enabled) return blob.put(pathname, body, opts);
  const payload = { ns: NS, key: pathname, value: String(body) };
  if (opts.ifMatch) payload.ifMatch = opts.ifMatch;
  else if (opts.allowOverwrite === false) payload.ifNoneMatch = "*";
  const { status, data } = await call("/put",
    { method: "POST", body: JSON.stringify(payload) });
  if (status === 412) {
    const e = new Error(payload.ifNoneMatch ? "blob already exists" : "precondition failed");
    e.name = "BlobPreconditionFailedError"; throw e;
  }
  if (status !== 200) throw new Error("cf-state-put-" + status);
  return { pathname, etag: data.etag, url: "cf-state://" + NS + "/" + pathname };
}
async function list(opts) {
  opts = opts || {};
  if (!enabled) return blob.list(opts);
  const { status, data } = await call(
    `/list?ns=${encodeURIComponent(NS)}&prefix=${encodeURIComponent(opts.prefix || "")}`);
  if (status !== 200 || !data) throw new Error("cf-state-list-" + status);
  return { blobs: data.keys.map((pathname) => ({ pathname })) };
}
async function head(pathname) {
  const r = await get(pathname);
  return r ? r.blob : null;
}
/* Raw access for the one-time Blob recovery merge (lib/recovery.js):
   read current Cloudflare value without the Blob-import side effect,
   read/list the old Blob store directly, and write current with the
   same optimistic-concurrency options as put(). */
async function rawCurrent(pathname) {
  if (!enabled) return null;
  const { status, data } = await call(
    `/get?ns=${encodeURIComponent(NS)}&key=${encodeURIComponent(pathname)}`);
  if (status === 404) return null;
  if (status !== 200 || !data) throw new Error("cf-state-get-" + status);
  return { text: data.value, etag: data.etag };
}
async function rawBlob(pathname) {
  if (!blob || !process.env.BLOB_STORE_ID) throw new Error("blob-not-configured");
  try {
    const r = await blob.get(pathname, { access: "private", useCache: false });
    if (!r || !r.stream) return null;
    return await new Response(r.stream).text();
  } catch (e) {
    if (e && (e.name === "BlobNotFoundError" || e.statusCode === 404)) return null;
    throw e;
  }
}
async function listBlob(prefix) {
  if (!blob || !process.env.BLOB_STORE_ID) throw new Error("blob-not-configured");
  const { blobs } = await blob.list({ prefix, limit: 1000 });
  return blobs.map((b) => b.pathname);
}
async function backupOnce(pathname, text) {
  try {
    await put(pathname, text, { allowOverwrite: false });
    return true;
  } catch (e) {
    if (e && /already exists/i.test(e.message || "")) return false;
    throw e;
  }
}
module.exports = { get, put, list, head, enabled, rawCurrent, rawBlob, listBlob, backupOnce };
