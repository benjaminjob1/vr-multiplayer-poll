#!/usr/bin/env node
/* Automatic Steam score/review-count updater (Ben approved 23 Dec 2026).
   Data-only: updates steamScore/steamReviews in suggestions.js + ratings.js
   from Steam's documented IUserReviewsService/GetAppReviews (no key).
   Parameters match the store sidebar: all languages, Steam purchases
   (purchase_type 0), % positive truncated like Steam displays it.
   Population: One has no Steam appid and is left untouched (manual Meta).
   Fail closed: any fetch/validation failure aborts with no files written.
   Usage: node scripts/update-ratings.js [--dry-run] */
"use strict";
const fs = require("fs"), path = require("path");
const ROOT = path.join(__dirname, "..");
const DRY = process.argv.includes("--dry-run");

function entries(file) {
  const t = fs.readFileSync(path.join(ROOT, file), "utf8");
  const out = [];
  const re = /"?name"?:\s*"([^"]+)"[\s\S]{0,700}?"?steamScore"?:\s*(\d+),\s*"?steamReviews"?:\s*(\d+)/g;
  let m; while ((m = re.exec(t))) out.push({ name: m[1], score: +m[2], reviews: +m[3] });
  return out;
}
function appids() {
  const t = fs.readFileSync(path.join(ROOT, "ratings.js"), "utf8");
  const map = new Map();
  const re = /"name":\s*"([^"]+)",\s*"steamAppId":\s*(\d+)/g;
  let m; while ((m = re.exec(t))) map.set(m[1], m[2]);
  return map;
}
async function fetchSummary(appid) {
  const basis = require("../lib/suggested-ratings.json").find(x => String(x.appid) === String(appid)) || {};
  const input = { appid: Number(appid), languages: basis.languages === "all" ? ["all"] : [], num_per_page: 1, purchase_type: basis.purchaseType === 1 ? 1 : 0 };
  const url = "https://api.steampowered.com/IUserReviewsService/GetAppReviews/v1/?input_json=" + encodeURIComponent(JSON.stringify(input));
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const r = await fetch(url, { headers: { "User-Agent": "SundayVR-Poll/1.0" }, signal: AbortSignal.timeout(15000) });
      if (r.status === 429) throw new Error("rate-limited");
      if (!r.ok) throw new Error("HTTP " + r.status);
      const q = (await r.json())?.response?.query_summary;
      if (!q || !q.total_reviews) throw new Error("no query_summary");
      return { score: Math.floor(100 * q.total_positive / q.total_reviews), reviews: q.total_reviews };
    } catch (e) { if (attempt === 3) throw e; await new Promise(s => setTimeout(s, 2000 * attempt)); }
  }
}
function apply(file, updates) {
  let t = fs.readFileSync(path.join(ROOT, file), "utf8");
  for (const [name, u] of updates) {
    const esc = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const re = new RegExp('("?name"?:\\s*"' + esc + '")([\\s\\S]{0,700}?)(steamScore"?\\s*:\\s*)\\d+(,\\s*"?steamReviews"?\\s*:\\s*)\\d+');
    if (!re.test(t)) throw new Error(file + ": no entry for " + name);
    t = t.replace(re, "$1$2$3" + u.score + "$4" + u.reviews);
  }
  return t;
}
(async () => {
  const ids = appids(), current = entries("ratings.js");
  const updates = new Map(), changes = [];
  for (const e of current) {
    const appid = ids.get(e.name);
    if (!appid) { console.log("skip (no Steam appid, manual):", e.name); continue; }
    const u = await fetchSummary(appid);
    // Sanity bounds: fail closed rather than publish nonsense.
    if (!(u.score >= 0 && u.score <= 100) || !(u.reviews > 0)) throw new Error(e.name + ": invalid " + JSON.stringify(u));
    if (Math.abs(u.score - e.score) > 5) throw new Error(e.name + ": score jump " + e.score + "->" + u.score + ", needs human check");
    if (u.reviews < e.reviews * 0.95 || u.reviews > e.reviews * 1.5 + 100) throw new Error(e.name + ": review count jump " + e.reviews + "->" + u.reviews + ", needs human check");
    updates.set(e.name, u);
    if (u.score !== e.score || u.reviews !== e.reviews) changes.push(`${e.name}: ${e.score}%/${e.reviews} -> ${u.score}%/${u.reviews}`);
    await new Promise(s => setTimeout(s, 300));
  }
  console.log(changes.length ? "Changes:\n" + changes.join("\n") : "No changes.");
  if (!changes.length || DRY) { console.log(DRY ? "Dry run, nothing written." : "Idempotent: nothing to deploy."); return; }
  const sug = apply("suggestions.js", updates), rat = apply("ratings.js", updates);
  fs.writeFileSync(path.join(ROOT, "suggestions.js"), sug);
  fs.writeFileSync(path.join(ROOT, "ratings.js"), rat);
  console.log("Wrote suggestions.js + ratings.js");
})().catch(e => { console.error("FAILED, no files written:", e.message); process.exit(1); });
