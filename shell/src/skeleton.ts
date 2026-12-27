(function () {
  var CHIPS = [72, 96, 64, 88, 76, 104, 68];
  function block(cls, w?) {
    var d = document.createElement("div");
    d.className = "block " + cls;
    if (w) d.style.width = w + "px";
    return d;
  }
  function build() {
    var w = window.innerWidth,
      h = window.innerHeight;
    var rail = w >= 600 ? 96 : 0,
      cw = w - rail;
    var wide = cw >= 840,
      pad = wide ? 24 : 16;
    var landscape = cw >= 600 || h < 480;
    var avail = Math.min(cw, 1400) - pad * 2;
    var cols = Math.max(3, Math.floor(avail / 160));
    var rows = cols >= 6 ? 1 : cols >= 4 ? 2 : 3;
    var landTile = wide ? 170 : 136;
    var sdCols = landscape ? Math.floor(avail / (landTile + 6)) + 1 : cols;
    var sdRows = landscape ? 3 : rows;
    var tileCols = Math.max(3, Math.floor((cw - 32) / 160));
    var tile = (cw - 32 - 6 * (tileCols - 1)) / tileCols;
    var carCount = Math.max(2, Math.floor((cw - pad) / (tile + 12))) + 1;
    // Deep-link variant: title and selected tab match the
    // destination, detail and player routes get their own
    // title with no tab selected.
    var route = document.documentElement.dataset.route || "home";
    var titles = { home: "Home", search: "Search", library: "Library", player: "Now playing" };
    var titleEl = document.querySelector("#shell .title");
    if (titleEl) titleEl.textContent = titles[route] || "";
    var tabIndex = { home: 0, search: 1, library: 2 }[route];
    document.querySelectorAll("#shell .item").forEach(function (item, i) {
      item.classList.toggle("sel", tabIndex !== undefined && i % 3 === tabIndex);
    });
    var root = document.getElementById("shell-content");
    if (!root) return; // shell removed on first Compose frame
    root.textContent = "";
    var chips = document.createElement("div");
    chips.className = "chips";
    CHIPS.forEach(function (cw2) {
      chips.appendChild(block("", cw2));
    });
    root.appendChild(chips);
    function shelf(carousel) {
      var s = document.createElement("div");
      s.className = "shelf" + (carousel ? " carousel" : "");
      var t = document.createElement("div");
      t.className = "stitle";
      t.appendChild(block(""));
      s.appendChild(t);
      return s;
    }
    var sd = shelf(false);
    for (var r = 0; r < sdRows; r++) {
      var row = document.createElement("div");
      row.className = "row";
      for (var c = 0; c < sdCols; c++) {
        var t = block("tile");
        if (landscape) {
          t.style.width = landTile + "px";
          t.style.height = landTile + "px";
        } else {
          t.style.flex = "1";
        }
        row.appendChild(t);
      }
      sd.appendChild(row);
    }
    if (!landscape) {
      var sp = document.createElement("div");
      sp.className = "spacer30";
      sd.appendChild(sp);
    }
    root.appendChild(sd);
    for (var i = 0; i < 3; i++) {
      var car = shelf(true);
      var crow = document.createElement("div");
      crow.className = "row";
      for (var j = 0; j < carCount; j++) {
        var item = document.createElement("div");
        item.className = "citem";
        item.style.width = tile + "px";
        item.appendChild(block("tile"));
        item.appendChild(block("l1"));
        item.appendChild(block("l2"));
        crow.appendChild(item);
      }
      car.appendChild(crow);
      root.appendChild(car);
    }
  }
  build();
  var t;
  window.addEventListener("resize", function () {
    clearTimeout(t);
    t = setTimeout(build, 100);
  });
})();
(function () {
  if (window.__metrolistLoadCard === false) {
    var hidden = document.getElementById("load-card");
    if (hidden) hidden.remove();
    window.__loadCardDone = function () {};
    return;
  }
  var start = performance.now(),
    last = Date.now(),
    count = 0,
    bytes = 0,
    done = false;
  var totals =
    window.__LOAD_TOTALS__ && typeof window.__LOAD_TOTALS__ === "object"
      ? window.__LOAD_TOTALS__
      : null;
  var el = function (id) {
    return document.getElementById(id);
  };
  function fmt(b) {
    if (b < 1024) return b + " B";
    var u = ["KB", "MB", "GB"],
      i = -1;
    do {
      b /= 1024;
      i++;
    } while (b >= 1024 && i < 2);
    return b.toFixed(b < 10 ? 1 : 0) + " " + u[i];
  }
  function render() {
    if (done || !el("load-card")) return;
    el("lc-time").textContent = ((performance.now() - start) / 1000).toFixed(1) + "s";
    el("lc-count").textContent = count + (totals ? " / " + totals.files : "") + " resources";
    el("lc-bytes").textContent = fmt(bytes) + (totals ? " / " + fmt(totals.bytes) : "");
    var pct = totals && totals.bytes ? Math.min(100, (bytes / totals.bytes) * 100) : 0;
    el("lc-fill").style.width = pct + "%";
    el("lc-pct").textContent = totals ? Math.floor(pct) + "%" : "";
    if (Date.now() - last > 30000) el("load-card").classList.add("stalled");
  }
  function add(e) {
    count++;
    bytes += e.transferSize || e.encodedBodySize || e.decodedBodySize || 0;
    last = Date.now();
    render();
  }
  try {
    var po = new PerformanceObserver(function (l) {
      l.getEntries().forEach(add);
    });
    po.observe({ type: "resource", buffered: true });
    po.observe({ type: "navigation", buffered: true });
  } catch (e) {}
  window.addEventListener(
    "error",
    function () {
      var c = el("load-card");
      if (c && !done) c.classList.add("stalled");
    },
    true,
  );
  el("lc-retry").addEventListener("click", function () {
    location.reload();
  });
  var iv = setInterval(render, 100);
  render();
  new MutationObserver(function () {
    if (!document.getElementById("shell")) window.__loadCardDone();
  }).observe(document.body, { childList: true });
  window.__loadCardDone = function () {
    done = true;
    clearInterval(iv);
    var c = el("load-card");
    if (!c) return;
    c.classList.add("fade");
    setTimeout(function () {
      c.remove();
    }, 350);
  };
})();

(function () {
  var wco = navigator.windowControlsOverlay;
  function publish() {
    var r = wco && wco.visible ? wco.getTitlebarAreaRect() : { x: 0, y: 0, width: 0, height: 0 };
    window.__titlebarArea = {
      x: r.x,
      y: r.y,
      width: r.width,
      height: r.height,
      visible: !!(wco && wco.visible),
    };
    document.documentElement.style.setProperty("--titlebar-area-width", r.width + "px");
    document.documentElement.style.setProperty("--titlebar-area-height", r.height + "px");
    window.dispatchEvent(new CustomEvent("titlebarareachange", { detail: window.__titlebarArea }));
  }
  if (wco) wco.addEventListener("geometrychange", publish);
  publish();
  // Compose reports interactive title-bar rects (account/search/settings); shell punches no-drag holes.
  window.__setTitlebarNoDragRects = function (rects) {
    var host = document.getElementById("titlebar-no-drag");
    if (!host) return;
    host.textContent = "";
    (rects || []).forEach(function (r) {
      var d = document.createElement("div");
      d.className = "hole";
      d.style.left = r.x + "px";
      d.style.top = r.y + "px";
      d.style.width = r.width + "px";
      d.style.height = r.height + "px";
      host.appendChild(d);
    });
  };
})();
