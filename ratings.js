/* Sunday VR Poll — shared game ratings (Ben, 29 Nov 2026).
   Loaded by every page (index, next-week, games, manage) so the rating
   line shows everywhere a game is shown, not just on the suggested
   cards. The scores below are the same values stored on the SUGGESTIONS
   entries in games.html, checked live on the Steam / Meta store pages
   on 13 Dec 2026 — keep the two in step when the weekly suggested-games
   refresh re-checks scores and release dates. A game with no verifiable
   rating shows no rating line, never a made-up number. Generated from
   games.html by /tmp/gen_ratings.js — do not hand-edit the data. */
(function () {
  "use strict";

  var RATINGS =   [
    {
      "name": "Dungeons of Eternity",
      "steamAppId": 3189340,
      "steamScore": 90,
      "steamReviews": 1012,
      "released": "2025-09-11"
    },
    {
      "name": "Demeo x Dungeons & Dragons: Battlemarked",
      "steamAppId": 3124340,
      "steamScore": 82,
      "steamReviews": 1426,
      "released": "2025-11-20"
    },
    {
      "name": "Walkabout Mini Golf",
      "steamAppId": 1408230,
      "steamScore": 97,
      "steamReviews": 2784,
      "released": "2021-07-15"
    },
    {
      "name": "Among Us 3D",
      "steamAppId": 1849900,
      "steamScore": 75,
      "steamReviews": 1883,
      "released": "2022-11-10"
    },
    {
      "name": "Demeo",
      "steamAppId": 1484280,
      "steamScore": 86,
      "steamReviews": 1717,
      "released": "2021-05-06"
    },
    {
      "name": "After the Fall",
      "steamAppId": 751630,
      "steamScore": 76,
      "steamReviews": 1558,
      "released": "2021-12-09"
    },
    {
      "name": "Gorilla Tag",
      "steamAppId": 1533390,
      "steamScore": 93,
      "steamReviews": 49025,
      "released": "2023-01-01"
    },
    {
      "name": "VRChat",
      "steamAppId": 438100,
      "steamScore": 68,
      "steamReviews": 183973,
      "released": "2017-02-01"
    },
    {
      "name": "Pavlov",
      "steamAppId": 555160,
      "steamScore": 88,
      "steamReviews": 30978,
      "released": "2024-12-04"
    },
    {
      "name": "Population: One",
      "metaScore": 4.3,
      "metaReviews": 16639,
      "released": "2020-10-22"
    },
    {
      "name": "Breachers",
      "steamAppId": 1922010,
      "steamScore": 83,
      "steamReviews": 1391,
      "released": "2023-04-13"
    },
    {
      "name": "Eleven Table Tennis",
      "steamAppId": 488310,
      "steamScore": 95,
      "steamReviews": 2055,
      "released": "2016-09-22"
    },
    {
      "name": "Keep Talking and Nobody Explodes",
      "steamAppId": 341800,
      "steamScore": 98,
      "steamReviews": 8172,
      "released": "2015-10-08"
    },
    {
      "name": "Contractors",
      "steamAppId": 963930,
      "steamScore": 82,
      "steamReviews": 3020,
      "released": "2018-12-14"
    },
    {
      "name": "Resonite",
      "steamAppId": 2519830,
      "steamScore": 79,
      "steamReviews": 1708,
      "released": "2023-10-06"
    },
    {
      "name": "Ancient Dungeon",
      "steamAppId": 1125240,
      "steamScore": 95,
      "steamReviews": 1666,
      "released": "2021-11-03"
    },
    {
      "name": "IRONSTRIKE",
      "steamAppId": 3233230,
      "steamScore": 90,
      "steamReviews": 44,
      "released": "2024-10-11"
    },
    {
      "name": "Arizona Sunshine 2",
      "steamAppId": 1540210,
      "steamScore": 84,
      "steamReviews": 1533,
      "released": "2023-12-07"
    },
    {
      "name": "Ghosts of Tabor",
      "steamAppId": 1957780,
      "steamScore": 70,
      "steamReviews": 7593,
      "released": "2023-03-20"
    },
    {
      "name": "Cook-Out: A Sandwich Tale",
      "steamAppId": 1523720,
      "steamScore": 89,
      "steamReviews": 170,
      "released": "2021-04-20"
    },
    {
      "name": "Racket Club",
      "steamAppId": 2407910,
      "steamScore": 67,
      "steamReviews": 59,
      "released": "2023-12-14"
    },
    {
      "name": "ForeVR Bowl",
      "steamAppId": 2341530,
      "steamScore": 71,
      "steamReviews": 14,
      "released": "2023-05-24"
    },
    {
      "name": "Zero Caliber 2",
      "steamAppId": 2719740,
      "steamScore": 78,
      "steamReviews": 480,
      "released": "2025-10-30"
    },
    {
      "name": "Elven Assassin",
      "steamAppId": 503770,
      "steamScore": 83,
      "steamReviews": 634,
      "released": "2022-09-14"
    },
    {
      "name": "Green Hell VR",
      "steamAppId": 1782330,
      "steamScore": 57,
      "steamReviews": 1168,
      "released": "2022-06-09"
    },
    {
      "name": "Puzzling Places",
      "steamAppId": 3530820,
      "steamScore": 95,
      "steamReviews": 248,
      "released": "2026-04-09"
    },
    {
      "name": "Beat Saber",
      "steamAppId": 620980,
      "steamScore": 95,
      "steamReviews": 53212,
      "released": "2019-05-21"
    },
    {
      "name": "Into the Radius 2",
      "steamAppId": 2307350,
      "steamScore": 79,
      "steamReviews": 4194,
      "released": "2026-04-23"
    },
    {
      "name": "PAYDAY: Aces High",
      "steamAppId": 3456660,
      "steamScore": 63,
      "steamReviews": 241,
      "released": "2026-11-05"
    },
    {
      "name": "Legendary Tales",
      "steamAppId": 1465070,
      "steamScore": 75,
      "steamReviews": 2134,
      "released": "2024-02-08"
    },
    {
      "name": "Age of Mythology",
      "steamAppId": 1934680,
      "steamScore": 90,
      "steamReviews": 10707,
      "released": "2024-09-04"
    },
    {
      "name": "Assetto Corsa",
      "steamAppId": 244210,
      "steamScore": 93,
      "steamReviews": 61816,
      "released": "2014-12-19"
    },
    {
      "name": "Black Ops 2",
      "steamAppId": 202970,
      "steamScore": 84,
      "steamReviews": 12810,
      "released": "2012-11-12"
    },
    {
      "name": "Fallout 2",
      "steamAppId": 38410,
      "steamScore": 93,
      "steamReviews": 9174,
      "released": "2009-08-19"
    },
    {
      "name": "GTA Vice City",
      "steamAppId": 12110,
      "steamScore": 89,
      "steamReviews": 8437,
      "released": "2008-01-04"
    },
    {
      "name": "Halo",
      "steamAppId": 976730,
      "steamScore": 91,
      "steamReviews": 166116,
      "released": "2019-12-03"
    },
    {
      "name": "Phasmophobia",
      "steamAppId": 739630,
      "steamScore": 94,
      "steamReviews": 362221,
      "released": "2020-09-18"
    },
    {
      "name": "Quake 3",
      "steamAppId": 2200,
      "steamScore": 95,
      "steamReviews": 2108,
      "released": "2007-08-03"
    },
    {
      "name": "Skyrim",
      "steamAppId": 489830,
      "steamScore": 94,
      "steamReviews": 134833,
      "released": "2016-10-27"
    },
    {
      "name": "Half-Life: Alyx",
      "steamAppId": 546560,
      "steamScore": 98,
      "steamReviews": 62216,
      "released": "2020-03-23"
    },
    {
      "name": "Killing Floor 2",
      "steamAppId": 232090,
      "steamScore": 88,
      "steamReviews": 42372,
      "released": "2016-11-18"
    },
    {
      "name": "Roboquest VR",
      "steamAppId": 3151760,
      "steamScore": 89,
      "steamReviews": 307,
      "released": "2025-11-20"
    },
    {
      "name": "I Am Your Beast VR",
      "steamAppId": 3844740,
      "steamScore": 96,
      "steamReviews": 50,
      "released": "2026-09-17"
    },
    {
      "name": "FlatOut 4 VR",
      "steamAppId": 3844750,
      "steamScore": 88,
      "steamReviews": 301,
      "released": "2026-10-23"
    },
    {
      "name": "WRATH: Aeon of Ruin VR",
      "steamAppId": 3430260,
      "steamScore": 92,
      "steamReviews": 92,
      "released": "2026-04-09"
    },
    {
      "name": "VRacer Hoverbike",
      "steamAppId": 668430,
      "steamScore": 88,
      "steamReviews": 227,
      "released": "2025-06-30"
    },
    {
      "name": "Trombone Champ",
      "steamAppId": 1059990,
      "steamScore": 98,
      "steamReviews": 7229,
      "released": "2022-09-15"
    },
    {
      "name": "Black Ops III Zombies",
      "steamAppId": 311210,
      "steamScore": 90,
      "steamReviews": 121809,
      "released": "2015-11-05"
    },
    {
      "name": "Half-Life 2",
      "steamAppId": 220,
      "steamScore": 97,
      "steamReviews": 92879,
      "released": "2004-11-16"
    },
    {
      "name": "Euro Truck Simulator 2",
      "steamAppId": 227300,
      "steamScore": 97,
      "steamReviews": 149299,
      "released": "2012-10-12"
    },
    {
      "name": "Jump Space",
      "steamAppId": 1757300,
      "steamScore": 87,
      "steamReviews": 8688,
      "released": "2025-09-19"
    }
  ];

  function fmtNum(n) {
    return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  }
  /* Normalised name for matching: lower-case, parenthetical tags and
     emoji dropped, everything non-alphanumeric collapsed to spaces, and
     a standalone "vr" token dropped ("Pavlov VR" is the same game as
     "Pavlov", "Arizona Sunshine VR 2" the same as "Arizona Sunshine
     2"). "Other" never matches anything. */
  function normName(name) {
    return (name || "")
      .replace(/\(.*?\)/g, " ")
      .replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\uFE0F]/gu, " ")
      .replace(/[^a-z0-9]+/gi, " ")
      .replace(/\bvr\b/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .toLowerCase();
  }
  function steamAppIdFromUrl(url) {
    var m = String(url || "").match(/store\.steampowered\.com\/app\/(\d+)/);
    return m ? Number(m[1]) : null;
  }
  function steamAppIdFromLinks(links) {
    var ids = [];
    (links || []).forEach(function (l) {
      var url = typeof l === "string" ? l : (l && l.url) || "";
      var id = steamAppIdFromUrl(url);
      if (id) ids.push(id);
    });
    return ids;
  }
  /* Find a rating for a game: by Steam appid from its links first
     (most reliable), then by normalised name — exact, or every word
     of one name in the other ("Battlemarked" matches "Demeo x
     Dungeons & Dragons: Battlemarked"). Returns the rating object or
     null. "Other" (and anything with no usable name) never matches. */
  function find(name, links) {
    var ids = steamAppIdFromLinks(links);
    if (ids.length) {
      for (var i = 0; i < RATINGS.length; i++) {
        if (RATINGS[i].steamAppId && ids.indexOf(RATINGS[i].steamAppId) !== -1) return RATINGS[i];
      }
    }
    var want = normName(name);
    if (!want || want === "other") return null;
    var wt = want.split(" ");
    var wSet = {};
    wt.forEach(function (t) { wSet[t] = true; });
    for (var j = 0; j < RATINGS.length; j++) {
      var got = normName(RATINGS[j].name);
      if (!got) continue;
      if (got === want) return RATINGS[j];
      var gt = got.split(" ");
      var gSet = {};
      gt.forEach(function (t) { gSet[t] = true; });
      if (wt.every(function (t) { return gSet[t]; }) || gt.every(function (t) { return wSet[t]; })) return RATINGS[j];
    }
    return null;
  }
  /* The rating line text, in the same format as the suggested cards:
     "⭐ 95% positive on Steam · 53,170 reviews · Released 2019", or
     the verified Meta Quest rating where there is no Steam page.
     "" when there is no verifiable rating — and a release year on its
     own is not a rating: a live Steam lookup can return a release
     date even when Steam's review endpoint refuses the request, so
     a score-less result must not render as a bare "Released YYYY"
     line. */
  function text(r) {
    if (!r) return "";
    var bits = [];
    if (typeof r.steamScore === "number") {
      bits.push("⭐ " + r.steamScore + "% positive on Steam" + (r.steamReviews ? " · " + fmtNum(r.steamReviews) + " reviews" : ""));
    } else if (typeof r.metaScore === "number") {
      bits.push("⭐ " + r.metaScore + " on Meta Quest" + (r.metaReviews ? " · " + fmtNum(r.metaReviews) + " ratings" : ""));
    } else {
      return "";
    }
    if (r.released) {
      var y = String(r.released).slice(0, 4);
      if (/^\d{4}$/.test(y)) bits.push("Released " + y);
    }
    return bits.join(" · ");
  }
  /* Synchronous rating line element for a game, or null when no rating
     is known yet. The element carries the game name so fill() can
     update it later if a live lookup finds a rating. */
  function lineEl(name, links) {
    var r = find(name, links);
    var t = text(r);
    if (!t) return null;
    var el = document.createElement("span");
    el.className = "game-rating";
    el.textContent = t;
    return el;
  }

  /* --- Live lookup for games not in the baked data ----------------
     POST /api/ratings with { games: [{ name, appid }] } (max 20 per
     call) returns the Steam review score + review count + release
     year, fetched live from the Steam store page at request time.
     Results are cached in memory and merged into RATINGS, so a game
     looked up once is instant afterwards. fill() attaches the line
     synchronously when the rating is already known, and fills it in
     when the live lookup answers — the element is only ever updated
     while it is still on the page. */
  var liveCache = {};
  var pending = [];
  var flushTimer = null;
  function flushPending() {
    flushTimer = null;
    var batch = pending.splice(0, pending.length);
    if (!batch.length) return;
    var seen = {};
    var games = [];
    batch.forEach(function (p) {
      var key = String(p.appid || "") + "|" + normName(p.name);
      if (seen[key]) return;
      seen[key] = true;
      games.push({ name: p.name, appid: p.appid || null });
    });
    var todo = games.slice(0, 20);
    fetch("/api/ratings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ games: todo })
    }).then(function (res) { return res.json(); }).then(function (data) {
      (data.ratings || []).forEach(function (r) {
        if (!r || !r.found) return;
        var rec = { name: r.name };
        if (r.appid) rec.steamAppId = r.appid;
        if (typeof r.steamScore === "number") rec.steamScore = r.steamScore;
        if (typeof r.steamReviews === "number") rec.steamReviews = r.steamReviews;
        if (r.released) rec.released = r.released;
        liveCache[normName(r.name)] = rec;
        if (r.appid) liveCache["appid:" + r.appid] = rec;
        var ex = find(r.name, r.appid ? ["https://store.steampowered.com/app/" + r.appid + "/"] : []);
        if (!ex) RATINGS.push(rec);
      });
      batch.forEach(function (p) {
        var r = find(p.name, p.appid ? ["https://store.steampowered.com/app/" + p.appid + "/"] : p.links);
        var t = text(r);
        if (!p.el || !document.contains(p.el)) return;
        if (t) p.el.textContent = t;
        else if (p.el.parentNode) p.el.parentNode.removeChild(p.el);
      });
    }).catch(function () { /* No rating is ever shown broken — the line simply stays absent. */ });
  }
  function queueLive(el, name, links) {
    var ids = steamAppIdFromLinks(links);
    pending.push({ el: el, name: name, links: links || [], appid: ids[0] || null });
    if (!flushTimer) flushTimer = setTimeout(flushPending, 50);
  }
  /* Attach a rating line to a parent element for a game: synchronous
     when the rating is already known, live-filled when it is not.
     Returns the line element, or null when no rating is known and no
     live lookup is possible (a game with no name and no Steam link). */
  function fill(parent, name, links) {
    if (!parent) return null;
    var r = find(name, links);
    var el = document.createElement("span");
    el.className = "game-rating";
    var t = text(r);
    if (t) {
      el.textContent = t;
      parent.appendChild(el);
      return el;
    }
    var ids = steamAppIdFromLinks(links);
    if (!name && !ids.length) return null;
    parent.appendChild(el);
    queueLive(el, name, links);
    return el;
  }

  /* Runtime latest (Ben, 23 Dec 2026): fetch live suggested-game
     ratings from /api/ratings?suggested=1 (CDN-cached 6h), merge over
     the baked fallback above and into SUGGESTIONS, then tell pages to
     re-render. No redeploy needed for score changes; if the fetch
     fails the baked values simply stay. Population: One is manual. */
  fetch("/api/ratings?suggested=1").then(function (res) { return res.json(); }).then(function (data) {
    var changed = false;
    (data.ratings || []).forEach(function (r) {
      var ex = find(r.name, ["https://store.steampowered.com/app/" + r.appid + "/"]);
      if (ex && (ex.steamScore !== r.steamScore || ex.steamReviews !== r.steamReviews)) { ex.steamScore = r.steamScore; ex.steamReviews = r.steamReviews; changed = true; }
      if (typeof SUGGESTIONS !== "undefined" && Array.isArray(SUGGESTIONS)) SUGGESTIONS.forEach(function (g) {
        if (normName(g.name) === normName(r.name)) { g.steamScore = r.steamScore; g.steamReviews = r.steamReviews; }
      });
    });
    if (changed) window.dispatchEvent(new CustomEvent("vr-ratings-updated", { detail: data }));
  }).catch(function () { /* baked fallback stays */ });

  window.GameRatings = {
    RATINGS: RATINGS,
    normName: normName,
    steamAppIdFromUrl: steamAppIdFromUrl,
    find: find,
    text: text,
    lineEl: lineEl,
    fill: fill
  };
})();
