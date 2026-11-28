/* Sunday VR Poll — shared data and helpers.
   Loaded by every page. The shared truth lives in the Vercel Blob store
   behind /api/state (see api/ and lib/state.js); localStorage is only a
   cache and a home for this device's random voter id. Pages must fetch
   shared state on load and say so plainly if it cannot be reached. */
(function () {
  "use strict";

  var DEVICE_KEY = "vrpoll.device.v1";
  var STATE_CACHE_KEY = "vrpoll.state.cache.v1";

  var DEFAULT_GAMES = [
    {
      line: "Dungeons of Eternity (DoE) 🏰",
      tag: "Co-op dungeon crawler",
      blurb: "Procedurally generated dungeons, swords, bows and magic. Team up, clear rooms, grab the loot and try not to die horribly — the classic Sunday run.",
      links: [
        { label: "Steam", url: "https://store.steampowered.com/app/3189340?ref=uploadvr.com" },
        { label: "Meta Quest", url: "https://www.meta.com/experiences/6341779295861881/" }
      ]
    },
    {
      line: "Battlemarked (Demeo x D&D) ⚔️",
      tag: "Turn-based tabletop tactics",
      blurb: "Demeo's tabletop battles with a D&D flavour. Move your heroes around the board, plan the turn, roll the dice — thinky and tactical rather than frantic.",
      links: [
        { label: "Meta Quest", url: "https://www.meta.com/en-gb/experiences/demeo-x-dungeons-dragons-battlemarked/7239148276178939/" },
        { label: "PlayStation", url: "https://store.playstation.com/en-gb/concept/10014283" }
      ]
    },
    {
      line: "Other (comment below) 💬",
      tag: "Your call",
      blurb: "Something else entirely? Drop the suggestion in the group chat and we'll see who's up for it.",
      links: []
    }
  ];
  var ATTENDANCE = ["Yes ✅", "Maybe 🤷", "No ❌"];
  var POLL1_QUESTION = "🎮 What VR game?";

  /* ---------- Dates ---------- */
  function nextSundayInfo() {
    var now = new Date();
    var today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    var add = (7 - today.getDay()) % 7;
    var sunday = new Date(today);
    sunday.setDate(today.getDate() + add);
    var dateStr = sunday.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
    var when = add === 0 ? "today" : add === 1 ? "tomorrow" : "on Sunday";
    return { dateStr: dateStr, when: when };
  }
  function poll2Question() {
    var info = nextSundayInfo();
    return "🎯 Sunday VR - playing " + info.when + ", " + info.dateStr + "?";
  }

  /* ---------- Storage (cache + device id only) ---------- */
  var memStore = {};
  function lsGet(key) {
    try { return localStorage.getItem(key); } catch (e) { return key in memStore ? memStore[key] : null; }
  }
  function lsSet(key, value) {
    try { localStorage.setItem(key, value); } catch (e) { memStore[key] = value; }
  }
  function getDeviceId() {
    var id = lsGet(DEVICE_KEY);
    if (id) return id;
    var chars = "abcdefghijklmnopqrstuvwxyz0123456789";
    var out = "d-";
    for (var i = 0; i < 20; i++) out += chars[Math.floor(Math.random() * chars.length)];
    lsSet(DEVICE_KEY, out);
    return out;
  }
  function cloneGames(list) {
    return (list || []).map(function (g) {
      return {
        line: g.line || "",
        tag: g.tag || "",
        blurb: g.blurb || "",
        links: (g.links || []).map(function (l) { return { label: l.label || "", url: l.url || "" }; })
      };
    });
  }

  /* ---------- Shared state API ---------- */
  var MANAGE_TOKEN_KEY = "vrpoll.manage.token.v1";
  // The admin unlock token, when this browser has one (set on Manage).
  // Sending it lets an unlocked admin see admin-only results and vote
  // while voting is admin-only; everyone else simply has none.
  function manageToken() {
    try { return sessionStorage.getItem(MANAGE_TOKEN_KEY); } catch (e) { return null; }
  }
  function cachedState() {
    try {
      var parsed = JSON.parse(lsGet(STATE_CACHE_KEY) || "null");
      if (parsed && Array.isArray(parsed.games)) return parsed;
    } catch (e) {}
    return null;
  }
  function cacheState(state) {
    try { lsSet(STATE_CACHE_KEY, JSON.stringify(state)); } catch (e) {}
  }
  function fetchState(token) {
    var url = "/api/state?deviceId=" + encodeURIComponent(getDeviceId());
    var headers = { Accept: "application/json" };
    var t = token || manageToken();
    if (t) headers.Authorization = "Bearer " + t;
    return fetch(url, { headers: headers }).then(function (r) {
      if (!r.ok) throw new Error("state " + r.status);
      return r.json();
    }).then(function (state) {
      cacheState(state);
      return state;
    });
  }
  function postJson(path, body) {
    return fetch(path, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(body || {})
    }).then(function (r) {
      return r.json().then(function (data) {
        if (!r.ok) {
          var err = new Error(data && data.error ? data.error : "request failed");
          err.status = r.status;
          err.data = data;
          throw err;
        }
        return data;
      });
    });
  }
  function submitVote(games, attendance, name) {
    var body = { deviceId: getDeviceId(), games: games, attendance: attendance };
    if (typeof name === "string") body.name = name;
    var t = manageToken();
    if (t) body.token = t;
    return postJson("/api/vote", body);
  }
  function submitRequest(req) {
    return postJson("/api/request", req);
  }
  function manageCall(action, body, token) {
    var payload = Object.assign({ action: action }, body || {});
    if (token) payload.token = token;
    return postJson("/api/manage", payload);
  }
  function getManageWeeks(token) {
    // Past-week results are public unless results are admin-only; the
    // token is optional and only sent when the caller has one.
    var headers = { Accept: "application/json" };
    if (token) headers.Authorization = "Bearer " + token;
    return fetch("/api/manage?weeks=1", {
      headers: headers
    }).then(function (r) {
      return r.json().then(function (data) {
        if (!r.ok) throw new Error(data && data.error ? data.error : "request failed");
        return data;
      });
    });
  }
  function isVotingOpen(state) {
    if (!state) return true;
    if (typeof state.votingOpen === "boolean") return state.votingOpen;
    return true;
  }

  /* ---------- Store links & cross-platform ----------
     A game can carry several store links (Steam, Meta Quest, PlayStation,
     ...). Only real links are ever shown — never guessed. A game is
     cross-platform only when its links cover 2+ distinct known stores;
     one store means one link and no cross-platform claim. */
  function storeKeyForUrl(u) {
    var m = (u || "").match(/^https?:\/\/([^/]+)/i);
    var h = m ? m[1].toLowerCase() : "";
    if (h.indexOf("steampowered.com") !== -1) return "steam";
    if (h === "meta.com" || h.slice(-9) === ".meta.com") return "meta";
    if (h.indexOf("playstation.com") !== -1) return "playstation";
    return "other";
  }
  function storeLabelForKey(k) {
    if (k === "steam") return "Steam";
    if (k === "meta") return "Meta Quest";
    if (k === "playstation") return "PlayStation";
    return "Store";
  }
  // Distinct known store names covered by a links array (ignores "other").
  function distinctStoreNames(links) {
    var seen = {};
    var out = [];
    (links || []).forEach(function (l) {
      var k = storeKeyForUrl(l.url);
      if (k === "other" || seen[k]) return;
      seen[k] = true;
      out.push(l.label || storeLabelForKey(k));
    });
    return out;
  }
  function isCrossPlatform(links) {
    return distinctStoreNames(links).length >= 2;
  }
  // All store links for a request: the stored links array, or the legacy
  // single link labelled by store.
  function requestLinks(r) {
    var links = ((r && r.links) || []).filter(function (l) { return l && l.url; }).map(function (l) {
      return { label: l.label || storeLabelForKey(storeKeyForUrl(l.url)), url: l.url };
    });
    if (!links.length && r && r.link) {
      links = [{ label: storeLabelForKey(storeKeyForUrl(r.link)), url: r.link }];
    }
    return links;
  }

  /* ---------- Store search + game media (Steam / Meta Horizon) ---------- */
  function searchStores(q) {
    return fetch("/api/search?q=" + encodeURIComponent(q), {
      headers: { Accept: "application/json" }
    }).then(function (r) {
      return r.json().then(function (data) {
        if (!r.ok) throw new Error(data && data.error ? data.error : "search failed");
        return data;
      });
    });
  }
  // Cover image + trailer for one poll game, cached server-side.
  // game: { line, links }; resolves to { found, image, trailer, ... }.
  // The "Other (comment below)" option is text-only — never fetch store
  // media for it ("Other" alone matches real Steam games).
  function isOtherOption(line) {
    var t = (line || "")
      .replace(/\(.*?\)/g, " ")
      .replace(/[\p{Extended_Pictographic}\uFE0F]/gu, " ")
      .replace(/\s+/g, " ")
      .trim()
      .toLowerCase();
    return t === "other";
  }
  function fetchMedia(game) {
    if (isOtherOption(game.line)) return Promise.resolve({ found: false, line: game.line || "" });
    var steamAppId = null;
    (game.links || []).forEach(function (l) {
      var m = (l.url || "").match(/store\.steampowered\.com\/app\/(\d+)/);
      if (m) steamAppId = m[1];
    });
    var url = "/api/media?line=" + encodeURIComponent(game.line || "");
    if (steamAppId) url += "&steam=" + steamAppId;
    return fetch(url, { headers: { Accept: "application/json" } }).then(function (r) {
      if (!r.ok) throw new Error("media " + r.status);
      return r.json();
    });
  }

  /* ---------- Store-page links ----------
     Plain target="_blank" links do nothing in some in-app browsers
     (a WKWebView with no new-window handler swallows the tap: no
     navigation, no error, no feedback — exactly what Ben reported
     for the cover image). So store-page links go through openStorePage:
     try a new tab first; if the browser gives nothing back, navigate
     this tab instead, so the tap always goes somewhere. */
  function storePageLabel(url) {
    var u = url || "";
    if (/meta\.com/i.test(u)) return "Meta Horizon page";
    if (/store\.playstation\.com/i.test(u)) return "PlayStation Store page";
    return "Steam page";
  }
  function openStorePage(url) {
    var w = null;
    try { w = window.open(url, "_blank", "noopener"); } catch (e) { w = null; }
    if (!w) window.location.href = url;
  }
  function bindStoreLink(a, url) {
    a.addEventListener("click", function (ev) {
      ev.preventDefault();
      openStorePage(url);
    });
  }

  /* ---------- Toast + clipboard ---------- */
  var toastEl = null;
  var toastTimer = null;
  function toast(msg) {
    if (!toastEl) toastEl = document.getElementById("toast");
    if (!toastEl) return;
    toastEl.textContent = msg;
    toastEl.classList.add("show");
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toastEl.classList.remove("show"); }, 1800);
  }
  function copyText(text, btn) {
    function done() {
      toast("Copied: " + text);
      if (btn) {
        var old = btn.textContent;
        btn.textContent = "Copied ✓";
        btn.classList.add("copied");
        setTimeout(function () { btn.textContent = old; btn.classList.remove("copied"); }, 1400);
      }
    }
    function fallback() {
      var ta = document.createElement("textarea");
      ta.value = text;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      try { document.execCommand("copy"); done(); }
      catch (e) { toast("Copy didn't work — long-press the text instead"); }
      document.body.removeChild(ta);
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done, fallback);
    } else { fallback(); }
  }

  /* ---------- Shared bits ---------- */
  function emojiOf(line) {
    var m = (line || "").match(/(\p{Extended_Pictographic}(?:\uFE0F)?)\s*$/u);
    return m ? m[1] : "🎲";
  }
  function nameOf(line) {
    return (line || "").replace(/(\p{Extended_Pictographic}(?:\uFE0F)?)\s*$/u, "").trim() || line;
  }
  function setSessionDate() {
    var info = nextSundayInfo();
    document.querySelectorAll("[data-session-date]").forEach(function (el) {
      el.textContent = "Sunday " + info.dateStr;
    });
    document.querySelectorAll("[data-poll2-question]").forEach(function (el) {
      el.textContent = poll2Question();
    });
  }
  function renderNav(active) {
    var nav = document.getElementById("site-nav");
    if (!nav) return;
    var pages = [
      { href: "index.html", label: "🗳️ Vote", key: "vote" },
      { href: "games.html", label: "🎮 Games", key: "games" },
      { href: "fallback.html", label: "💬 WhatsApp fallback", key: "fallback" },
      { href: "manage.html", label: "⚙️ Manage", key: "manage" }
    ];
    pages.forEach(function (p) {
      var a = document.createElement("a");
      a.href = p.href;
      a.textContent = p.label;
      if (p.key === active) { a.className = "active"; a.setAttribute("aria-current", "page"); }
      nav.appendChild(a);
    });
  }

  /* ---------- Game cards (expandable, with store links) ---------- */
  function renderCards(container, games) {
    if (!container) return;
    var openCard = 0;
    function render() {
      container.innerHTML = "";
      games.forEach(function (g, i) {
        if (!g.line) return;
        var card = document.createElement("div");
        card.className = "game-card" + (openCard === i ? " open" : "");
        var head = document.createElement("button");
        head.type = "button";
        head.className = "game-card-head";
        head.setAttribute("aria-expanded", openCard === i ? "true" : "false");
        var em = document.createElement("span");
        em.className = "game-emoji";
        em.textContent = emojiOf(g.line);
        em.setAttribute("aria-hidden", "true");
        var nm = document.createElement("span");
        nm.className = "game-name";
        nm.textContent = nameOf(g.line);
        var tg = document.createElement("span");
        tg.className = "game-tag";
        tg.textContent = g.tag || "";
        nm.appendChild(tg);
        var ch = document.createElement("span");
        ch.className = "game-chevron";
        ch.textContent = "▾";
        ch.setAttribute("aria-hidden", "true");
        head.appendChild(em);
        head.appendChild(nm);
        head.appendChild(ch);
        head.addEventListener("click", function () {
          openCard = openCard === i ? -1 : i;
          render();
        });
        var det = document.createElement("div");
        det.className = "game-details";
        var p = document.createElement("p");
        p.textContent = g.blurb || "";
        det.appendChild(p);
        var stores = distinctStoreNames(g.links || []);
        if (stores.length > 1) {
          var cross = document.createElement("p");
          cross.className = "game-cross";
          cross.textContent = "🌐 Cross-platform — " + stores.join(" · ");
          det.appendChild(cross);
        }
        (g.links || []).forEach(function (l) {
          if (!l.url) return;
          var wrap = det.querySelector(".game-links");
          if (!wrap) {
            wrap = document.createElement("div");
            wrap.className = "game-links";
            det.appendChild(wrap);
          }
          var a = document.createElement("a");
          a.href = l.url;
          a.target = "_blank";
          a.rel = "noopener";
          a.textContent = (l.label || "Store") + " ↗";
          wrap.appendChild(a);
        });
        card.appendChild(head);
        card.appendChild(det);
        container.appendChild(card);
      });
    }
    render();
  }

  /* ---------- Shared results bars ---------- */
  function renderResultsBars(container, results, myVote) {
    if (!container) return;
    container.innerHTML = "";
    if (!results) return;
    var voters = results.voters || 0;
    function barRow(label, count, names, anonymous) {
      var row = document.createElement("div");
      row.className = "result-bar-row";
      var top = document.createElement("div");
      top.className = "result-bar-top";
      var lab = document.createElement("span");
      lab.textContent = label;
      var cnt = document.createElement("span");
      cnt.className = "result-bar-count";
      cnt.textContent = count + (count === 1 ? " vote" : " votes");
      top.appendChild(lab);
      top.appendChild(cnt);
      var track = document.createElement("div");
      track.className = "result-bar-track";
      var fill = document.createElement("div");
      fill.className = "result-bar-fill";
      fill.style.width = (voters ? Math.round((count / voters) * 100) : 0) + "%";
      track.appendChild(fill);
      row.appendChild(top);
      row.appendChild(track);
      // Who picked this: only names voters actually chose. The line only
      // shows when at least one voter gave a name; anonymous voters are
      // shown as "Anonymous" alongside, never with a made-up name.
      var list = names || [];
      if (list.length || anonymous > 0) {
        var unique = [];
        list.forEach(function (n) { if (unique.indexOf(n) === -1) unique.push(n); });
        var text = unique.join(" · ");
        if (anonymous > 0) {
          if (text) text += " · ";
          text += "Anonymous" + (anonymous > 1 ? " ×" + anonymous : "");
        }
        var nm = document.createElement("div");
        nm.className = "result-names";
        nm.textContent = text;
        row.appendChild(nm);
      }
      return row;
    }
    var gamesTitle = document.createElement("div");
    gamesTitle.className = "result-bar-group-title";
    gamesTitle.textContent = "🎮 What VR game?";
    container.appendChild(gamesTitle);
    (results.games || []).forEach(function (g) {
      container.appendChild(barRow(g.line, g.count, g.names, g.anonymous));
    });
    var attTitle = document.createElement("div");
    attTitle.className = "result-bar-group-title";
    attTitle.textContent = "🎯 Playing Sunday?";
    container.appendChild(attTitle);
    ATTENDANCE.forEach(function (a) {
      container.appendChild(barRow(a, (results.attendance || {})[a] || 0, (results.attendanceNames || {})[a], (results.attendanceAnonymous || {})[a]));
    });
    var summary = document.createElement("p");
    summary.className = "result-summary";
    summary.textContent = voters
      ? results.summary + " · " + voters + (voters === 1 ? " voter" : " voters") + " so far"
      : "No votes yet — be the first.";
    container.appendChild(summary);
    if (myVote) {
      var mine = document.createElement("p");
      mine.className = "result-mine";
      mine.textContent = "Your vote: " + myVote.games.join(", ") + " · " + myVote.attendance;
      container.appendChild(mine);
    }
  }

  window.VRPoll = {
    DEFAULT_GAMES: DEFAULT_GAMES,
    ATTENDANCE: ATTENDANCE,
    POLL1_QUESTION: POLL1_QUESTION,
    nextSundayInfo: nextSundayInfo,
    poll2Question: poll2Question,
    cloneGames: cloneGames,
    getDeviceId: getDeviceId,
    cachedState: cachedState,
    fetchState: fetchState,
    submitVote: submitVote,
    submitRequest: submitRequest,
    manageCall: manageCall,
    getManageWeeks: getManageWeeks,
    manageToken: manageToken,
    searchStores: searchStores,
    fetchMedia: fetchMedia,
    storePageLabel: storePageLabel,
    openStorePage: openStorePage,
    bindStoreLink: bindStoreLink,
    storeKeyForUrl: storeKeyForUrl,
    storeLabelForKey: storeLabelForKey,
    distinctStoreNames: distinctStoreNames,
    isCrossPlatform: isCrossPlatform,
    requestLinks: requestLinks,
    isVotingOpen: isVotingOpen,
    toast: toast,
    copyText: copyText,
    emojiOf: emojiOf,
    nameOf: nameOf,
    setSessionDate: setSessionDate,
    renderNav: renderNav,
    renderCards: renderCards,
    renderResultsBars: renderResultsBars
  };
})();
