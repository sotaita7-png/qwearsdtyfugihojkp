
(function () {
var SEED = JSON.parse(localStorage.getItem("orbit.movies.state") || "{}");
var THEME = null;
function applyTheme(v) { if (!v) return; for (var k in v) { try { document.documentElement.style.setProperty(k, v[k]); } catch (e) {} } }
applyTheme(THEME);
var $ = function (id) { return document.getElementById(id); };
function store(k, v) {
  if (v === undefined) return SEED[k] === undefined ? null : SEED[k];
  SEED[k] = v;
  try { localStorage.setItem("orbit.movies.state", JSON.stringify(SEED)); } catch (e) {}
}
function el(tag, cls, html) { var e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; }
function esc(s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }

// ---- catalog requests and same-origin poster loading ----
var pend = {}, pid = 0;
window.addEventListener("message", function (e) {
  var d = e.data;
  if (!d) return;
  if (d.t === "arcTheme") { applyTheme(d.vars); return; }
  if (d.t === "moviesFetchRes" && pend[d.id]) { var p = pend[d.id]; delete pend[d.id]; d.ok ? p.res(d) : p.rej(new Error("HTTP " + d.status)); }
});
function viaParent(u, bin) {
  return fetch(u).then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return bin ? r.arrayBuffer().then(function (buf) { return { buf: buf, mime: r.headers.get("content-type") }; }) : r.text().then(function (text) { return { text: text }; }); });
}
function timeout(p, ms) { return Promise.race([p, new Promise(function (_, rej) { setTimeout(function () { rej(new Error("timeout")); }, ms); })]); }
var cache = {};
function jget(u) {
  if (cache[u]) return Promise.resolve(cache[u]);
  return timeout(fetch(u).then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); }), 6000)
    .catch(function () { return viaParent(u).then(function (d) { return JSON.parse(d.text); }); })
    .then(function (j) { cache[u] = j; return j; });
}
function img(src, alt) {
  var i = new Image(); i.alt = alt || ""; i.loading = "lazy";
  i.onerror = function () { i.remove(); };
  i.src = "/media/image?src=" + encodeURIComponent(src);
  return i;
}

// ---- servers (edit these if a host changes domain) ----
var MS = [
  { n: "VidLink", m: function (tmdbId) { return "https://vidlink.pro/movie/" + tmdbId; }, t: function (tmdbId, s, e) { return "https://vidlink.pro/tv/" + tmdbId + "/" + s + "/" + e; } }
];
var AS = [
  { n: "MegaPlay", a: function (id, ep, l) { return "https://megaplay.buzz/stream/mal/" + id + "/" + ep + "/" + l; } },
  { n: "VidLink", a: function (id, ep, l) { return "https://vidlink.pro/anime/" + id + "/" + ep + "/" + l; } }
];
var GENRES = ["Action", "Adventure", "Animation", "Comedy", "Crime", "Documentary", "Drama", "Family", "Fantasy", "Horror", "Mystery", "Romance", "Sci-Fi", "Thriller", "War", "Western"];
var ASORT = [["bypopularity", "Most popular"], ["airing", "Airing now"], ["favorite", "Fan favorites"], ["upcoming", "Upcoming"]];

// ---- state ----
var tab = "movies", items = [], page = 0, more = false, busy = 0, cur = null;
function sel() { return $("sel").value; }

function setSel() {
  var s = $("sel"); s.textContent = "";
  if (tab === "anime") ASORT.forEach(function (o) { s.appendChild(new Option(o[1], o[0])); });
  else { s.appendChild(new Option("All genres", "")); GENRES.forEach(function (g) { s.appendChild(new Option(g, g)); }); }
}
function normC(m, kind) {
  return { kind: kind, id: m.id, tmdbId: Number(m.moviedb_id || m.tmdb_id || m.tmdbId) || null, title: m.name, poster: m.poster, year: (m.releaseInfo || m.year || "").toString().slice(0, 4), rating: m.imdbRating, desc: m.description };
}
function normA(a) {
  return { kind: "anime", id: a.mal_id, title: a.title_english || a.title, poster: a.images && a.images.jpg && (a.images.jpg.large_image_url || a.images.jpg.image_url), year: a.year || (a.aired && a.aired.prop && a.aired.prop.from && a.aired.prop.from.year) || "", rating: a.score, desc: a.synopsis, eps: a.episodes, type: a.type };
}
function load(reset) {
  if (reset) { items = []; page = 0; $("grid").textContent = ""; $("more").hidden = true; }
  var my = ++busy, q = $("q").value.trim(), url, kind = tab === "series" ? "series" : "movie";
  if (tab === "anime") {
    var pg = page + 1;
    url = q ? "https://api.jikan.moe/v4/anime?q=" + encodeURIComponent(q) + "&sfw=true&order_by=members&sort=desc&page=" + pg
            : "https://api.jikan.moe/v4/top/anime?filter=" + sel() + "&sfw=true&page=" + pg;
  } else {
    var ex = []; if (q) ex.push("search=" + encodeURIComponent(q)); else if (sel()) ex.push("genre=" + encodeURIComponent(sel()));
    if (page) ex.push("skip=" + page * 20 + (q ? "" : ""));
    url = "https://v3-cinemeta.strem.io/catalog/" + kind + "/top" + (ex.length ? "/" + ex.join("&") : "") + ".json";
  }
  $("stitle").textContent = q ? "Results for “" + q + "”" : (tab === "anime" ? ASORT.filter(function (o) { return o[0] === sel(); })[0][1] : (sel() || "Popular"));
  if (!items.length) $("grid").innerHTML = '<div class="empty"><i class="fas fa-circle-notch fa-spin"></i> Loading…</div>';
  jget(url).then(function (j) {
    if (my !== busy) return;
    var list, seen = {};
    items.forEach(function (x) { seen[x.id] = 1; });
    if (tab === "anime") { list = (j.data || []).map(normA); more = !!(j.pagination && j.pagination.has_next_page); }
    else { list = (j.metas || []).map(function (m) { return normC(m, kind); }); more = list.length >= 20 && !q; }
    list = list.filter(function (x) { if (seen[x.id]) return false; seen[x.id] = 1; return true; });
    items = items.concat(list); page++;
    draw();
  }).catch(function () {
    if (my !== busy) return;
    if (!items.length) $("grid").innerHTML = '<div class="empty">Couldn\'t load the catalog. Check your connection and try again.</div>';
  });
}
function card(it, h) {
  var c = el("div", "card" + (it.kind === "anime" ? " anime" : ""));
  var p = el("div", "poster", '<i class="fas ' + (it.kind === "anime" ? "fa-torii-gate" : "fa-film") + '"></i>');
  if (it.poster) p.appendChild(img(it.poster, it.title));
  if (it.rating) p.appendChild(el("span", "badge", '<i class="fas fa-star" style="font-size:9px"></i> ' + esc(Number(it.rating).toFixed(1))));
  p.appendChild(el("div", "play", '<i class="fas fa-play"></i>'));
  c.appendChild(p);
  var b = el("div", "cb");
  b.appendChild(el("div", "nm", esc(it.title)));
  b.appendChild(el("div", "sub", h ? (it.kind === "movie" ? "Resume" : (it.kind === "anime" ? "Episode " + h.e : "S" + h.s + " · E" + h.e)) : esc(it.year || (it.type || ""))));
  c.appendChild(b);
  if (h) c.appendChild(el("div", "prog", "<b></b>"));
  c.onclick = function () { openItem(it, h); };
  return c;
}
function draw() {
  var g = $("grid"); g.textContent = "";
  var f = document.createDocumentFragment();
  items.forEach(function (it) { f.appendChild(card(it)); });
  if (!items.length) f.appendChild(el("div", "empty", "Nothing found."));
  g.appendChild(f);
  $("more").hidden = !more;
}
function drawCont() {
  var h = (store("mhist") || []).filter(function (x) { return x.kind === (tab === "anime" ? "anime" : tab === "series" ? "series" : "movie"); });
  $("cont").hidden = !h.length || !!$("q").value.trim();
  var r = $("crow"); r.textContent = "";
  h.forEach(function (x) { r.appendChild(card(x, x)); });
}

// ---- watch view ----
function embedFor(c) {
  if (c.it.kind === "anime") return AS[c.srv % AS.length].a(c.it.id, c.e, c.lang);
  var s = MS[c.srv % MS.length];
  if (!c.it.tmdbId) return "";
  return c.it.kind === "movie" ? s.m(c.it.tmdbId) : s.t(c.it.tmdbId, c.s, c.e);
}
function openItem(it, h) {
  cur = { it: it, srv: it.kind === "anime" ? (store("msrv") || 0) % AS.length : 0, s: h ? h.s : 1, e: h ? h.e : 1, lang: store("mlang") || "sub", eps: [], seasons: [] };
  $("lists").hidden = true; $("watch").hidden = false; window.scrollTo(0, 0);
  $("wt").textContent = it.title;
  $("wm").textContent = [it.kind === "anime" ? (it.type || "Anime") : it.kind === "movie" ? "Movie" : "TV Show", it.year, it.rating ? "★ " + Number(it.rating).toFixed(1) : ""].filter(Boolean).join(" · ");
  $("wd").textContent = it.desc || "";
  $("epbox").hidden = it.kind === "movie";
  $("eg").textContent = ""; $("eps").hidden = true;
  if (it.kind === "series") {
    jget("https://v3-cinemeta.strem.io/meta/series/" + it.id + ".json").then(function (j) {
      if (!cur || cur.it !== it) return;
      var m = j.meta || {}; it.tmdbId = it.tmdbId || Number(m.moviedb_id || m.tmdb_id || m.tmdbId) || null; if (!it.desc && m.description) $("wd").textContent = m.description;
      cur.eps = (m.videos || []).filter(function (v) { return v.season > 0; }).map(function (v) { return { s: v.season, e: v.episode != null ? v.episode : v.number, t: v.name || v.title }; });
      var ss = {}; cur.eps.forEach(function (x) { ss[x.s] = 1; });
      cur.seasons = Object.keys(ss).map(Number).sort(function (a, b) { return a - b; });
      if (!cur.seasons.length) cur.seasons = [1];
      if (cur.seasons.indexOf(cur.s) < 0) cur.s = cur.seasons[0];
      drawEps();
      if (!cur.it.tmdbId) showProviderError(); else play();
    }).catch(function () {
      if (!cur || cur.it !== it) return;
      cur.seasons = [1]; drawEps();
      if (it.tmdbId) play(); else showProviderError();
    });
  } else if (it.kind === "movie") {
    if (it.tmdbId) play();
    else jget("https://v3-cinemeta.strem.io/meta/movie/" + it.id + ".json").then(function (j) {
      if (cur && cur.it === it) {
        it.tmdbId = Number(j.meta && (j.meta.moviedb_id || j.meta.tmdb_id || j.meta.tmdbId)) || null;
        if (it.tmdbId) play(); else showProviderError();
      }
    }).catch(showProviderError);
  } else if (it.kind === "anime") {
    var n = it.eps;
    if (n) { cur.n = n; drawEps(); }
    else { cur.n = 0; countEps(1).then(drawEps); }
    play();
  }
}
function showProviderError() {
  $("pl").textContent = "VidLink needs a TMDB ID, but Cinemeta did not provide one for this title.";
}
function countEps(pg) {
  var c = cur;
  return jget("https://api.jikan.moe/v4/anime/" + c.it.id + "/episodes?page=" + pg).then(function (j) {
    c.n = (c.n || 0) + (j.data || []).length;
    if (j.pagination && j.pagination.has_next_page && pg < 10) return countEps(pg + 1);
  }).catch(function () { if (!c.n) c.n = 12; });
}
function drawEps() {
  var c = cur, g = $("eg"), sl = $("eps"); g.textContent = "";
  if (c.it.kind === "series") {
    $("eph").textContent = "Episodes";
    sl.hidden = false; sl.textContent = "";
    c.seasons.forEach(function (s) { sl.appendChild(new Option("Season " + s, s)); });
    sl.value = c.s; sl.onchange = function () { c.s = +sl.value; c.e = 1; drawEps(); play(); };
    var list = c.eps.filter(function (x) { return x.s === c.s; });
    if (!list.length) list = [{ s: c.s, e: 1 }];
    list.forEach(function (x) { var b = el("button", c.e === x.e ? "on" : "", x.e); b.title = x.t || ""; b.onclick = function () { c.e = x.e; drawEps(); play(); }; g.appendChild(b); });
    g.className = "eg";
  } else {
    var n = c.n || 12;
    $("eph").textContent = n + " episodes";
    sl.textContent = "";
    if (n > 100) {
      sl.hidden = false;
      for (var a = 1; a <= n; a += 100) sl.appendChild(new Option(a + "–" + Math.min(n, a + 99), a));
      if (c.rs == null || c.e < c.rs || c.e > c.rs + 99) c.rs = Math.floor((c.e - 1) / 100) * 100 + 1;
      sl.value = c.rs; sl.onchange = function () { c.rs = +sl.value; drawEps(); };
    } else { sl.hidden = true; c.rs = 1; }
    for (var i = c.rs; i <= Math.min(n, c.rs + 99); i++) (function (i) { var b = el("button", c.e === i ? "on" : "", i); b.onclick = function () { c.e = i; drawEps(); play(); }; g.appendChild(b); })(i);
    g.className = "eg an";
  }
  drawNav();
}
function drawNav() {
  var c = cur, nv = $("nav"), sv = $("srv"); nv.textContent = ""; sv.textContent = "";
  sv.appendChild(el("span", "lbl", "Server"));
  (c.it.kind === "anime" ? AS : MS).forEach(function (s, i) {
    var b = el("button", "btn ghost sm" + (c.srv === i ? " on" : ""), esc(s.n));
    b.onclick = function () { c.srv = i; store("msrv", i); drawNav(); play(true); };
    sv.appendChild(b);
  });
  if (c.it.kind === "anime") ["sub", "dub"].forEach(function (l) {
    var b = el("button", "btn ghost sm" + (c.lang === l ? " on" : ""), l.toUpperCase());
    b.onclick = function () { c.lang = l; store("mlang", l); drawNav(); play(true); };
    sv.appendChild(b);
  });
  var px = el("button", "btn ghost sm", '<i class="fas fa-shield-halved"></i>Via Orbit proxy');
  px.onclick = function () { go(false); };
  var nt = el("button", "btn ghost sm", '<i class="fas fa-up-right-from-square"></i>New tab');
  nt.onclick = function () { go(true); };
  nv.appendChild(px); nv.appendChild(nt);
  if (c.it.kind !== "movie") {
    var pv = el("button", "btn ghost sm", '<i class="fas fa-backward-step"></i>Prev'), nx = el("button", "btn sm", 'Next<i class="fas fa-forward-step"></i>');
    pv.onclick = function () { step(-1); }; nx.onclick = function () { step(1); };
    nv.insertBefore(nx, nv.firstChild); nv.insertBefore(pv, nv.firstChild);
  }
}
function step(d) {
  var c = cur;
  if (c.it.kind === "anime") { var n = Math.max(1, Math.min(c.n || 999, c.e + d)); if (n === c.e) return; c.e = n; }
  else {
    var list = c.eps.filter(function (x) { return x.s === c.s; }), i = -1;
    list.forEach(function (x, k) { if (x.e === c.e) i = k; });
    var nx = list[i + d];
    if (nx) c.e = nx.e;
    else { var si = c.seasons.indexOf(c.s) + d; if (si < 0 || si >= c.seasons.length) return; c.s = c.seasons[si]; var l2 = c.eps.filter(function (x) { return x.s === c.s; }); c.e = l2.length ? (d > 0 ? l2[0].e : l2[l2.length - 1].e) : 1; }
  }
  drawEps(); play();
}
function play() {
  var c = cur, pl = $("pl");
  if (c.it.kind !== "anime" && !c.it.tmdbId) { showProviderError(); return; }
  pl.innerHTML = '<i class="fas fa-circle-notch fa-spin"></i>';
  var f = document.createElement("iframe");
  f.setAttribute("allow", "autoplay; fullscreen; encrypted-media; picture-in-picture");
  f.setAttribute("allowfullscreen", ""); f.referrerPolicy = "origin";
  f.src = embedFor(c);
  pl.appendChild(f);
  var h = (store("mhist") || []).filter(function (x) { return !(x.kind === c.it.kind && x.id === c.it.id); });
  h.unshift({ kind: c.it.kind, id: c.it.id, tmdbId: c.it.tmdbId, title: c.it.title, poster: c.it.poster, year: c.it.year, rating: c.it.rating, desc: c.it.desc, eps: c.it.eps, type: c.it.type, s: c.s, e: c.e, ts: Date.now() });
  store("mhist", h.slice(0, 20));
  if (c.it.kind === "anime") $("wm").textContent = [c.it.type || "Anime", "Episode " + c.e, c.it.year].filter(Boolean).join(" · ");
  else if (c.it.kind === "series") $("wm").textContent = ["TV Show", "S" + c.s + " E" + c.e, c.it.year].filter(Boolean).join(" · ");
}
function go(nt) { try { parent.postMessage({ t: "orbit:proxy", url: embedFor(cur), newTab: !!nt }, "*"); } catch (e) {} }
function closeWatch() { if ($("watch").hidden) return; $("pl").textContent = ""; $("watch").hidden = true; $("lists").hidden = false; cur = null; drawCont(); }

// ---- wiring ----
$("seg").onclick = function (e) {
  var b = e.target.closest("button"); if (!b || b.dataset.t === tab) return;
  tab = b.dataset.t; closeWatch();
  [].forEach.call($("seg").children, function (x) { x.classList.toggle("on", x === b); });
  $("q").placeholder = tab === "anime" ? "Search anime" : tab === "series" ? "Search TV shows" : "Search movies";
  setSel(); drawCont(); load(true);
};
var qt; $("q").oninput = function () { clearTimeout(qt); qt = setTimeout(function () { closeWatch(); drawCont(); load(true); }, 350); };
$("sel").onchange = function () { load(true); };
$("more").onclick = function () { load(false); };
$("back").onclick = closeWatch;
document.addEventListener("keydown", function (e) { if (e.key === "Escape") closeWatch(); });
setSel(); drawCont(); load(true);
})();
