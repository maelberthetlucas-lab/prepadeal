(function () {
  "use strict";

  // ---------- Chargement protégé ----------
  function goLogin() { location.replace("/connexion.html?retour=" + encodeURIComponent(location.pathname)); }
  fetch("/api/kit", { credentials: "same-origin", cache: "no-store" })
    .then(function (r) {
      if (r.status === 401) { goLogin(); return null; }
      if (!r.ok) throw new Error("HTTP " + r.status);
      return r.json();
    })
    .then(function (data) { if (data) start(data); })
    .catch(function () {
      document.getElementById("loading").textContent = "Impossible de charger le kit. Vérifie ta connexion puis recharge la page.";
    });

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; });
  }

  // Filigrane : l'e-mail de l'acheteur répété en diagonale sur tout l'écran.
  function watermark(email) {
    var t = escapeHtml(email);
    var svg = '<svg xmlns="http://www.w3.org/2000/svg" width="420" height="240">' +
      '<text x="20" y="150" transform="rotate(-24 210 120)" font-family="Arial, sans-serif" font-size="17" fill="#0F1B2D">' + t + "</text></svg>";
    document.getElementById("watermark").style.backgroundImage = 'url("data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg) + '")';
  }

  // Freins à la copie : sélection, clic droit, copier, glisser, raccourcis d'impression et d'enregistrement.
  function protect() {
    var app = document.getElementById("app");
    ["copy", "cut", "contextmenu", "dragstart", "selectstart"].forEach(function (ev) {
      app.addEventListener(ev, function (e) {
        var t = e.target;
        if (t && (t.tagName === "INPUT" || t.tagName === "SELECT")) return;
        e.preventDefault();
      });
    });
    document.addEventListener("keydown", function (e) {
      var k = (e.key || "").toLowerCase();
      if ((e.ctrlKey || e.metaKey) && (k === "p" || k === "s")) e.preventDefault();
    });
  }

  function start(KIT) {
  var LICENCE = KIT.email;
  document.getElementById("loading").remove();
  document.getElementById("app").hidden = false;
  document.getElementById("who").innerHTML = "Connecté : " + escapeHtml(LICENCE) +
    ' <button type="button" class="who-out" id="logout">Se déconnecter</button>';
  document.getElementById("logout").addEventListener("click", function () {
    fetch("/api/logout", { method: "POST", credentials: "same-origin" }).then(function () { location.replace("/connexion.html"); });
  });
  watermark(LICENCE);
  protect();
  var THEMES = KIT.themes, QS = KIT.questions, GLOSS = KIT.glossary;
  var themeName = {};
  THEMES.forEach(function (t) { themeName[t.id] = t.name; });

  // ---------- Progression (stockée dans ce navigateur) ----------
  var KEY = "prepadeal-progression-v1-" + LICENCE;
  var status = {};
  try { status = JSON.parse(localStorage.getItem(KEY) || "{}") || {}; } catch (e) { status = {}; }
  function save() { try { localStorage.setItem(KEY, JSON.stringify(status)); } catch (e) { /* stockage indisponible */ } }

  function norm(s) {
    return (s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
  }
  function strip(html) { var d = document.createElement("div"); d.innerHTML = html; return d.textContent || ""; }
  QS.forEach(function (q) {
    q._search = norm(q.id + " " + q.title + " " + strip(q.question) + " " + strip(q.answer) + " " + strip(q.trap) + " " + themeName[q.theme]);
  });

  // ---------- Onglets ----------
  var tabs = Array.prototype.slice.call(document.querySelectorAll(".tab"));
  function selectTab(tab) {
    tabs.forEach(function (t) {
      var on = t === tab;
      t.setAttribute("aria-selected", on ? "true" : "false");
      t.tabIndex = on ? 0 : -1;
      document.getElementById(t.getAttribute("aria-controls")).hidden = !on;
    });
    if (tab.id === "tab-drill" && !document.getElementById("drill-card").innerHTML) nextDrill();
  }
  tabs.forEach(function (t, i) {
    t.addEventListener("click", function () { selectTab(t); });
    t.addEventListener("keydown", function (e) {
      if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
        var n = tabs[(i + (e.key === "ArrowRight" ? 1 : tabs.length - 1)) % tabs.length];
        selectTab(n); n.focus();
      }
    });
  });

  // ---------- Filtres ----------
  var f = { theme: "all", level: "all", status: "all", q: "" };
  function chipRow(el, items, key) {
    el.innerHTML = "";
    items.forEach(function (it) {
      var b = document.createElement("button");
      b.type = "button"; b.className = "chip";
      b.innerHTML = it.label + (it.n != null ? '<span class="n">' + it.n + "</span>" : "");
      b.setAttribute("aria-pressed", String(f[key] === it.value));
      b.addEventListener("click", function () { f[key] = it.value; renderFilters(); renderList(); });
      el.appendChild(b);
    });
  }
  function renderFilters() {
    chipRow(document.getElementById("f-theme"),
      [{ label: "Tous", value: "all", n: QS.length }].concat(THEMES.map(function (t) { return { label: t.name, value: t.id, n: t.count }; })), "theme");
    chipRow(document.getElementById("f-level"),
      [{ label: "Tous", value: "all" }, { label: "1/3", value: 1 }, { label: "2/3", value: 2 }, { label: "3/3", value: 3 }], "level");
    var nOk = QS.filter(function (q) { return status[q.id] === "ok"; }).length;
    var nAgain = QS.filter(function (q) { return status[q.id] === "again"; }).length;
    chipRow(document.getElementById("f-status"),
      [{ label: "Toutes", value: "all" }, { label: "Pas encore vues", value: "todo", n: QS.length - nOk - nAgain },
       { label: "À revoir", value: "again", n: nAgain }, { label: "Maîtrisées", value: "ok", n: nOk }], "status");
  }
  document.getElementById("q-search").addEventListener("input", function (e) { f.q = norm(e.target.value.trim()); renderList(); });

  function matches(q) {
    if (f.theme !== "all" && q.theme !== f.theme) return false;
    if (f.level !== "all" && q.level !== f.level) return false;
    var s = status[q.id];
    if (f.status === "ok" && s !== "ok") return false;
    if (f.status === "again" && s !== "again") return false;
    if (f.status === "todo" && s) return false;
    if (f.q && f.q.split(/\s+/).some(function (w) { return q._search.indexOf(w) === -1; })) return false;
    return true;
  }

  // ---------- Carte question ----------
  function card(q, opts) {
    var el = document.createElement("article");
    el.className = "q" + (status[q.id] === "ok" ? " done" : "");
    el.innerHTML =
      '<div class="q-head"><span>' + q.id + " · " + themeName[q.theme] + '</span><span class="lvl">Niveau ' + q.level + "/3</span></div>" +
      "<h3>" + q.title + "</h3>" +
      '<div class="q-text">' + q.question + "</div>" +
      '<div class="q-ans" hidden><p class="ans-label">' + q.kind + " :</p>" + q.answer + '<p class="licence">Licence personnelle : ' + escapeHtml(LICENCE) + "</p></div>" +
      (q.trap ? '<div class="q-trap" hidden><p><strong>Piège :</strong></p>' + q.trap + "</div>" : "") +
      '<div class="q-actions">' +
      '<button type="button" class="btn-sm primary js-reveal" aria-expanded="false">Voir le ' + (q.kind === "Trame" ? "trame" : "corrigé") + "</button>" +
      '<button type="button" class="btn-sm ok js-ok" aria-pressed="' + (status[q.id] === "ok") + '">Maîtrisée</button>' +
      '<button type="button" class="btn-sm again js-again" aria-pressed="' + (status[q.id] === "again") + '">À revoir</button>' +
      "</div>";
    if (q.kind === "Trame") el.querySelector(".js-reveal").textContent = "Voir la trame";
    var reveal = el.querySelector(".js-reveal");
    function setOpen(open) {
      el.querySelector(".q-ans").hidden = !open;
      var t = el.querySelector(".q-trap"); if (t) t.hidden = !open;
      reveal.setAttribute("aria-expanded", String(open));
      reveal.textContent = open ? "Masquer" : (q.kind === "Trame" ? "Voir la trame" : "Voir le corrigé");
    }
    el._setOpen = setOpen;
    reveal.addEventListener("click", function () { setOpen(reveal.getAttribute("aria-expanded") !== "true"); });
    function mark(v) {
      status[q.id] = status[q.id] === v ? undefined : v;
      if (!status[q.id]) delete status[q.id];
      save();
      el.querySelector(".js-ok").setAttribute("aria-pressed", String(status[q.id] === "ok"));
      el.querySelector(".js-again").setAttribute("aria-pressed", String(status[q.id] === "again"));
      el.classList.toggle("done", status[q.id] === "ok");
      renderProgress(); renderFilters();
      if (opts && opts.onMark) opts.onMark();
    }
    el.querySelector(".js-ok").addEventListener("click", function () { mark("ok"); });
    el.querySelector(".js-again").addEventListener("click", function () { mark("again"); });
    return el;
  }

  // ---------- Liste ----------
  var allOpen = false;
  function renderList() {
    var list = document.getElementById("qlist");
    list.innerHTML = "";
    var shown = QS.filter(matches);
    document.getElementById("count-line").textContent = shown.length + (shown.length > 1 ? " questions" : " question");
    if (!shown.length) {
      list.innerHTML = '<div class="empty">Aucune question ne correspond à ces filtres.</div>';
      return;
    }
    var frag = document.createDocumentFragment();
    shown.forEach(function (q) { var c = card(q); if (allOpen) c._setOpen(true); frag.appendChild(c); });
    list.appendChild(frag);
  }
  document.getElementById("reveal-all").addEventListener("click", function (e) {
    allOpen = !allOpen;
    e.target.textContent = allOpen ? "Tout replier" : "Tout déplier";
    Array.prototype.forEach.call(document.querySelectorAll("#qlist .q"), function (c) { c._setOpen(allOpen); });
  });

  function renderProgress() {
    var n = QS.filter(function (q) { return status[q.id] === "ok"; }).length;
    document.getElementById("prog-num").textContent = n + " / " + QS.length;
    document.getElementById("prog-bar").style.width = Math.round(100 * n / QS.length) + "%";
  }

  // ---------- Entraînement ----------
  var drillSel = document.getElementById("drill-theme");
  drillSel.innerHTML = '<option value="all">Tous les thèmes</option>' +
    THEMES.map(function (t) { return '<option value="' + t.id + '">' + t.name + "</option>"; }).join("");
  var lastDrill = null;
  function nextDrill() {
    var th = drillSel.value;
    var pool = QS.filter(function (q) { return status[q.id] !== "ok" && (th === "all" || String(q.theme) === th); });
    var box = document.getElementById("drill-card");
    box.innerHTML = "";
    if (!pool.length) {
      box.innerHTML = '<div class="empty">Tu as maîtrisé toutes les questions de ce thème. Choisis-en un autre, ou retire une question des « Maîtrisées » pour la retravailler.</div>';
      return;
    }
    if (pool.length > 1 && lastDrill) pool = pool.filter(function (q) { return q.id !== lastDrill; });
    var q = pool[Math.floor(Math.random() * pool.length)];
    lastDrill = q.id;
    box.appendChild(card(q));
  }
  document.getElementById("drill-next").addEventListener("click", nextDrill);
  drillSel.addEventListener("change", nextDrill);

  // ---------- Glossaire ----------
  function renderGloss(qs) {
    var w = norm(qs || "");
    var rows = GLOSS.filter(function (g) { return !w || norm(g.fr + " " + g.en + " " + g.theme).indexOf(w) !== -1; });
    document.getElementById("g-count").textContent = rows.length + (rows.length > 1 ? " termes" : " terme");
    document.getElementById("g-body").innerHTML = rows.map(function (g) {
      return "<tr><td>" + g.fr + "</td><td>" + g.en + "</td><td>" + g.theme + "</td></tr>";
    }).join("") || '<tr><td colspan="3">Aucun terme ne correspond.</td></tr>';
  }
  document.getElementById("g-search").addEventListener("input", function (e) { renderGloss(e.target.value.trim()); });

  renderFilters(); renderList(); renderProgress(); renderGloss("");
  }
})();
