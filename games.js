/* Sunday VR Poll — shared data and helpers.
   Loaded by every page. Games and requests are stored in localStorage,
   so edits on the Manage page show up on the Vote, Games and Fallback
   pages on the same device/browser. There is no backend: nothing here
   is shared across different people's phones. */
(function () {
  "use strict";

  var GAMES_KEY = "vrpoll.games.v1";
  var REQUESTS_KEY = "vrpoll.requests.v1";
  var VOTE_KEY = "vrpoll.vote.v1";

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

  /* ---------- Storage ---------- */
  /* localStorage with an in-memory fallback, so the pages still work
     in-session where localStorage is unavailable (private mode, file://). */
  var memStore = {};
  function lsGet(key) {
    try { return localStorage.getItem(key); } catch (e) { return key in memStore ? memStore[key] : null; }
  }
  function lsSet(key, value) {
    try { localStorage.setItem(key, value); } catch (e) { memStore[key] = value; }
  }
  function lsRemove(key) {
    try { localStorage.removeItem(key); } catch (e) { delete memStore[key]; }
  }
  function cloneGames(list) {
    return list.map(function (g) {
      return {
        line: g.line || "",
        tag: g.tag || "",
        blurb: g.blurb || "",
        links: (g.links || []).map(function (l) { return { label: l.label || "", url: l.url || "" }; })
      };
    });
  }
  function loadGames() {
    try {
      var raw = lsGet(GAMES_KEY);
      if (!raw) return cloneGames(DEFAULT_GAMES);
      var parsed = JSON.parse(raw);
      if (!Array.isArray(parsed) || !parsed.length) return cloneGames(DEFAULT_GAMES);
      return cloneGames(parsed);
    } catch (e) { return cloneGames(DEFAULT_GAMES); }
  }
  function saveGames(games) {
    lsSet(GAMES_KEY, JSON.stringify(cloneGames(games)));
  }
  function resetGames() {
    var games = cloneGames(DEFAULT_GAMES);
    saveGames(games);
    return games;
  }
  function loadRequests() {
    try {
      var parsed = JSON.parse(lsGet(REQUESTS_KEY) || "[]");
      return Array.isArray(parsed) ? parsed : [];
    } catch (e) { return []; }
  }
  function saveRequests(reqs) {
    lsSet(REQUESTS_KEY, JSON.stringify(reqs));
  }
  function loadVote() {
    try {
      var parsed = JSON.parse(lsGet(VOTE_KEY) || "null");
      if (parsed && Array.isArray(parsed.games) && typeof parsed.attendance === "string") return parsed;
    } catch (e) {}
    return null;
  }
  function saveVote(vote) {
    lsSet(VOTE_KEY, JSON.stringify(vote));
  }
  function clearVote() {
    lsRemove(VOTE_KEY);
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

  window.VRPoll = {
    DEFAULT_GAMES: DEFAULT_GAMES,
    ATTENDANCE: ATTENDANCE,
    POLL1_QUESTION: POLL1_QUESTION,
    nextSundayInfo: nextSundayInfo,
    poll2Question: poll2Question,
    loadGames: loadGames,
    saveGames: saveGames,
    resetGames: resetGames,
    cloneGames: cloneGames,
    loadRequests: loadRequests,
    saveRequests: saveRequests,
    loadVote: loadVote,
    saveVote: saveVote,
    clearVote: clearVote,
    toast: toast,
    copyText: copyText,
    emojiOf: emojiOf,
    nameOf: nameOf,
    setSessionDate: setSessionDate,
    renderNav: renderNav,
    renderCards: renderCards
  };
})();
