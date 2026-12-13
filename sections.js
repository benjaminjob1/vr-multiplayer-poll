/* Sunday VR Poll — collapsible sections + section shortcuts (Ben, 13 Dec 2026).
   Every page marks its big blocks with data-collapse="<id>" and
   data-collapse-default="open|closed". This script adds a Show/Hide
   toggle to each block's heading, remembers open/closed per page and
   section in localStorage (no cookies), and wires the sticky shortcut
   bar ([data-shortcut-target] chips) to open + scroll to a section.
   Voting, email and Manage logic are untouched: bodies are only
   wrapped, never rebuilt, so every existing id and listener survives. */
(function () {
  "use strict";
  var KEY = "vrpoll.sections.v1";
  var page = (location.pathname.split("/").pop() || "index.html").toLowerCase();
  if (page === "") page = "index.html";

  var saved = {};
  try { saved = JSON.parse(localStorage.getItem(KEY) || "{}") || {}; } catch (e) { saved = {}; }
  if (!saved[page] || typeof saved[page] !== "object") saved[page] = {};

  function persist() {
    try { localStorage.setItem(KEY, JSON.stringify(saved)); } catch (e) {}
  }

  var registry = {}; // collapse id -> {root, body, toggle, setOpen}
  var allButtons = []; // Collapse all / Expand all buttons, kept in sync

  function makeToggle(id, body) {
    var btn = document.createElement("button");
    btn.type = "button";
    btn.className = "collapse-toggle";
    btn.setAttribute("aria-controls", body.id);
    var label = document.createElement("span");
    label.className = "collapse-toggle-label";
    var chevron = document.createElement("span");
    chevron.className = "collapse-chevron";
    chevron.setAttribute("aria-hidden", "true");
    chevron.textContent = "▾";
    btn.appendChild(label);
    btn.appendChild(chevron);
    btn._label = label;
    return btn;
  }

  function setup(root) {
    var id = root.getAttribute("data-collapse");
    if (!id || registry[id]) return;
    var isCard = root.classList.contains("card");
    var head, bodyChildren;

    if (isCard) {
      head = root.querySelector(":scope > .card-head");
      if (!head) return;
      bodyChildren = [];
      var seenHead = false;
      Array.prototype.slice.call(root.childNodes).forEach(function (node) {
        if (node === head) { seenHead = true; return; }
        if (seenHead) bodyChildren.push(node);
      });
    } else {
      /* Sub-section inside a card (poll question, name, email):
         heading is the .poll-q or the first <label>; everything after
         it in the same container becomes the collapsible body. */
      var heading = root.querySelector(
        ":scope > .poll-q, :scope > label, :scope > div > label"
      );
      if (!heading) return;
      var inner = heading.parentElement;
      head = document.createElement("div");
      head.className = "collapse-subhead";
      inner.insertBefore(head, heading);
      head.appendChild(heading);
      bodyChildren = [];
      var seen = false;
      Array.prototype.slice.call(inner.childNodes).forEach(function (node) {
        if (node === head) { seen = true; return; }
        if (seen) bodyChildren.push(node);
      });
      root = root; // keep original root for registry/ancestors
      var bodyHost = inner;
      finish(root, id, head, bodyChildren, bodyHost);
      return;
    }
    finish(root, id, head, bodyChildren, root);
  }

  function finish(root, id, head, bodyChildren, bodyHost) {
    var body = document.createElement("div");
    body.className = "collapse-body";
    body.id = "collapse-body-" + id;
    bodyChildren.forEach(function (node) { body.appendChild(node); });
    bodyHost.appendChild(body);

    var toggle = makeToggle(id, body);
    head.appendChild(toggle);
    root.classList.add("collapsible");

    var stored = saved[page][id];
    var open = typeof stored === "boolean"
      ? stored
      : root.getAttribute("data-collapse-default") !== "closed";

    function setOpen(next, remember) {
      open = !!next;
      body.hidden = !open;
      root.classList.toggle("is-collapsed", !open);
      toggle.setAttribute("aria-expanded", open ? "true" : "false");
      toggle._label.textContent = open ? "Hide" : "Show";
      if (remember) { saved[page][id] = open; persist(); }
      syncAllButtons();
    }
    toggle.addEventListener("click", function () { setOpen(!open, true); });
    setOpen(open, false);
    registry[id] = {
      root: root, body: body, toggle: toggle,
      setOpen: function (v) { setOpen(v, true); },
      isOpen: function () { return open; }
    };
  }

  /* Open every collapsible ancestor of an element (and itself). */
  function openAncestors(el) {
    var node = el;
    while (node && node !== document.body) {
      var cid = node.getAttribute && node.getAttribute("data-collapse");
      if (cid && registry[cid]) registry[cid].setOpen(true);
      node = node.parentElement;
    }
  }

  function goTo(targetId) {
    var el = document.getElementById(targetId);
    if (!el) return;
    openAncestors(el);
    /* If the target is inside something still hidden (locked Manage
       admin card, vote body still loading), land on the nearest
       visible ancestor card instead of scrolling nowhere. */
    var dest = el;
    while (dest && dest !== document.body) {
      if (dest.hidden) {
        var card = dest.closest ? dest.closest("section.card") : null;
        dest = card && !card.hidden ? card : dest.parentElement;
        if (dest && !dest.hidden && dest.classList && dest.classList.contains("card")) break;
        continue;
      }
      break;
    }
    if (!dest || dest === document.body) dest = el;
    try { history.replaceState(null, "", "#" + targetId); } catch (e) {}
    dest.scrollIntoView({ behavior: "smooth", block: "start" });
    var focusable = dest.querySelector
      ? dest.querySelector(".collapse-toggle, h2, h3, .poll-q, label")
      : null;
    if (focusable && focusable.classList.contains("collapse-toggle")) {
      focusable.focus({ preventScroll: true });
    }
  }

  /* Collapse all / Expand all: set every section on the page at once,
     remembered like individual toggles. Each button disables itself
     when there is nothing left for it to do. */
  function setAll(next) {
    Object.keys(registry).forEach(function (id) { registry[id].setOpen(next); });
  }
  function syncAllButtons() {
    if (!allButtons.length) return;
    var ids = Object.keys(registry);
    var anyOpen = ids.some(function (id) { return registry[id].isOpen(); });
    var anyClosed = ids.some(function (id) { return !registry[id].isOpen(); });
    allButtons.forEach(function (entry) {
      entry.btn.disabled = entry.expand ? !anyClosed : !anyOpen;
    });
  }
  function addAllButtons(bar) {
    var controls = Object.keys(registry)
      .map(function (id) { return registry[id].body.id; }).join(" ");
    [["Collapse all", false], ["Expand all", true]].forEach(function (pair) {
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "section-all-toggle";
      btn.textContent = pair[0];
      btn.setAttribute("aria-controls", controls);
      btn.addEventListener("click", function () { setAll(pair[1]); });
      bar.appendChild(btn);
      allButtons.push({ btn: btn, expand: pair[1] });
    });
  }

  document.querySelectorAll("[data-collapse]").forEach(setup);
  document.querySelectorAll(".section-shortcuts").forEach(addAllButtons);
  syncAllButtons();

  document.querySelectorAll("[data-shortcut-target]").forEach(function (chip) {
    chip.addEventListener("click", function () {
      goTo(chip.getAttribute("data-shortcut-target"));
    });
  });

  /* Deep link: #email-notifications etc. opens that section. */
  if (location.hash && location.hash.length > 1) {
    var target = document.getElementById(location.hash.slice(1));
    if (target) openAncestors(target);
  }

  window.VRPollSections = { goTo: goTo, registry: registry, setAll: setAll };
})();
