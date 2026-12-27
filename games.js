/* Sunday VR Poll — shared data and helpers.
   Loaded by every page. The shared truth lives in the Vercel Blob store
   behind /api/state (see api/ and lib/state.js); localStorage is only a
   cache and a home for this device's random voter id. Pages must fetch
   shared state on load and say so plainly if it cannot be reached. */
(function () {
  "use strict";

  var DEVICE_KEY = "vrpoll.device.v1";
  var STATE_CACHE_KEY = "vrpoll.state.cache.v1";
  // Anonymous voter ID (Ben, 5 Dec 2026): the raw code of the most
  // recent anonymous vote cast in this browser. One slot only — a
  // voter with codes for two different weeks keeps the other in the
  // file they downloaded, and can type it into the retrieve box.
  var ANON_KEY = "vrpoll.anon.v1";
  // Remembered voter name (Ben, 12 Dec 2026): prefilled next time so
  // voting anonymously is a choice, not just the default.
  var NAME_KEY = "vrpoll.name.v1";
  // Remembered email notification preferences (Ben, 13 Dec 2026):
  // this device only, to prefill the optional email field. The
  // server copy is what actually sends; deleting the vote clears both.
  var EMAIL_KEY = "vrpoll.email-notifications.v1";
  // Dreamport shared account (27 Dec 2026): { token, name } only, in
  // this browser only. The token is a Dreamport credential; it is
  // never sent to the poll vote API or stored server-side here.
  var DREAMPORT_KEY = "vrpoll.dreamport.v1";
  var DREAMPORT_ORIGIN = "https://dreamport.benjob.me";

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
      line: "Other 💬",
      tag: "Your call",
      blurb: "Something else entirely? Type your suggestion below — it shows in the results with your vote.",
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
  // "2026-11-29" -> "2026-12-06": the Sunday key of the week after
  // the given one. The early-voting page uses it to ask /api/state
  // for next week's poll.
  function nextWeekKeyFrom(weekKey) {
    var parts = String(weekKey || "").split("-");
    if (parts.length !== 3) return null;
    var d = new Date(Date.UTC(+parts[0], +parts[1] - 1, +parts[2] + 7));
    if (isNaN(d.getTime())) return null;
    var mm = String(d.getUTCMonth() + 1);
    var dd = String(d.getUTCDate());
    return d.getUTCFullYear() + "-" + (mm.length < 2 ? "0" + mm : mm) + "-" + (dd.length < 2 ? "0" + dd : dd);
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
  // Anonymous voter ID (Ben, 5 Dec 2026): the raw code is kept only
  // in this browser — the server stores just its hash, so losing the
  // code here means the vote can only be changed from this browser
  // (via the device id) or with the saved file.
  function getAnonToken() { return lsGet(ANON_KEY) || ""; }
  function setAnonToken(token) {
    if (token) lsSet(ANON_KEY, token);
  }
  function clearAnonToken() {
    try { localStorage.removeItem(ANON_KEY); } catch (e) { delete memStore[ANON_KEY]; }
  }
  function getRememberedName() { return (lsGet(NAME_KEY) || "").trim(); }
  function setRememberedName(name) {
    name = (name || "").trim();
    if (name) lsSet(NAME_KEY, name);
  }
  function clearRememberedName() {
    try { localStorage.removeItem(NAME_KEY); } catch (e) { delete memStore[NAME_KEY]; }
  }
  function getRememberedEmailNotifications() {
    try {
      var parsed = JSON.parse(lsGet(EMAIL_KEY) || "null");
      if (parsed && typeof parsed.email === "string") return parsed;
    } catch (e) {}
    return null;
  }
  function setRememberedEmailNotifications(value) {
    if (value && value.email) lsSet(EMAIL_KEY, JSON.stringify(value));
    else {
      try { localStorage.removeItem(EMAIL_KEY); } catch (e) { delete memStore[EMAIL_KEY]; }
    }
  }
  // Dreamport account in this browser: { token, name } or null.
  // Anything else stored under the key is ignored, and only those
  // two fields are ever written back.
  function getDreamportAccount() {
    try {
      var parsed = JSON.parse(lsGet(DREAMPORT_KEY) || "null");
      if (parsed && typeof parsed.token === "string" && parsed.token &&
          typeof parsed.name === "string" && parsed.name.trim()) {
        return { token: parsed.token, name: parsed.name.trim().slice(0, 80) };
      }
    } catch (e) {}
    return null;
  }
  function setDreamportAccount(account) {
    if (account && typeof account.token === "string" && account.token &&
        typeof account.name === "string" && account.name.trim()) {
      lsSet(DREAMPORT_KEY, JSON.stringify({
        token: account.token,
        name: account.name.trim().slice(0, 80)
      }));
    }
  }
  function clearDreamportAccount() {
    try { localStorage.removeItem(DREAMPORT_KEY); } catch (e) { delete memStore[DREAMPORT_KEY]; }
  }
  function cloneGames(list) {
    return (list || []).map(function (g) {
      var out = {
        line: g.line || "",
        tag: g.tag || "",
        blurb: g.blurb || "",
        links: (g.links || []).map(function (l) { return { label: l.label || "", url: l.url || "" }; }),
        platforms: cleanPlatforms(g.platforms)
      };
      if (g.variant === "dreamport") {
        out.variant = "dreamport";
        if (g.dreamportId) out.dreamportId = String(g.dreamportId);
      }
      return out;
    });
  }
  // Dreamport variant poll entry (27 Dec 2026): added from the Games
  // tab / Manage as the Dreamport way to play, separate from the
  // normal entry. Recognised by its variant field, or by the
  // "via Dreamport" line for entries added before the field existed.
  function isDreamportVariant(g) {
    if (!g) return false;
    if (g.variant === "dreamport") return true;
    return /\bvia dreamport\b/i.test(String(g.line || ""));
  }
  function dreamportVariantLine(name) {
    return String(name || "").trim() + " via Dreamport 🌌";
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
  function fetchState(token, week, anonToken, name) {
    var url = "/api/state?deviceId=" + encodeURIComponent(getDeviceId());
    // Remembered name flags your pre-owner-hash requests as yours.
    var remembered = getRememberedName();
    if (remembered) url += "&requesterName=" + encodeURIComponent(remembered);
    if (week) url += "&week=" + encodeURIComponent(week);
    // Anonymous voter ID (Ben, 5 Dec 2026): an explicit code (the
    // retrieve box) wins, otherwise the code saved in this browser
    // — sending it lets the server return that anonymous vote as
    // myVote even when this browser's device id has never voted. A
    // code for another week simply matches nothing; it is harmless.
    var at = anonToken || getAnonToken();
    if (at) url += "&anonToken=" + encodeURIComponent(at);
    // Name-vote retrieval (Ben, 6 Dec 2026): asking for a name lets
    // the server return that name's vote as namedVote, even when it
    // was cast from another browser.
    if (name) url += "&name=" + encodeURIComponent(name);
    var headers = { Accept: "application/json" };
    var t = token || manageToken();
    if (t) headers.Authorization = "Bearer " + t;
    return fetch(url, { headers: headers }).then(function (r) {
      if (!r.ok) throw new Error("state " + r.status);
      return r.json();
    }).then(function (state) {
      // Only the current week's state is cached: a next-week state
      // cached under the same key would be served as this week's
      // poll by the offline fallback on the main vote page. A named
      // lookup is never cached either — it carries that name's vote,
      // which must not be served as this browser's state.
      if (!week && !name) cacheState(state);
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
  function submitVote(games, attendance, name, opts) {
    var body = { deviceId: getDeviceId(), games: games, attendance: attendance };
    if (typeof name === "string") body.name = name;
    // Anonymous voter ID (Ben, 5 Dec 2026): send the saved code with
    // the vote, so it adopts the anonymous vote that code belongs to
    // instead of starting a second one — including when the voter now
    // adds a name to a vote they cast anonymously (the adopted vote
    // becomes the named vote, and the code is spent). A vote with no
    // saved code is adopted by name instead, as before.
    var savedAnon = getAnonToken();
    if (savedAnon) body.anonToken = savedAnon;
    // The "Other" suggestion typed on the vote page (Ben, 29 Nov 2026),
    // plus whether to also file it as a game request for next week.
    if (opts && typeof opts.otherSuggestion === "string") body.otherSuggestion = opts.otherSuggestion;
    if (opts && opts.requestOther === true) body.requestOther = true;
    // Dreamport picks (27 Dec 2026): [{ line, id, name }], each a
    // separate option counted apart from the normal game. Picks only; the
    // Dreamport account token never goes to the vote API.
    if (opts && Array.isArray(opts.dreamport)) body.dreamport = opts.dreamport;
    if (opts && opts.emailNotifications) body.emailNotifications = opts.emailNotifications;
    // Early voting (Ben, 29 Nov 2026): the Sunday key the vote
    // belongs to — the current week by default, next week's key from
    // the separate next-week page. The server only accepts those two.
    if (opts && typeof opts.week === "string" && opts.week) body.week = opts.week;
    var t = manageToken();
    if (t) body.token = t;
    return postJson("/api/vote", body).then(function (data) {
      // A freshly issued anonymous voter ID (Ben, 5 Dec 2026): keep
      // the raw code in this browser so the vote can be changed from
      // here, and so the code panel can show it. The server returns
      // it only this once.
      if (!name && data && data.anonToken) setAnonToken(data.anonToken);
      return data;
    });
  }
  // Delete my own vote (Ben, 12 Dec 2026). Ownership is the same
  // credential the vote flow uses: device id, the name on a named
  // vote, or the anonymous voter ID code. The code is only sent for
  // an anonymous vote — a stale code from another vote must never
  // identify (and delete) that other vote instead.
  function deleteVote(name, opts) {
    var body = { action: "delete", deviceId: getDeviceId() };
    if (typeof name === "string" && name) body.name = name;
    if (opts && opts.anonymous) {
      var savedAnon = getAnonToken();
      if (savedAnon) body.anonToken = savedAnon;
    }
    if (opts && typeof opts.week === "string" && opts.week) body.week = opts.week;
    var t = manageToken();
    if (t) body.token = t;
    return postJson("/api/vote", body);
  }
  // Edit my email (Ben, 13 Dec 2026): change the notification address
  // without re-voting. Ownership is device / name / anonymous code,
  // exactly like deleteVote.
  function updateEmail(name, emailNotifications, opts) {
    var body = { action: "update-email", deviceId: getDeviceId(), emailNotifications: emailNotifications };
    if (typeof name === "string" && name) body.name = name;
    var savedAnon = getAnonToken();
    if (savedAnon && !name) body.anonToken = savedAnon;
    if (opts && typeof opts.week === "string" && opts.week) body.week = opts.week;
    var t = manageToken();
    if (t) body.token = t;
    return postJson("/api/vote", body);
  }
  function submitRequest(req) {
    var body = Object.assign({}, req, { deviceId: getDeviceId() });
    return postJson("/api/request", body);
  }
  // Cancel your own still-pending game request (Ben, 27 Dec 2026).
  // The server only allows the device that made the request.
  function cancelRequest(id) {
    return postJson("/api/request", { action: "cancel", id: id, deviceId: getDeviceId(), name: getRememberedName() });
  }
  // Edit your own still-pending game request (Ben, 27 Dec 2026).
  // Same ownership rule as cancel; the server checks it again.
  function editRequest(id, req) {
    return postJson("/api/request", { action: "edit", id: id, deviceId: getDeviceId(), ownerName: getRememberedName(), request: req });
  }
  // Per-voter owned games: add a game you own (name + optional store
  // links — one game can carry several, e.g. Steam + Meta) or remove
  // / edit one you added. Adding a game already on your list merges
  // the new link(s) into it instead of erroring. Removal and edit
  // are enforced server-side: only the device that added it, or an
  // admin, can change it.
  function ownedLinksArg(link) {
    if (Array.isArray(link)) return link.filter(function (u) { return typeof u === "string" && u.trim(); }).map(function (u) { return u.trim(); });
    return link ? [String(link)] : [];
  }
  function submitOwnedGame(voter, name, link) {
    var links = ownedLinksArg(link);
    var body = {
      action: "add",
      voter: voter,
      name: name,
      link: links[0] || "",
      links: links,
      deviceId: getDeviceId()
    };
    // Benjamin Job's list is passcode-gated (Ben, 29 Nov 2026): send
    // the Manage token when this browser has one, so an unlocked
    // admin can add to his list. Without it the server refuses.
    var t = manageToken();
    if (t) body.token = t;
    return postJson("/api/owned-games", body);
  }
  function editOwnedGame(voter, name, link) {
    var links = ownedLinksArg(link);
    var body = { action: "edit", voter: voter, name: name, link: links[0] || "", links: links, deviceId: getDeviceId() };
    var t = manageToken();
    if (t) body.token = t;
    return postJson("/api/owned-games", body);
  }
  function removeOwnedGame(voter, name) {
    var body = { action: "remove", voter: voter, name: name, deviceId: getDeviceId() };
    var t = manageToken();
    if (t) body.token = t;
    return postJson("/api/owned-games", body);
  }
  /* ---------- Steam account linking ----------
     One free Steam Web API key covers the whole site (STEAM_API_KEY
     env var) — until Ben adds it, /api/steam answers
     steam-not-configured and the games page says so. Sign-in is Steam
     OpenID: the user logs in on steamcommunity.com itself, so this
     site never sees a Steam password. Meta has no public library API,
     so there is no Meta linking. */
  function steamStatus() {
    return fetch("/api/steam?action=status", {
      headers: { Accept: "application/json" }
    }).then(function (r) {
      return r.json().then(function (data) {
        if (!r.ok) throw new Error(data && data.error ? data.error : "steam failed");
        return data;
      });
    });
  }
  function steamLogin(voter) {
    window.location.href = "/api/steam?action=login&voter=" + encodeURIComponent(voter) +
      "&deviceId=" + encodeURIComponent(getDeviceId());
  }
  function steamLinkManual(voter, steamInput) {
    var body = {
      action: "link", voter: voter, steamInput: steamInput, deviceId: getDeviceId()
    };
    // Linking imports the library into the voter's owned games, so
    // Benjamin Job's list needs the Manage token here too (Ben,
    // 29 Nov 2026) — same gate as the import.
    var t = manageToken();
    if (t) body.token = t;
    return postJson("/api/steam", body);
  }
  function steamImport(voter) {
    var body = { action: "import", voter: voter, deviceId: getDeviceId() };
    var t = manageToken();
    if (t) body.token = t;
    return postJson("/api/steam", body);
  }
  function steamUnlink(voter) {
    var body = { action: "unlink", voter: voter, deviceId: getDeviceId() };
    var t = manageToken();
    if (t) body.token = t;
    return postJson("/api/steam", body);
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
  /* ---------- Platform flags (no link required) ----------
     A game can be flagged as being on a platform without any store
     URL (Ben, 29 Nov 2026) — e.g. an approved request that only has a
     Steam link, but is also on Meta Quest. `platforms` is a list of
     store keys, distinct from `links` (real URLs). A flag never
     invents a URL: a flagged platform with no link is shown as a
     plain badge, never as a clickable store link. Cross-platform
     status counts the union of linked stores and flags. */
  var PLATFORM_KEYS = ["steam", "meta", "playstation"];
  function cleanPlatforms(list) {
    var out = [];
    (list || []).forEach(function (p) {
      if (typeof p !== "string") return;
      var k = p.trim().toLowerCase();
      if (PLATFORM_KEYS.indexOf(k) !== -1 && out.indexOf(k) === -1) out.push(k);
    });
    return out;
  }
  // All distinct known stores a game is on: linked stores + flags.
  function platformKeysForGame(game) {
    var keys = {};
    ((game && game.links) || []).forEach(function (l) {
      var k = storeKeyForUrl(l.url);
      if (k !== "other") keys[k] = true;
    });
    cleanPlatforms(game && game.platforms).forEach(function (k) { keys[k] = true; });
    return PLATFORM_KEYS.filter(function (k) { return keys[k]; });
  }
  function platformNamesForGame(game) {
    return platformKeysForGame(game).map(function (k) { return storeLabelForKey(k); });
  }
  // Flagged platforms that have NO link — shown as plain badges.
  function unlinkedPlatformKeysForGame(game) {
    var linked = {};
    ((game && game.links) || []).forEach(function (l) {
      var k = storeKeyForUrl(l.url);
      if (k !== "other") linked[k] = true;
    });
    return cleanPlatforms(game && game.platforms).filter(function (k) { return !linked[k]; });
  }
  function isCrossPlatformGame(game) {
    return platformKeysForGame(game).length >= 2;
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
  // Resolve one pasted store link to the game's real name, from the
  // store itself (Steam app-details, or the Meta store page title).
  // Used to auto-fill the game name in the owned-games form. This
  // only ever fills the NAME — it never adds a link: a Steam link is
  // only added when the voter taps "Add Steam link" on a suggestion.
  function resolveStoreLink(link) {
    return fetch("/api/resolve?link=" + encodeURIComponent(link), {
      headers: { Accept: "application/json" }
    }).then(function (r) {
      return r.json().then(function (data) {
        if (!r.ok) throw new Error(data && data.error ? data.error : "resolve failed");
        return data;
      });
    });
  }
  // Cover image + trailer for one poll game, cached server-side.
  // game: { line, links }; resolves to { found, image, trailer, ... }.
// The "Other" poll option is text-only — never fetch store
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
  // Benjamin Job's owned-games list is passcode-gated (Ben, 29 Nov
  // 2026): mutations to it need the Manage unlock token. Every other
  // voter's list keeps the name-picker + device gate.
  function isProtectedVoter(name) {
    return String(name || "").trim().toLowerCase() === "benjamin job";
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

  /* ---------- Suggestion details (shared) ----------
     The 54 suggested games live in suggestions.js (global
     SUGGESTIONS), loaded before this file on the pages that need
     it. These helpers let the vote pages look a game up the same
     way the games page does. Guarded: on a page without
     suggestions.js they return null / [] instead of throwing. */
  function suggNormName(name) {
    var t = String(name || "").toLowerCase().replace(/\([^)]*\)/g, " ");
    t = t.replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
    var words = t.split(" ").filter(Boolean);
    while (words.length > 1 && (words[words.length - 1] === "vr" || words[words.length - 1] === "3d")) words.pop();
    return words.join(" ");
  }
  function suggAppIdFromLinks(links) {
    var id = null;
    (links || []).forEach(function (l) {
      if (id) return;
      var m = String((l && l.url) || "").match(/store\.steampowered\.com\/app\/(\d+)/);
      if (m) id = m[1];
    });
    return id;
  }
  function findSuggestion(name, links) {
    if (typeof SUGGESTIONS === "undefined" || !Array.isArray(SUGGESTIONS)) return null;
    var appId = suggAppIdFromLinks(links);
    var want = suggNormName(name);
    var low = String(name || "").toLowerCase();
    var found = null;
    SUGGESTIONS.forEach(function (s) {
      if (found) return;
      if (appId && (s.links || []).some(function (l) { return String(l.url || "").indexOf("/app/" + appId) !== -1; })) { found = s; return; }
      if (suggNormName(s.name) === want) { found = s; return; }
      if ((s.pollKeys || []).some(function (k) { return low.indexOf(k) !== -1; }) &&
          !(s.pollExclude || []).some(function (x) { return low.indexOf(x) !== -1; })) found = s;
    });
    return found;
  }
  /* Multiplayer only (Ben, 27 Dec 2026): Suggested, Other search
     and the Manage picker only offer multiplayer games. The normal
     suggestions are multiplayer VR; Dreamport suggestions are
     multiplayer games played in VR via Somnium. Single-player
     entries stay in suggestions.js for card details only. */
  function isMultiplayerSuggestion(sugg) {
    if (!sugg || sugg.singlePlayer) return false;
    if (sugg.maxPlayers === 1) return false;
    if (/single-player/i.test(sugg.tag || "")) return false;
    return true;
  }
  function isMultiplayerDreamport(entry) {
    if (!entry) return false;
    var m = String(entry.multiplayer || "").toLowerCase();
    if (m === "multiplayer" || m === "co-op" || m === "both") return true;
    if (m === "solo" || m === "single-player" || m === "single") return false;
    // Catalogue multiplayer is often "unknown": fall back to the
    // hand-checked suggestion for the same game. Unknown future
    // titles are not offered until classified multiplayer.
    var sugg = findSuggestion(entry.name,
      entry.steamAppId ? [{ url: "https://store.steampowered.com/app/" + entry.steamAppId + "/" }] : []);
    return isMultiplayerSuggestion(sugg);
  }
  function suggestionOwners(sugg, ownedGames) {
    if (!sugg) return [];
    var appId = suggAppIdFromLinks(sugg.links);
    var want = suggNormName(sugg.name);
    var owners = [];
    Object.keys(ownedGames || {}).forEach(function (voter) {
      var games = (ownedGames || {})[voter] || [];
      var has = games.some(function (g) {
        if (appId && g.link) {
          var m = String(g.link).match(/store\.steampowered\.com\/app\/(\d+)/);
          if (m && m[1] === appId) return true;
        }
        return suggNormName(g.name) === want;
      });
      if (has) owners.push(voter);
    });
    return owners;
  }
  function suggestionOwnershipText(owners, total) {
    if (!owners.length) return "None of us own this yet";
    var n = owners.length;
    return "Owned by " + n + " of " + total + (n === 1 ? " voter" : " voters") + " — " + owners.join(", ");
  }

  /* ---------- Dreamport (Somnium Space catalogue) ----------
     The catalogue comes through /api/state?dreamport=1 (Dreamport itself
     sends no CORS headers). The promise is cached for the page, so
     the vote panel and the game cards share one fetch; a failed
     fetch clears the cache so a later call can retry, and callers
     carry on without Dreamport either way. Resolves to the proxy
     body: { games: [{ id, name, steamAppId, multiplayer, kind,
     status }], source }. */
  var dreamportCataloguePromise = null;
  function fetchDreamportCatalogue() {
    if (!dreamportCataloguePromise) {
      dreamportCataloguePromise = fetch("/api/state?dreamport=1", {
        headers: { Accept: "application/json" }
      }).then(function (r) {
        if (!r.ok) throw new Error("dreamport-unavailable");
        return r.json();
      }).then(function (data) {
        if (!data || !Array.isArray(data.games)) throw new Error("dreamport-unavailable");
        return data;
      }).catch(function (err) {
        dreamportCataloguePromise = null;
        throw err;
      });
    }
    return dreamportCataloguePromise;
  }
  function dreamportGameUrl(id) {
    return DREAMPORT_ORIGIN + "/?game=" + encodeURIComponent(id || "") + "#games-section";
  }

/* Other game search (Ben, 27 Dec 2026): typing in the Other box
     searches every game we know about, not just free text: this
     week's poll options, the Dreamport catalogue (separate
     options), the suggested games, and live Steam results for
     anything else. Picking a poll/Dreamport result selects that
     option; picking a suggested/Steam result fills the Other box
     with its exact name. Free text still works as before.
     opts: { getGames, getDreamport, onSelect(result) } where
     result is { kind: poll|dreamport|suggested|steam, name, line?,
     entry? }; onSelect returns true when it handled the pick,
     otherwise the name is filled into the input. */

  /* Other duplicate warning (Ben, 27 Dec 2026): free text in Other
     should not duplicate a game already in the poll. Strong matches
     only (exact after normalising, one name containing the other, or
     a close typo), so a distinct sequel is warned about, not blocked. */
  function otherDuplicateMatch(text, games) {
    var q = suggNormName(String(text || "").replace(/\bvia dreamport\b/gi, " "));
    if (q.length < 4) return null;
    function edit(a,b){var dp=Array.from({length:b.length+1},function(_,i){return i;});for(var i=1;i<=a.length;i++){var prev=dp[0];dp[0]=i;for(var j=1;j<=b.length;j++){var t=dp[j];dp[j]=Math.min(dp[j]+1,dp[j-1]+1,prev+(a[i-1]===b[j-1]?0:1));prev=t;}}return dp[b.length];}
    var best=null;
    (games||[]).forEach(function(g){
      if(!g||isOtherOption(g.line))return;
      var name=nameOf(g.line).replace(/\bvia dreamport\b/gi," ").replace(/[\p{Extended_Pictographic}\uFE0F]/gu," ").replace(/\s+/g," ").trim();
      var n=suggNormName(name); if(!n)return;
      var score=0;
      if(q===n)score=100;
      else if(q.indexOf(n)!==-1)score=92;
      else if(n.indexOf(q)!==-1 && q.length>=Math.max(5,Math.ceil(n.length*0.6)))score=88;
      else if(Math.min(q.length,n.length)>=5){var ratio=1-edit(q,n)/Math.max(q.length,n.length);if(ratio>=0.8)score=Math.round(ratio*100);}
      if(score&&(!best||score>best.score))best={game:g,line:g.line,name:name,score:score,exact:score===100};
    });
    return best;
  }
  function attachGameSearch(input, opts) {
    if (!input || input.dataset.gameSearch) return;
    input.dataset.gameSearch = "1";
    opts = opts || {};
    /* Expandable suggestions (Ben, 27 Dec 2026): suggestions for
       the Other name sit behind a clear Show/Hide toggle instead
       of appearing unasked, so the box reads as "type your own
       name, suggestions are optional help". Typing opens them. */
    var expanded = false;
    var toggle = document.createElement("button");
    toggle.type = "button";
    toggle.className = "other-suggestions-toggle";
    toggle.setAttribute("aria-expanded", "false");
    var box = document.createElement("div");
    box.className = "other-search-results";
    box.id = "other-suggestions-" + Math.random().toString(36).slice(2, 8);
    box.setAttribute("role", "listbox");
    box.hidden = true;
    toggle.setAttribute("aria-controls", box.id);
    input.parentNode.insertBefore(toggle, input.nextSibling);
    input.parentNode.insertBefore(box, toggle.nextSibling);
    function syncToggle() {
      toggle.disabled = !!input.disabled;
      toggle.setAttribute("aria-expanded", expanded ? "true" : "false");
      toggle.textContent = input.disabled
        ? "💡 Suggestions for Other name (pick Other above first)"
        : expanded ? "Hide suggestions ▴"
        : "💡 Show suggestions for Other name (optional) ▾";
    }
    toggle.addEventListener("click", function () {
      expanded = !expanded;
      if (expanded) render(); else { box.hidden = true; syncToggle(); }
    });
    if (typeof MutationObserver !== "undefined") {
      new MutationObserver(syncToggle).observe(input, { attributes: true, attributeFilter: ["disabled"] });
    }
    syncToggle();
    var warn = document.createElement("div");
    warn.className = "other-duplicate-warning";
    warn.setAttribute("role", "alert");
    warn.hidden = true;
    input.parentNode.insertBefore(warn, box.nextSibling);
    function renderDuplicateWarning() {
      var dup = otherDuplicateMatch(input.value, (opts.getGames && opts.getGames()) || []);
      warn.innerHTML = "";
      if (!dup || input.disabled) { warn.hidden = true; return null; }
      var msg = document.createElement("span");
      msg.textContent = "⚠️ This looks like “" + dup.name + "”, already in this poll. Pick that option in the first question instead of using Other, so votes are not split.";
      var pick = document.createElement("button");
      pick.type = "button"; pick.className = "btn-ghost other-duplicate-pick";
      pick.textContent = "Pick " + dup.name + " instead";
      pick.addEventListener("click", function () {
        if (opts.onSelect && opts.onSelect({ kind: "poll", name: dup.name, line: dup.line })) {
          input.value = ""; warn.hidden = true; expanded = false; box.hidden = true; syncToggle();
        }
      });
      warn.appendChild(msg); warn.appendChild(pick); warn.hidden = false;
      return dup;
    }
    var seq = 0, timer = null, steamResults = [], steamQuery = "";
    function norm(t) { return String(t || "").toLowerCase().replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim(); }
    function matches(q, name) {
      var n = norm(name);
      return n.indexOf(q) !== -1 || q.split(" ").every(function (w) { return n.indexOf(w) !== -1; });
    }
    function localResults(q) {
      var out = [], seen = {};
      ((opts.getGames && opts.getGames()) || []).forEach(function (g) {
        if (!g || isOtherOption(g.line)) return;
        var name = nameOf(g.line);
        if (!matches(q, name)) return;
        seen[norm(name)] = true;
        out.push({ kind: "poll", name: name, line: g.line,
          sub: isDreamportVariant(g) ? "🌌 Dreamport option in this week's poll" : "In this week's poll, tap to pick it" });
      });
      var catalogue = (opts.getDreamport && opts.getDreamport()) || [];
      catalogue.forEach(function (entry) {
        if (!entry || !isMultiplayerDreamport(entry) || !matches(q, entry.name)) return;
        // Already a poll option (normal or Dreamport variant): the
        // poll result above is the one to pick, so no second entry
        // here that would fill Other and split the vote.
        var pollNames = ((opts.getGames && opts.getGames()) || []).map(function (g) {
          return norm(nameOf(g && g.line).replace(/\bvia dreamport\b/gi, " "));
        });
        if (pollNames.indexOf(norm(entry.name)) !== -1) return;
        out.push({ kind: "dreamport", name: entry.name, entry: entry,
          sub: "🌌 Dreamport game, fills Other like any other game" });
        seen[norm(entry.name)] = true;
      });
      // Others' Other suggestions (Ben, 27 Dec 2026): reuse the
      // exact wording so the same Other game groups together.
      var otherGroups = {};
      ((opts.getOtherSuggestions && opts.getOtherSuggestions()) || []).forEach(function (o) {
        var name = String((o && (o.suggestion || o.name)) || "").trim();
        if (!name || (q && !matches(q, name))) return;
        var key = norm(name);
        if (!otherGroups[key]) otherGroups[key] = { name: name, voters: [] };
        otherGroups[key].voters.push(o.anonymous || !o.name ? "Anonymous" : o.name);
      });
      Object.keys(otherGroups).forEach(function (key) {
        if (seen[key]) return;
        seen[key] = true;
        var grp = otherGroups[key];
        out.push({ kind: "other", name: grp.name,
          sub: "Other suggestion from " + grp.voters.join(", ") + ", tap to use the same Other" });
      });
      if (typeof SUGGESTIONS !== "undefined" && Array.isArray(SUGGESTIONS)) {
        SUGGESTIONS.forEach(function (sugg) {
          if (!sugg || !isMultiplayerSuggestion(sugg) || seen[norm(sugg.name)] || !matches(q, sugg.name)) return;
          seen[norm(sugg.name)] = true;
          out.push({ kind: "suggested", name: sugg.name,
            sub: "Suggested game" + (sugg.tag ? " · " + sugg.tag : "") + ", fills Other" });
        });
      }
      return out.slice(0, 10);
    }
    function resultButton(r) {
        var b = document.createElement("button");
        b.type = "button";
        b.className = "other-search-item";
        b.setAttribute("role", "option");
        var t = document.createElement("span");
        t.className = "other-search-name";
        t.textContent = (r.kind === "dreamport" ? "🌌 " : r.kind === "other" ? "💡 " : "") + r.name;
        var sub = document.createElement("span");
        sub.className = "other-search-sub";
        var dupForResult = (r.kind !== "poll") ? otherDuplicateMatch(r.name, (opts.getGames && opts.getGames()) || []) : null;
        sub.textContent = r.sub + (dupForResult ? " · ⚠️ Already in this poll as “" + dupForResult.name + "”, pick that instead of Other" : "");
        b.appendChild(t); b.appendChild(sub);
        b.addEventListener("mousedown", function (e) { e.preventDefault(); });
        b.addEventListener("click", function () {
          expanded = false; box.hidden = true; syncToggle();
          if (opts.onSelect && opts.onSelect(r)) return;
          input.value = r.name;
          input.dispatchEvent(new Event("input", { bubbles: true }));
          input.focus();
        });
        return b;
    }
    function groupHead(text) {
      var h = document.createElement("p");
      h.className = "other-search-group";
      h.textContent = text;
      return h;
    }
    function render() {
      var q = norm(input.value);
      renderDuplicateWarning();
      syncToggle();
      if (input.disabled || !expanded) { box.hidden = true; return; }
      box.innerHTML = "";
      var intro = document.createElement("p");
      intro.className = "other-search-none";
      intro.textContent = "Tap a suggestion to use it, or ignore these and type your own name above. You do not need a suggestion to vote.";
      box.appendChild(intro);
      if (q.length < 2) {
        var browse = localResults("");
        var others = browse.filter(function (r) { return r.kind === "other"; }).slice(0, 5);
        var suggested = browse.filter(function (r) { return r.kind === "suggested"; }).slice(0, 5);
        if (others.length) {
          box.appendChild(groupHead("💡 Other suggestions from other voters"));
          others.forEach(function (r) { box.appendChild(resultButton(r)); });
        }
        if (suggested.length) {
          box.appendChild(groupHead("🎮 Suggested VR multiplayer games"));
          suggested.forEach(function (r) { box.appendChild(resultButton(r)); });
        }
        if (!others.length && !suggested.length) {
          var start = document.createElement("p");
          start.className = "other-search-none";
          start.textContent = "Start typing a game name above and matching suggestions will appear here.";
          box.appendChild(start);
        }
        box.hidden = false;
        return;
      }
      var results = localResults(q);
      if (steamQuery === q) {
        steamResults.forEach(function (r) {
          if (results.some(function (x) { return norm(x.name) === norm(r.name); })) return;
          results.push({ kind: "steam", name: r.name,
            sub: "Steam VR multiplayer" + (r.steamScore != null ? " · " + r.steamScore + "% positive" : "") +
              (r.price ? " · " + r.price : "") + ", fills Other" });
        });
      }
      if (!results.length) {
        var none = document.createElement("p");
        none.className = "other-search-none";
        none.textContent = steamQuery === q
          ? "No matches found. You can still type any game name as free text."
          : "Searching Steam for more games…";
        box.appendChild(none);
        box.hidden = false;
        return;
      }
      var groups = [
        ["poll", "Already in this poll (tap to pick it instead of Other)"],
        ["dreamport", "🌌 Dreamport games (tap to fill Other)"],
        ["other", "💡 Other suggestions from other voters"],
        ["suggested", "🎮 Suggested games (tap to fill Other)"],
        ["steam", "Steam VR multiplayer (tap to fill Other)"]
      ];
      groups.forEach(function (g) {
        var items = results.filter(function (r) { return r.kind === g[0]; }).slice(0, 6);
        if (!items.length) return;
        box.appendChild(groupHead(g[1]));
        items.forEach(function (r) { box.appendChild(resultButton(r)); });
      });
      box.hidden = false;
    }
    input.addEventListener("input", function () {
      if (input.value.trim()) expanded = true;
      var q = norm(input.value);
      steamResults = []; steamQuery = "";
      render();
      if (timer) clearTimeout(timer);
      if (q.length < 3) return;
      var mySeq = ++seq;
      timer = setTimeout(function () {
        searchStores(input.value.trim()).then(function (data) {
          if (mySeq !== seq) return;
          steamResults = (data && data.steam) || [];
          steamQuery = q;
          render();
        }).catch(function () {
          if (mySeq !== seq) return;
          steamResults = []; steamQuery = q; render();
        });
      }, 450);
    });
    input.addEventListener("focus", syncToggle);
    input.addEventListener("keydown", function (e) {
      if (e.key === "Escape") { expanded = false; box.hidden = true; syncToggle(); }
    });
    // Dreamport catalogue may arrive after typing starts; refresh
    // the results once it lands so Dreamport games appear too.
    if (!opts.getDreamport || !opts.getDreamport()) {
      fetchDreamportCatalogue().then(function () { render(); }).catch(function () {});
    }
  }
  /* Extra Dreamport details (Ben, 27 Dec 2026): the expanded
     details for a Dreamport option carry everything the Dreamport
     card itself shows (type, platforms, avatar/comfort/mod risk,
     controller, play style, sizes, requirements, source), a direct
     link to that game on Dreamport, and the original game's own
     details (Steam score, full price/sale info, original store
     links). Shared by the vote panel, the poll game cards and the
     suggested cards so they never drift apart. Personal Dreamport
     marks are never in the catalogue, so nothing personal shows.
     opts: { directLink: false } when the caller already shows the
     direct link, { skipOriginalLinks: true } when the caller
     already shows the original store links. */
  function dreamportMoney(v) {
    if (typeof v === "number" && isFinite(v)) return "£" + v.toFixed(2);
    if (typeof v === "string" && v.trim()) return v.trim();
    return "";
  }
  function dreamportDateText(v, withTime) {
    if (!v) return "";
    var d = new Date(v);
    if (isNaN(d)) return "";
    return d.toLocaleString("en-GB", withTime
      ? { weekday: "short", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }
      : { day: "numeric", month: "short", year: "numeric" });
  }
  function dreamportDetailsEl(entry, opts) {
    if (!entry || !entry.id) return null;
    opts = opts || {};
    var wrap = document.createElement("div");
    wrap.className = "dreamport-extra";
    function head(text) {
      var h = document.createElement("p");
      h.className = "dreamport-extra-head";
      h.textContent = text;
      wrap.appendChild(h);
    }
    function para(text, cls) {
      if (!text) return;
      var el = document.createElement("p");
      if (cls) el.className = cls;
      el.textContent = text;
      wrap.appendChild(el);
    }
    function fact(label, value) {
      if (value === null || value === undefined || value === "" || value === "unknown") return "";
      return label + ": " + value;
    }
    var licensed = entry.kind === "flat2vr" || entry.status === "licensed";
    head("🌌 Dreamport details");
    para([
      fact("Type", licensed ? "Flat2VR licensed" : "Community, free with your own copy of the game"),
      fact("Platforms", (entry.platforms || []).join(", ")),
      fact("Multiplayer/co-op", entry.multiplayer),
      fact("Avatar-ready", entry.avatarReady),
      fact("Comfort", entry.comfort),
      fact("Mod risk", entry.modRisk),
      fact("Controller/hand", entry.controller),
      fact("Seated/standing", entry.playStyle),
      fact("Age rating", entry.ageRating ? entry.ageRating + "+" : ""),
      fact("Install size", entry.installSizeGB ? entry.installSizeGB + " GB" : ""),
      fact("Download size", entry.downloadSizeGB ? entry.downloadSizeGB + " GB" : ""),
      fact("Dreamport votes tonight", entry.votes > 0 ? entry.votes : ""),
      fact("Last checked on Dreamport", dreamportDateText(entry.lastChecked))
    ].filter(Boolean).join(" · "), "dreamport-facts");
    if (entry.requirements) para("Requirements: " + entry.requirements);
    var linkRow = document.createElement("div");
    linkRow.className = "game-links dreamport-extra-links";
    if (opts.directLink !== false) {
      var direct = document.createElement("a");
      direct.className = "dreamport-direct";
      direct.href = dreamportGameUrl(entry.id);
      direct.target = "_blank";
      direct.rel = "noopener";
      direct.textContent = "🌌 Open " + entry.name + " on Dreamport ↗";
      direct.setAttribute("aria-label", "Open " + entry.name + " on Dreamport");
      linkRow.appendChild(direct);
    }
    if (entry.source) {
      var src = document.createElement("a");
      src.href = entry.source;
      src.target = "_blank";
      src.rel = "noopener";
      src.textContent = "Dreamport source ↗";
      linkRow.appendChild(src);
    }
    if (linkRow.children.length) wrap.appendChild(linkRow);
    head("🎮 Original game details");
    var price = dreamportMoney(entry.price);
    var was = dreamportMoney(entry.priceInitial);
    var priceText = "";
    if (price === "Free") priceText = "Free on Steam";
    else if (price) {
      priceText = "Now " + price + (entry.discount ? " (-" + entry.discount + "%)" : "") + " on Steam";
      if (entry.discount && was) priceText += ", was " + was;
      var ends = dreamportDateText(entry.discountEndsAt, true);
      if (entry.discount && ends) priceText += ". Sale ends " + ends + " (your time)";
      else if (entry.discount) priceText += ". Steam has not published a sale end date";
      else priceText += ". No sale on right now";
    }
    var history = (entry.priceHistory || []).filter(function (h) { return h && h.price != null; });
    var lowest = history.slice().sort(function (a, b) {
      var av = parseFloat(String(a.price).replace(/[^0-9.]/g, ""));
      var bv = parseFloat(String(b.price).replace(/[^0-9.]/g, ""));
      return (isNaN(av) ? 1e9 : av) - (isNaN(bv) ? 1e9 : bv);
    })[0];
    para([
      fact("Steam score", typeof entry.steamScore === "number"
        ? entry.steamScore + "% positive" + (entry.steamReviews ? " (" + Number(entry.steamReviews).toLocaleString("en-GB") + " reviews)" : "")
        : ""),
      priceText,
      lowest && entry.discount
        ? "Lowest seen on Dreamport: " + dreamportMoney(lowest.price) +
          (dreamportDateText(lowest.at) ? " on " + dreamportDateText(lowest.at) : "")
        : ""
    ].filter(Boolean).join(" · "));
    if (history.length) {
      para("Price history on Dreamport: " + history.map(function (h) {
        return (dreamportDateText(h.at) || h.at) + " " + dreamportMoney(h.price) +
          (h.discount ? " (-" + h.discount + "%)" : "");
      }).join(" · "));
    }
    if (!opts.skipOriginalLinks) {
      var originals = [];
      var seen = {};
      Object.keys(entry.links || {}).forEach(function (k) {
        var url = entry.links[k];
        if (!url || seen[url]) return;
        seen[url] = true;
        originals.push({ label: k.charAt(0).toUpperCase() + k.slice(1), url: url });
      });
      if (entry.steamAppId) {
        var steamUrl = "https://store.steampowered.com/app/" + entry.steamAppId + "/";
        if (!seen[steamUrl]) originals.push({ label: "Steam", url: steamUrl });
      }
      if (originals.length) {
        var orow = document.createElement("div");
        orow.className = "game-links dreamport-extra-links";
        originals.forEach(function (l) {
          var a = document.createElement("a");
          a.href = l.url;
          a.target = "_blank";
          a.rel = "noopener";
          a.textContent = l.label + " (original game) ↗";
          if (typeof bindStoreLink === "function") bindStoreLink(a, l.url);
          orow.appendChild(a);
        });
        wrap.appendChild(orow);
      } else {
        para("No original store link listed for this one; you need your own copy to play it via Dreamport.");
      }
    }
    return wrap;
  }
  // Plain name for matching: emoji, parentheticals and punctuation
  // stripped, lower case, a trailing "VR" or "3D" dropped (the
  // catalogue calls the Flat2VR titles "... VR", the poll may not).
  function dreamportNormName(name) {
    var t = String(name || "").toLowerCase().replace(/\([^)]*\)/g, " ");
    t = t.replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
    var words = t.split(" ").filter(Boolean);
    while (words.length > 1 && (words[words.length - 1] === "vr" || words[words.length - 1] === "3d")) words.pop();
    return words.join(" ");
  }
  // Names voters type that the catalogue spells differently, mapped
  // by normalised name to the catalogue id. Only exact aliases; a
  // near miss never guesses a game.
  var DREAMPORT_ALIASES = {
    "minecraft": "minecraft-java-edition",
    "minecraft java": "minecraft-java-edition",
    "minecraft java edition": "minecraft-java-edition",
    "half life alyx": "half-life-alyx",
    "hl alyx": "half-life-alyx",
    "half life 2": "half-life-2",
    "rec room": "rec-room",
    "beat saber": "beat-saber",
    "grand theft auto vice city": "gta-vice-city",
    "gta vice city": "gta-vice-city",
    "the elder scrolls v skyrim": "skyrim",
    "elder scrolls v skyrim": "skyrim",
    "skyrim special edition": "skyrim",
    "halo master chief collection": "halo",
    "halo mcc": "halo",
    "wow": "world-of-warcraft",
    "call of duty black ops 2": "black-ops-2",
    "cod black ops 2": "black-ops-2",
    "black ops ii": "black-ops-2",
    "call of duty black ops iii zombies": "black-ops-iii-zombies",
    "black ops 3 zombies": "black-ops-iii-zombies",
    "black ops iii zombies": "black-ops-iii-zombies",
    "quake iii arena": "quake-3",
    "quake 3 arena": "quake-3",
    "age of mythology retold": "age-of-mythology",
    "ets2": "euro-truck-simulator-2",
    "euro truck simulator 2": "euro-truck-simulator-2"
  };
  // Match one poll game (or an Other suggestion) to the catalogue:
  // Steam app id from the store links first, then the normalised
  // name against catalogue names, catalogue ids and the aliases
  // above. Catalogue may be the proxy body or its games array.
  // Returns the catalogue entry or null.
  function matchDreamport(catalogue, name, links) {
    var list = Array.isArray(catalogue) ? catalogue : (catalogue && catalogue.games) || [];
    if (!list.length) return null;
    var appId = suggAppIdFromLinks((links || []).map(function (l) {
      return typeof l === "string" ? { url: l } : l;
    }));
    var i, g;
    if (appId) {
      for (i = 0; i < list.length; i++) {
        g = list[i];
        if (g && g.steamAppId != null && String(g.steamAppId) === String(appId)) return g;
      }
    }
    var want = dreamportNormName(name);
    if (!want) return null;
    for (i = 0; i < list.length; i++) {
      g = list[i];
      if (!g) continue;
      if (dreamportNormName(g.name) === want) return g;
      if (dreamportNormName(String(g.id || "").replace(/-/g, " ")) === want) return g;
    }
    var aliasId = DREAMPORT_ALIASES[want];
    if (aliasId) {
      for (i = 0; i < list.length; i++) {
        if (list[i] && list[i].id === aliasId) return list[i];
      }
    }
    return null;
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
      { href: "next-week.html", label: "⏭️ Next week", key: "nextweek" },
      { href: "games.html", label: "🎮 Games", key: "games" },
      { href: "fallback.html", label: "💬 WhatsApp fallback", key: "fallback" },
      { href: "manage.html", label: "⚙️ Manage", key: "manage" },
      // Dreamport is a separate site (the Somnium Space catalogue),
      // so it opens in a new tab and never takes the poll away.
      { href: DREAMPORT_ORIGIN, label: "🌌 Dreamport", key: "dreamport", external: true }
    ];
    pages.forEach(function (p) {
      var a = document.createElement("a");
      a.href = p.href;
      a.textContent = p.label;
      if (p.external) { a.target = "_blank"; a.rel = "noopener"; }
      if (p.key === active) { a.className = "active"; a.setAttribute("aria-current", "page"); }
      nav.appendChild(a);
    });
  }

  /* ---------- Game cards (expandable, with store links) ----------
     opts.otherBlurb (Ben, 29 Nov 2026): the "Other" entry's details
     must not show the vote-page blurb ("Type your suggestion below")
     anywhere off the vote page — there is no suggestion box there.
     Callers pass the accurate wording for their page instead; the
     stored blurb stays the vote-page wording. "Other" is always
     pinned last, whatever order the games arrive in. */
  // Dreamport catalogue for the card badges, loaded once in the
  // background. Cards render straight away without it; when it
  // arrives, each cards list re-renders once so matched games gain
  // their badge and link. A failed fetch changes nothing.
  var dreamportCardCatalogue = null;
  function renderCards(container, games, opts) {
    if (!container) return;
    var list = (games || []).slice();
    var otherGames = list.filter(function (g) { return isOtherOption(g.line); });
    list = list.filter(function (g) { return !isOtherOption(g.line); }).concat(otherGames);
    var openCard = 0;
    function render() {
      container.innerHTML = "";
      list.forEach(function (g, i) {
        if (!g.line) return;
        var card = document.createElement("div");
        card.className = "game-card" + (openCard === i ? " open" : "");
        var head = document.createElement("button");
        head.type = "button";
        head.className = "game-card-head";
        head.setAttribute("aria-expanded", openCard === i ? "true" : "false");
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
        // Player count (Ben, 2 Dec 2026): the suggestion's tag carries
        // it ("... · up to 4 players"); the poll state's tag doesn't.
        // The caller (games.html) attaches suggTag when it matched
        // the game to a suggestion — otherwise the state tag stands.
        tg.textContent = g.suggTag || g.tag || "";
        nm.appendChild(tg);
        // Ownership badge (Ben, 2 Dec 2026): same as the suggested
        // cards — only when the caller attached it (games.html
        // enriches the top cards; the vote page doesn't pass it).
        if (typeof g.ownHead === "string") {
          var ow = document.createElement("span");
          ow.className = "game-own" + (g.ownNone ? " game-own-none" : "");
          ow.textContent = g.ownHead;
          nm.appendChild(ow);
        }
        // Rating line (Ben, 29 Nov 2026): the Steam review score +
        // release year, same as the suggested cards — from the shared
        // ratings data when the game is in it, live-looked-up when it
        // isn't, and nothing at all for a game with no verifiable
        // rating ("Other" never matches).
        if (window.GameRatings) GameRatings.fill(nm, nameOf(g.line), g.links);
        // Cross-platform badge on the visible head row (Ben, 29 Nov
        // 2026): the platforms used to live only inside the collapsed
        // details, so a flagged game looked single-platform until you
        // expanded it. The badge shows the platform names, from links
        // AND flags — a flagged platform is a plain name here, never
        // a link, since no URL exists for it.
        var headStores = platformNamesForGame(g);
        var cb = null;
        // Warning badge on the head (Ben, 2 Dec 2026): a game
        // with a ⚠️ warning shows a small ⚠️ here so the warning
        // is visible before expanding — the cross-platform badge
        // is suppressed for warning games, so without this the
        // head showed nothing at all. A warning replaces the
        // cross-platform claim, same as on the suggested cards.
        if (g.separateVersions || g.crossNote) {
          cb = document.createElement("span");
          cb.className = "game-warn-badge";
          cb.textContent = "⚠️";
          cb.title = "Warning: " + (g.separateVersions
            ? "Separate versions — Pavlov VR (Steam/PC) and Pavlov Shack (Quest) are different games and don't play together."
            : g.crossNote);
        } else if (headStores.length > 1) {
          cb = document.createElement("span");
          cb.className = "game-cross-badge";
          cb.textContent = "🌐 Cross-platform — " + headStores.join(" · ");
        }
        // Dreamport badge on the head row (27 Dec 2026): this game
        // can also be played inside Somnium Space via Dreamport.
        // Plain badge here (the head is a button, so no link inside
        // it); the link itself sits in the details below.
        var dreamportMatch = (!isOtherOption(g.line) && dreamportCardCatalogue)
          ? matchDreamport(dreamportCardCatalogue, nameOf(g.line), g.links)
          : null;
        var db = null;
        if (dreamportMatch) {
          db = document.createElement("span");
          db.className = "game-dreamport-badge";
          db.textContent = isDreamportVariant(g) ? "🌌 Dreamport option" : "🌌 Dreamport";
          db.title = isDreamportVariant(g)
            ? "This option is played inside Somnium Space via Dreamport"
            : "Also playable inside Somnium Space via Dreamport";
        }
        var ch = document.createElement("span");
        ch.className = "game-chevron";
        ch.textContent = "▾";
        ch.setAttribute("aria-hidden", "true");
        head.appendChild(em);
        head.appendChild(nm);
        if (cb) head.appendChild(cb);
        if (db) head.appendChild(db);
        head.appendChild(ch);
        head.addEventListener("click", function () {
          openCard = openCard === i ? -1 : i;
          render();
        });
        var det = document.createElement("div");
        det.className = "game-details";
        var p = document.createElement("p");
        // Off the vote page, "Other" shows the caller's accurate
        // wording (see the header comment) instead of its stored
        // vote-page blurb — there is no suggestion box here.
        p.textContent = (isOtherOption(g.line) && opts && typeof opts.otherBlurb === "string")
          ? opts.otherBlurb
          : (g.blurb || "");
        det.appendChild(p);
        // Ownership line + cross-play warning (Ben, 2 Dec 2026):
        // same as the suggested cards — ownership first, then the
        // warning, and a warning replaces the cross-platform claim,
        // so a game with a warning is never presented as
        // cross-platform. Only the top cards get these fields (the
        // caller attaches them); the vote page is unaffected.
        if (typeof g.ownLine === "string") {
          var ownLine = document.createElement("p");
          ownLine.className = "game-cross";
          ownLine.textContent = "👥 " + g.ownLine;
          det.appendChild(ownLine);
        }
        // Platforms, from links AND flags (Ben, 29 Nov 2026): a game
        // flagged as also on Meta Quest counts as cross-platform even
        // with no Meta link, and the flagged platform is shown as a
        // plain badge — never as a link, since no URL exists for it.
        var stores = platformNamesForGame(g);
        if (g.separateVersions) {
          // Pavlov (Ben, 29 Nov 2026): two store links, but NOT one
          // cross-play game — same wording as the suggested cards.
          var sep = document.createElement("p");
          sep.className = "game-cross";
          sep.textContent = "⚠️ Separate versions — Pavlov VR (Steam/PC) and Pavlov Shack (Quest) are different games and don't play together.";
          det.appendChild(sep);
        } else if (g.crossNote) {
          var cnote = document.createElement("p");
          cnote.className = "game-cross";
          cnote.textContent = "⚠️ " + g.crossNote;
          det.appendChild(cnote);
        } else if (stores.length > 1) {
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
        unlinkedPlatformKeysForGame(g).forEach(function (k) {
          var wrap = det.querySelector(".game-links");
          if (!wrap) {
            wrap = document.createElement("div");
            wrap.className = "game-links";
            det.appendChild(wrap);
          }
          var flag = document.createElement("span");
          flag.className = "platform-flag";
          flag.textContent = storeLabelForKey(k) + " (no link)";
          wrap.appendChild(flag);
        });
        // Extra Dreamport details + direct link + original game
        // details (Ben, 27 Dec 2026), same block as the vote
        // panel. The card's own store links above are the original
        // game's, so the block does not repeat them.
        if (dreamportMatch) {
          var dExtra = dreamportDetailsEl(dreamportMatch, { skipOriginalLinks: true });
          if (dExtra) det.appendChild(dExtra);
        }
        card.appendChild(head);
        card.appendChild(det);
        container.appendChild(card);
      });
    }
    render();
    if (!dreamportCardCatalogue) {
      var rerenderedForDreamport = false;
      fetchDreamportCatalogue().then(function (data) {
        dreamportCardCatalogue = data.games || [];
        if (!rerenderedForDreamport && container.isConnected) {
          rerenderedForDreamport = true;
          render();
        }
      }).catch(function () { /* no badge, cards as they were */ });
    }
  }

  /* ---------- Shared results bars ---------- */
  // Which shared-result games have their details expanded (Ben,
  // 2 Dec 2026): keyed by game line, so the open state survives
  // the re-render that toggling triggers.
  var expandedResultDetails = {};
  /* Leader label for one result group (Ben, 12 Dec 2026): the
     option(s) with the most votes are indicated in each group.
     Wording is accurate: "Majority" only for a sole leader with
     more than half the voters, "Tied for the lead" when leaders
     share the top count, otherwise "Leading". No label when the
     top count is zero. Counts is every option's count in the
     group; voters is the number of voters (the majority base —
     game picks are multi-select, so counts can sum past it). */
  function leaderLabel(count, counts, voters) {
    var max = 0, leaders = 0;
    (counts || []).forEach(function (c) {
      c = c || 0;
      if (c > max) { max = c; leaders = 1; }
      else if (c === max && c > 0) leaders++;
    });
    if (!max || count !== max) return "";
    if (leaders > 1) return "👑 Tied for the lead";
    if (voters && count * 2 > voters) return "👑 Majority";
    return "👑 Leading";
  }
  function renderResultsBars(container, results, myVote, opts) {
    if (!container) return;
    container.innerHTML = "";
    if (!results) return;
    var voters = results.voters || 0;
    function barRow(label, count, names, anonymous, withRating, badge) {
      var row = document.createElement("div");
      row.className = "result-bar-row" + (badge ? " result-bar-row--leader" : "");
      var top = document.createElement("div");
      top.className = "result-bar-top";
      var lab = document.createElement("span");
      lab.textContent = label;
      if (badge) {
        var b = document.createElement("span");
        b.className = "result-leader-badge";
        b.textContent = badge;
        lab.appendChild(document.createTextNode(" "));
        lab.appendChild(b);
      }
      var cnt = document.createElement("span");
      cnt.className = "result-bar-count";
      cnt.textContent = count + (count === 1 ? " vote" : " votes");
      top.appendChild(lab);
      top.appendChild(cnt);
      var track = document.createElement("div");
      track.className = "result-bar-track";
      var fill = document.createElement("div");
      fill.className = "result-bar-fill" + (badge ? " result-bar-fill--leader" : "");
      fill.style.width = (voters ? Math.round((count / voters) * 100) : 0) + "%";
      track.appendChild(fill);
      row.appendChild(top);
      // Rating line (Ben, 29 Nov 2026): same as everywhere else a
      // game is shown. Only game rows get one — attendance rows
      // ("Yes ✅" etc.) never do.
      if (withRating && window.GameRatings) GameRatings.fill(row, nameOf(label), null);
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
      // Expandable details (Ben, 2 Dec 2026): the same ▾ Details
      // as the vote options — tag with player count, ownership,
      // blurb and ⚠️ warning. Only game rows with a suggestion
      // get one (attendance rows never do, and "Other" has no
      // suggestion to show). The toggle carries a small ⚠️ when
      // the game has a warning, visible before expanding; rating
      // already shows on the row, so the panel doesn't repeat it.
      if (withRating) {
        var rsugg = findSuggestion(nameOf(label), null);
        if (rsugg) {
          var rwarn = rsugg.separateVersions
            ? "Separate versions — Pavlov VR (Steam/PC) and Pavlov Shack (Quest) are different games and don't play together."
            : (rsugg.crossNote || "");
          var rToggle = document.createElement("button");
          rToggle.type = "button";
          rToggle.className = "vote-details-toggle";
          var rOpen = !!expandedResultDetails[label];
          rToggle.setAttribute("aria-expanded", rOpen ? "true" : "false");
          rToggle.textContent = (rOpen ? "▴ Hide details" : "▾ Details") + (rwarn ? " ⚠️" : "");
          if (rwarn) rToggle.title = "Warning: " + rwarn;
          rToggle.addEventListener("click", function () {
            expandedResultDetails[label] = !expandedResultDetails[label];
            renderResultsBars(container, results, myVote, opts);
          });
          row.appendChild(rToggle);
          if (rOpen) {
            var rdet = document.createElement("div");
            rdet.className = "vote-details";
            if (rsugg.tag) {
              var rtg = document.createElement("span");
              rtg.className = "game-tag";
              rtg.textContent = rsugg.tag;
              rdet.appendChild(rtg);
            }
            var rTotal = (opts && opts.voterNames ? opts.voterNames.length : 0);
            if (rTotal > 0) {
              var rOwners = suggestionOwners(rsugg, opts.ownedGames);
              var rOwn = document.createElement("p");
              rOwn.className = "game-cross";
              rOwn.textContent = "👥 " + suggestionOwnershipText(rOwners, rTotal);
              rdet.appendChild(rOwn);
            }
            if (rsugg.blurb) {
              var rbp = document.createElement("p");
              rbp.textContent = rsugg.blurb;
              rdet.appendChild(rbp);
            }
            if (rsugg.separateVersions) {
              var rsep = document.createElement("p");
              rsep.className = "game-cross";
              rsep.textContent = "⚠️ Separate versions — Pavlov VR (Steam/PC) and Pavlov Shack (Quest) are different games and don't play together.";
              rdet.appendChild(rsep);
            } else if (rsugg.crossNote) {
              var rcn = document.createElement("p");
              rcn.className = "game-cross";
              rcn.textContent = "⚠️ " + rsugg.crossNote;
              rdet.appendChild(rcn);
            }
            row.appendChild(rdet);
          }
        }
      }
      return row;
    }
    var gamesTitle = document.createElement("div");
    gamesTitle.className = "result-bar-group-title";
    gamesTitle.textContent = "🎮 What VR game?";
    container.appendChild(gamesTitle);
    // Dreamport options are separate rows with their own counts
    // (Ben, 27 Dec 2026), and they compete for the lead on equal
    // terms with the normal options.
    var dreamportRows = results.dreamport || [];
    var gameCounts = (results.games || []).map(function (g) { return g.count || 0; })
      .concat(dreamportRows.map(function (d) { return d.count || 0; }));
    (results.games || []).forEach(function (g) {
      container.appendChild(barRow(g.line, g.count, g.names, g.anonymous, true, leaderLabel(g.count || 0, gameCounts, voters)));
      // "Other" suggestions, in the shared results for everyone to see
      // (Ben, 29 Nov 2026): the suggester's name when they gave one,
      // "Anonymous" otherwise. Also shown from results.otherSuggestions
      // when a game row is missing (e.g. past weeks rendered from a
      // cached results object without the row attached).
      var sugg = g.suggestions || [];
      if (isOtherOption(g.line) && !sugg.length && results.otherSuggestions) sugg = results.otherSuggestions;
      if (sugg.length) {
        var sWrap = document.createElement("div");
        sWrap.className = "result-suggestions";
        sugg.forEach(function (s) {
          var sRow = document.createElement("div");
          sRow.className = "result-suggestion";
          sRow.textContent = "💬 " + (s.anonymous || !s.name ? "Anonymous" : s.name) + ": “" + s.suggestion + "”";
          sWrap.appendChild(sRow);
        });
        container.appendChild(sWrap);
      }
    });
    dreamportRows.forEach(function (d) {
      container.appendChild(barRow("🌌 " + d.name + " via Dreamport", d.count, d.names, d.anonymous, false,
        leaderLabel(d.count || 0, gameCounts, voters)));
    });
    var attTitle = document.createElement("div");
    attTitle.className = "result-bar-group-title";
    attTitle.textContent = "🎯 Playing Sunday?";
    container.appendChild(attTitle);
    var attCounts = ATTENDANCE.map(function (a) { return (results.attendance || {})[a] || 0; });
    ATTENDANCE.forEach(function (a) {
      var ac = (results.attendance || {})[a] || 0;
      container.appendChild(barRow(a, ac, (results.attendanceNames || {})[a], (results.attendanceAnonymous || {})[a], false, leaderLabel(ac, attCounts, voters)));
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
      // Your own vote, with your Other suggestion if you gave one —
      // this is the "my vote" view of the same suggestion the shared
      // results show under "Other" above.
      var mineText = "Your vote: " + ((myVote.games || []).join(", ") || "no normal game") + " · " + myVote.attendance;
      if (myVote.otherSuggestion) mineText += " · Other: “" + myVote.otherSuggestion + "”";
      if (Array.isArray(myVote.dreamport) && myVote.dreamport.length) {
        mineText += " · 🌌 via Dreamport: " + myVote.dreamport.map(function (p) {
          return p.name || p.id;
        }).join(", ");
      }
      mine.textContent = mineText;
      container.appendChild(mine);
    }
  }

  window.VRPoll = {
    DEFAULT_GAMES: DEFAULT_GAMES,
    ATTENDANCE: ATTENDANCE,
    POLL1_QUESTION: POLL1_QUESTION,
    nextSundayInfo: nextSundayInfo,
    nextWeekKeyFrom: nextWeekKeyFrom,
    poll2Question: poll2Question,
    cloneGames: cloneGames,
    isDreamportVariant: isDreamportVariant,
    dreamportVariantLine: dreamportVariantLine,
    getDeviceId: getDeviceId,
    getAnonToken: getAnonToken,
    setAnonToken: setAnonToken,
    clearAnonToken: clearAnonToken,
    getRememberedName: getRememberedName,
    setRememberedName: setRememberedName,
    clearRememberedName: clearRememberedName,
    getRememberedEmailNotifications: getRememberedEmailNotifications,
    setRememberedEmailNotifications: setRememberedEmailNotifications,
    cachedState: cachedState,
    fetchState: fetchState,
    submitVote: submitVote,
    deleteVote: deleteVote,
    updateEmail: updateEmail,
    submitRequest: submitRequest,
    cancelRequest: cancelRequest,
    editRequest: editRequest,
    submitOwnedGame: submitOwnedGame,
    editOwnedGame: editOwnedGame,
    removeOwnedGame: removeOwnedGame,
    steamStatus: steamStatus,
    steamLogin: steamLogin,
    steamLinkManual: steamLinkManual,
    steamImport: steamImport,
    steamUnlink: steamUnlink,
    manageCall: manageCall,
    getManageWeeks: getManageWeeks,
    manageToken: manageToken,
    searchStores: searchStores,
    isMultiplayerSuggestion: isMultiplayerSuggestion,
    isMultiplayerDreamport: isMultiplayerDreamport,
    resolveStoreLink: resolveStoreLink,
    fetchMedia: fetchMedia,
    storePageLabel: storePageLabel,
    openStorePage: openStorePage,
    bindStoreLink: bindStoreLink,
    storeKeyForUrl: storeKeyForUrl,
    storeLabelForKey: storeLabelForKey,
    distinctStoreNames: distinctStoreNames,
    isCrossPlatform: isCrossPlatform,
    PLATFORM_KEYS: PLATFORM_KEYS,
    cleanPlatforms: cleanPlatforms,
    platformKeysForGame: platformKeysForGame,
    platformNamesForGame: platformNamesForGame,
    unlinkedPlatformKeysForGame: unlinkedPlatformKeysForGame,
    isCrossPlatformGame: isCrossPlatformGame,
    isOtherOption: isOtherOption,
    isProtectedVoter: isProtectedVoter,
    requestLinks: requestLinks,
    isVotingOpen: isVotingOpen,
    toast: toast,
    copyText: copyText,
    emojiOf: emojiOf,
    nameOf: nameOf,
    setSessionDate: setSessionDate,
    renderNav: renderNav,
    renderCards: renderCards,
    renderResultsBars: renderResultsBars,
    leaderLabel: leaderLabel,
    findSuggestion: findSuggestion,
    suggestionOwners: suggestionOwners,
    suggestionOwnershipText: suggestionOwnershipText,
    DREAMPORT_ORIGIN: DREAMPORT_ORIGIN,
    fetchDreamportCatalogue: fetchDreamportCatalogue,
    matchDreamport: matchDreamport,
    dreamportGameUrl: dreamportGameUrl,
    dreamportDetailsEl: dreamportDetailsEl,
    attachGameSearch: attachGameSearch,
    otherDuplicateMatch: otherDuplicateMatch,
    getDreamportAccount: getDreamportAccount,
    setDreamportAccount: setDreamportAccount,
    clearDreamportAccount: clearDreamportAccount,
    dreamportAccount: {
      get: getDreamportAccount,
      set: setDreamportAccount,
      clear: clearDreamportAccount
    }
  };
})();
