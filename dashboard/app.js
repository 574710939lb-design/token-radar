// Token Launch Radar dashboard. No network: all data comes from data.js.
(function () {
  "use strict";
  var B = window.BOARD;
  var rows = B.rows;
  var state = { q: "", cat: "", wl: false, all: false, sortK: "rank", sortDir: 1, sel: null };

  function $(id) { return document.getElementById(id); }
  function money(n) {
    if (n >= 1e9) return "$" + (n / 1e9).toFixed(2) + "B";
    if (n >= 1e6) return "$" + (n / 1e6).toFixed(1) + "M";
    if (n >= 1e3) return "$" + (n / 1e3).toFixed(1) + "K";
    return "$" + n;
  }
  function pct(x) { return x === null || x === undefined ? "—" : (x > 0 ? "+" : "") + x.toFixed(2) + "%"; }
  function esc(s) {
    return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  }

  // Header + category list.
  $("asof").textContent = B.snapshot_as_of;
  var f = B.model.comps_fit;
  $("model-line").textContent =
    "Model: log(mcap) = " + f.intercept + " + " + f.slope + " x log(TVL) fitted on " + f.n +
    " traded protocols (R2 " + f.r2 + "); launch odds are shrunk cohort rates; " +
    rows.length + " rows, " + rows.filter(function (r) { return r.watchlist; }).length +
    " from the watchlist. Snapshot " + B.snapshot_as_of + ".";
  var cats = {};
  rows.forEach(function (r) { cats[r.category || "—"] = 1; });
  Object.keys(cats).sort().forEach(function (c) {
    var o = document.createElement("option");
    o.value = c === "—" ? "" : c;
    o.textContent = c;
    $("cat").appendChild(o);
  });

  function filtered() {
    var q = state.q.trim().toLowerCase();
    var out = rows.filter(function (r) {
      if (state.wl && !r.watchlist) return false;
      if (state.cat && (r.category || "") !== state.cat) return false;
      if (q && (r.name + " " + r.slug).toLowerCase().indexOf(q) === -1) return false;
      return true;
    });
    var k = state.sortK, d = state.sortDir;
    out.sort(function (a, b) {
      var av = a[k], bv = b[k];
      if (av === null || av === undefined) return 1;
      if (bv === null || bv === undefined) return -1;
      if (typeof av === "string") return av.localeCompare(bv) * d;
      return (av - bv) * d;
    });
    return out;
  }

  function render() {
    var list = filtered();
    var shown = state.all ? list : list.slice(0, 20);
    var tb = $("rows");
    tb.innerHTML = "";
    shown.forEach(function (r) {
      var tr = document.createElement("tr");
      if (state.sel === r.slug) tr.className = "sel";
      var ch = r.change_7d;
      tr.innerHTML =
        "<td class=\"num\">" + r.rank + (r.watchlist ? ' <span class="wl" title="Watchlist">★</span>' : "") + "</td>" +
        "<td>" + esc(r.name) + "</td>" +
        "<td>" + esc(r.category || "—") + "</td>" +
        "<td>" + esc(r.chains.slice(0, 3).join(", ")) + "</td>" +
        "<td class=\"num\">" + money(r.tvl_usd) + "</td>" +
        "<td class=\"num " + (ch === null ? "" : ch >= 0 ? "pos" : "neg") + "\">" + pct(ch) + "</td>" +
        "<td class=\"num\">" + Math.round(r.launch_odds * 100) + "%</td>" +
        "<td class=\"num\">" + money(r.implied_value_usd) + "</td>" +
        "<td>" + ["unhyped", "demand", "tradability"].map(function (k) {
          return "<span class=\"bar\"><i style=\"width:" + r.scores[k] + "%\"></i></span>" + r.scores[k];
        }).join(" ") + "</td>";
      tr.addEventListener("click", function () { select(r.slug); });
      tb.appendChild(tr);
    });
    $("empty").hidden = list.length !== 0;
    $("count").textContent = "Showing " + shown.length + " of " + list.length +
      " matching (" + rows.length + " rows total)";
    $("toggle-all").textContent = state.all ? "Show top 20" : "Show all " + list.length;
    if (state.sel) showDetail(state.sel);
  }

  function showDetail(slug) {
    var r = null;
    for (var i = 0; i < rows.length; i++) if (rows[i].slug === slug) { r = rows[i]; break; }
    var box = $("detail");
    if (!r) { box.hidden = true; return; }
    box.hidden = false;
    $("d-name").textContent = "#" + r.rank + " " + r.name + (r.watchlist ? " ★ Watchlist" : "");
    $("d-meta").textContent = (r.category || "No category") + " · " + r.chains.join(", ") +
      " · TVL " + money(r.tvl_usd) + " · 7d " + pct(r.change_7d) +
      " · listed " + (r.listed_at || "unknown") + " · records no token";
    $("d-model").innerHTML =
      "<dt>Implied value</dt><dd>" + money(r.implied_value_usd) + "</dd>" +
      "<dt>Comps value from TVL</dt><dd>" + money(r.implied_raw_usd) + "</dd>" +
      "<dt>Launch odds</dt><dd>" + Math.round(r.launch_odds * 100) + "% (cohort: " +
      esc(r.category || "Unknown") + ", age bucket)</dd>" +
      "<dt>7-day growth tilt</dt><dd>x" + r.growth_factor.toFixed(3) + "</dd>";
    $("d-scores").innerHTML = ["unhyped", "demand", "tradability"].map(function (k) {
      var label = { unhyped: "Unhyped", demand: "Real demand", tradability: "Tradability" }[k];
      return "<p>" + label + ": <span class=\"bar\"><i style=\"width:" + r.scores[k] + "%\"></i></span>" +
        r.scores[k] + " / 100</p>";
    }).join("");
    var ol = $("d-steps");
    ol.innerHTML = "";
    r.farm_steps.forEach(function (s) {
      var li = document.createElement("li");
      li.textContent = s;
      ol.appendChild(li);
    });
  }

  function select(slug) {
    state.sel = slug;
    writeHash();
    render();
    var box = $("detail");
    if (box && !box.hidden) box.scrollIntoView({ block: "nearest" });
  }

  function writeHash() {
    var parts = [];
    if (state.sel) parts.push("detail=" + encodeURIComponent(state.sel));
    if (state.wl) parts.push("watchlist=1");
    if (state.cat) parts.push("category=" + encodeURIComponent(state.cat));
    if (state.all) parts.push("view=all");
    history.replaceState(null, "", parts.length ? "#" + parts.join("&") : "#");
  }

  function readHash() {
    state.sel = null; state.wl = false; state.cat = ""; state.all = false;
    var h = location.hash.replace(/^#/, "");
    h.split("&").forEach(function (kv) {
      var p = kv.split("=");
      if (p[0] === "detail" && p[1]) state.sel = decodeURIComponent(p[1]);
      if (p[0] === "watchlist") state.wl = p[1] === "1";
      if (p[0] === "category" && p[1]) state.cat = decodeURIComponent(p[1]);
      if (p[0] === "view" && p[1] === "all") state.all = true;
    });
    $("wl").checked = state.wl;
    $("cat").value = state.cat;
  }

  $("q").addEventListener("input", function (e) { state.q = e.target.value; render(); });
  $("cat").addEventListener("change", function (e) { state.cat = e.target.value; writeHash(); render(); });
  $("wl").addEventListener("change", function (e) { state.wl = e.target.checked; writeHash(); render(); });
  $("toggle-all").addEventListener("click", function () { state.all = !state.all; writeHash(); render(); });
  $("d-close").addEventListener("click", function () { state.sel = null; writeHash(); render(); });
  document.querySelectorAll("#board th[data-k]").forEach(function (th) {
    th.addEventListener("click", function () {
      var k = th.getAttribute("data-k");
      if (state.sortK === k) state.sortDir = -state.sortDir;
      else { state.sortK = k; state.sortDir = k === "rank" ? 1 : -1; }
      render();
    });
  });

  window.addEventListener("hashchange", function () {
    readHash();
    render();
    if (state.sel) {
      var d = $("detail");
      if (d && !d.hidden) d.scrollIntoView();
    }
  });

  readHash();
  render();
  if (state.sel) {
    var d = $("detail");
    if (d && !d.hidden) d.scrollIntoView();
  }
})();
