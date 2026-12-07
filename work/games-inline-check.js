
(function () {
var SEED = JSON.parse(localStorage.getItem("orbit.games.state") || "{}");
var THEME = null;
function applyTheme(v) {
  if (!v) return;
  for (var k in v) { try { document.documentElement.style.setProperty(k, v[k]); } catch (e) {} }
}
applyTheme(THEME);
window.addEventListener("message", function (e) { if (e.data && e.data.t === "arcTheme") applyTheme(e.data.vars); });

var CDN = "https://cdn.jsdelivr.net";
var LIB = CDN + "/gh/skidding-code/truffled-lib@main";
var LIB2 = CDN + "/gh/skidding-code/truffled-lib@lib";
var PLAY = CDN + "/gh/skidding-code/truffled-lib@coi3/index.xhtml";
var zonesURL = LIB + "/zones.json";
var coverURL = LIB + "/covers";
var htmlURL = LIB + "/html";
var VELLA_BIG_TOWER_URL = "https://vella.mom/units/r/games/tglsc/_cdn/assets/applications/content/big-tower-tiny-square/";
var zones = [], cur = null;
var $ = function (id) { return document.getElementById(id); };
// favorites / recents / sort live in the parent (Arc) so they survive reloads
function store(k, v) {
  if (v === undefined) return SEED[k] === undefined ? null : SEED[k];
  SEED[k] = v;
  try { localStorage.setItem("orbit.games.state", JSON.stringify(SEED)); } catch (e) {}
}
function zoneURL(u) { return String(u).replace("{COVER_URL}", coverURL).replace("{HTML_URL}", htmlURL); }
function threaded(z) { return !!(z.special && z.special.indexOf("threads") >= 0); }
function baseFor(url, html) {
  var dir = url.slice(0, url.lastIndexOf("/") + 1);
  var m = /<base\b[^>]*\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(html);
  if (!m) return dir;
  var v = m[1] !== undefined ? m[1] : m[2] !== undefined ? m[2] : m[3];
  try { return new URL(v, dir).href; } catch (e) { return dir; }
}
function withBase(html, url) {
  var tag = '<base href="' + baseFor(url, html) + '">';
  if (/<base\b[^>]*>/i.test(html)) return html.replace(/<base\b[^>]*>/i, tag);
  if (/<head[^>]*>/i.test(html)) return html.replace(/<head[^>]*>/i, function (m) { return m + tag; });
  if (/<html[^>]*>/i.test(html)) return html.replace(/<html[^>]*>/i, function (m) { return m + tag; });
  return tag + html;
}
function getRetry(u, n) {
  return fetch(u).then(function (r) {
    if (r.ok || n <= 0 || (r.status !== 403 && r.status !== 429 && r.status < 500)) return r;
    return new Promise(function (ok) { setTimeout(ok, 900 * (5 - n)); }).then(function () { return getRetry(u, n - 1); });
  }, function (e) {
    if (n <= 0) throw e;
    return new Promise(function (ok) { setTimeout(ok, 900 * (5 - n)); }).then(function () { return getRetry(u, n - 1); });
  });
}
function libGet(u) {
  return getRetry(u, 2).then(function (r) {
    if (r.ok || u.indexOf(LIB + "/") !== 0) return r;
    return getRetry(LIB2 + u.slice(LIB.length), 3);
  }, function (e) {
    if (u.indexOf(LIB + "/") !== 0) throw e;
    return getRetry(LIB2 + u.slice(LIB.length), 3);
  });
}
function warmStatic(html, url) {
  var base = baseFor(url, html), list = [], re = /<(?:script|link)\b[^>]*?\s(?:src|href)\s*=\s*["']?([^"'\s>]+)/gi, m;
  while ((m = re.exec(html)) && list.length < 40) {
    try {
      var u = new URL(m[1], base).href;
      if (u.indexOf(CDN + "/gh/") === 0 && !/\.(png|ico|jpe?g|gif|webp|svg)(\?|$)/i.test(u)) list.push(u);
    } catch (e) {}
  }
  return Promise.all(list.map(function (u) { return getRetry(u, 4).then(function (r) { return r.arrayBuffer(); }).catch(function () {}); }));
}
function getHtml(z) {
  var url = zoneURL(z.url);
  return libGet(url).then(function (r) {
    if (!r.ok) throw new Error(r.status + " " + url);
    return r.text();
  }).then(function (h) {
    h = withBase(h, url);
    return warmStatic(h, url).then(function () { return h; });
  });
}
function card(z) {
  var d = document.createElement("div");
  d.className = "card";
  var img = document.createElement("img");
  img.loading = "lazy";
  img.alt = "";
  if (z.cover) img.src = zoneURL(z.cover);
  var s = document.createElement("span");
  s.textContent = z.name;
  d.appendChild(img);
  d.appendChild(s);
  if (z.special && z.special.length) { var t = document.createElement("i"); t.className = "tag"; t.textContent = z.special[0]; d.appendChild(t); }
  var f = document.createElement("b");
  var favs = store("zfav") || [];
  f.className = "fav" + (favs.indexOf(z.id) >= 0 ? " on" : "");
  f.textContent = "★";
  f.title = "Favorite";
  f.onclick = function (e) {
    e.stopPropagation();
    var fv = (store("zfav") || []).slice();
    var i = fv.indexOf(z.id);
    if (i >= 0) fv.splice(i, 1); else fv.push(z.id);
    store("zfav", fv);
    f.classList.toggle("on", i < 0);
  };
  d.appendChild(f);
  d.onclick = function () { openZone(z); };
  return d;
}
function render() {
  var q = $("q").value.trim().toLowerCase();
  var fl = $("filter").value, so = $("sort").value;
  var favs = store("zfav") || [];
  var list = zones.filter(function (z) {
    if (fl === "fav" && favs.indexOf(z.id) < 0) return false;
    if ((fl === "unity" || fl === "proxy" || fl === "threads") && !(z.special && z.special.indexOf(fl) >= 0)) return false;
    if (!q) return true;
    if (z.name.toLowerCase().indexOf(q) >= 0) return true;
    return (z.altNames || []).some(function (a) { return String(a).toLowerCase().indexOf(q) >= 0; });
  });
  list.sort(so === "name" ? function (a, b) { return a.name.localeCompare(b.name); } : so === "id" ? function (a, b) { return b.id - a.id; } : function (a, b) { return a.id - b.id; });
  var g = $("grid");
  g.textContent = "";
  var frag = document.createDocumentFragment();
  list.forEach(function (z) { frag.appendChild(card(z)); });
  if (!list.length) { var em = document.createElement("div"); em.className = "empty"; em.textContent = fl === "fav" ? "No favorites yet — tap the star on a game." : "No games found."; frag.appendChild(em); }
  g.appendChild(frag);
  $("count").textContent = list.length + " / " + zones.length;
  var rec = (store("zrecent") || []).map(function (id) { return zones.find(function (z) { return z.id === id; }); }).filter(Boolean);
  $("recentWrap").hidden = !rec.length || !!q || fl !== "all";
  $("allSec").hidden = $("recentWrap").hidden;
  var r = $("recent");
  r.textContent = "";
  rec.slice(0, 8).forEach(function (z) { r.appendChild(card(z)); });
}
function writeInto(doc, html) { doc.open(); doc.write(html); doc.close(); }
function gameFrame() {
  var f = document.createElement("iframe");
  f.allow = "autoplay; fullscreen; gamepad; clipboard-read; clipboard-write; pointer-lock";
  f.setAttribute("sandbox", "allow-scripts allow-same-origin allow-forms allow-modals allow-pointer-lock allow-popups allow-popups-to-escape-sandbox allow-downloads allow-presentation allow-orientation-lock");
  f.setAttribute("allowfullscreen", "");
  return f;
}
function threadFrame(z) {
  var f = document.createElement("iframe");
  f.allow = "cross-origin-isolated; autoplay; fullscreen; gamepad; clipboard-read; clipboard-write; pointer-lock";
  f.setAttribute("allowfullscreen", "");
  f.src = PLAY + "?g=" + z.id;
  return f;
}
window.addEventListener("message", function (e) {
  if (!e.data || e.data.tz !== "no-coi" || !cur || document.getElementById("note")) return;
  var n = document.createElement("div");
  n.id = "note";
  n.innerHTML = "<div>This game needs SharedArrayBuffer, which this browser only allows when the game has the whole tab.<br><a target=\"_blank\" rel=\"noopener\">Open in a new tab</a><button>Keep it here</button></div>";
  n.querySelector("a").href = PLAY + "?g=" + cur.id;
  n.querySelector("button").onclick = function () { n.remove(); };
  $("vbox").appendChild(n);
});
function openZone(z) {
  if (/^https?:/i.test(z.url)) {
    var externalRecent = (store("zrecent") || []).filter(function (id) { return id !== z.id; });
    externalRecent.unshift(z.id);
    store("zrecent", externalRecent.slice(0, 16));
    parent.postMessage({ t: "orbit:proxy", url: z.url }, "*");
    return;
  }
  cur = z;
  var rec = (store("zrecent") || []).filter(function (id) { return id !== z.id; });
  rec.unshift(z.id);
  store("zrecent", rec.slice(0, 16));
  $("vname").textContent = z.name;
  var box = $("vbox");
  box.innerHTML = '<div id="vload"><i class="fas fa-circle-notch fa-spin"></i>Loading ' + "game…</div>";
  $("viewer").classList.add("open");
  document.body.style.overflow = "hidden";
  if (threaded(z)) {
    box.textContent = "";
    box.appendChild(threadFrame(z));
    return;
  }
  var f = gameFrame();
  box.appendChild(f);
  getHtml(z).then(function (html) {
    if (cur !== z) return;
    var l = $("vload"); if (l) l.remove();
    writeInto(f.contentDocument, html);
    try { f.contentWindow.focus(); } catch (e) {}
  }).catch(function (e) { box.textContent = "Failed to load: " + e.message; box.style.cssText = "display:flex;align-items:center;justify-content:center;color:var(--err)"; });
}
function closeZone() {
  cur = null;
  $("vbox").textContent = "";
  $("vbox").style.cssText = "";
  $("viewer").classList.remove("open");
  document.body.style.overflow = "";
}
$("vclose").onclick = closeZone;
$("vreload").onclick = function () { if (cur) openZone(cur); };
$("vfull").onclick = function () { var f = $("vbox").querySelector("iframe"); if (f && f.requestFullscreen) f.requestFullscreen(); };
$("vblank").onclick = function () {
  if (!cur) return;
  if (threaded(cur)) { window.open(PLAY + "?g=" + cur.id, "_blank"); return; }
  var w = window.open("about:blank", "_blank");
  if (!w) return alert("Popup blocked");
  getHtml(cur).then(function (h) { writeInto(w.document, h); });
};
$("vdl").onclick = function () {
  if (!cur) return;
  var z = cur;
  getHtml(z).then(function (h) {
    var a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([h], { type: "text/html" }));
    a.download = z.name + ".html";
    document.body.appendChild(a);
    a.click();
    a.remove();
  });
};
$("q").oninput = render;
$("filter").onchange = render;
$("sort").onchange = function () { store("zsort", $("sort").value); render(); };
document.addEventListener("keydown", function (e) { if (e.key === "Escape" && cur && !document.fullscreenElement) closeZone(); });
var savedSort = store("zsort");
if (savedSort) $("sort").value = savedSort;
libGet(zonesURL).then(function (r) { return r.json(); }).then(function (j) {
  zones = j;
  var bigTower = zones.find(function (z) { return z.key === "games__btts" || z.name.toLowerCase() === "big tower tiny square"; });
  if (bigTower) {
    bigTower.url = VELLA_BIG_TOWER_URL;
    bigTower.special = ["proxy"];
    bigTower.altNames = (bigTower.altNames || []).concat(["Big Tower Tiny Square Vella"]);
  } else {
    zones.push({ id: 1000000, name: "Big Tower Tiny Square", cover: CDN + "/gh/skidding-code/truffled-lib@l001/covers/62.webp", url: VELLA_BIG_TOWER_URL, key: "games__btts_vella", special: ["proxy"], altNames: ["Big Tower Tiny Square Vella"] });
  }
  $("msg").remove();
  render();
}).catch(function (e) { $("msg").innerHTML = '<i class="fas fa-triangle-exclamation" style="color:var(--err)"></i>Failed to load games: ' + String(e.message).replace(/</g, "&lt;"); });
})();
