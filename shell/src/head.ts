window.__BUILD_HASH__ = "__NEONPOLIS_BUILD_HASH__";
window.__LOAD_TOTALS__ = "__NEONPOLIS_LOAD_TOTALS__";
window.__metrolistLoadCard = (function () {
  var current = window.__BUILD_HASH__;
  var updating = false;
  try {
    updating = new URL(window.location.href).searchParams.has("_update");
  } catch (e) {}
  var cachedBuild = null;
  try {
    cachedBuild = localStorage.getItem("metrolist-cached-build");
  } catch (e) {}
  var controlled = !!(navigator.serviceWorker && navigator.serviceWorker.controller);
  var show =
    updating ||
    !current ||
    current.indexOf("__NEONPOLIS") === 0 ||
    !controlled ||
    cachedBuild !== current;
  if (!show) document.documentElement.classList.add("load-card-off");
  function record() {
    if (!current || current.indexOf("__NEONPOLIS") === 0) return;
    var controller = navigator.serviceWorker && navigator.serviceWorker.controller;
    if (!controller || !window.caches || !window.MessageChannel) return;
    var channel = new MessageChannel();
    channel.port1.onmessage = function (e) {
      if (!e.data || e.data.build !== current) return;
      caches
        .has("metrolist-precache-" + current)
        .then(function (has) {
          if (has)
            try {
              localStorage.setItem("metrolist-cached-build", current);
            } catch (err) {}
        })
        .catch(function () {});
    };
    try {
      controller.postMessage({ type: "GET_BUILD" }, [channel.port2]);
    } catch (e) {}
  }
  if ("serviceWorker" in navigator) {
    record();
    navigator.serviceWorker.addEventListener("controllerchange", record);
  }
  return show;
})();
// Capture the install prompt before the bundle boots:
// beforeinstallprompt can fire while Wasm still loads,
// and an unhandled event is gone for the session. The
// app polls the stash and offers Install beside the
// update prompt; without this the only affordance was
// the browser chrome, which iOS Safari does not have.
window.__metrolistInstallPrompt = null;
window.addEventListener("beforeinstallprompt", function (e) {
  e.preventDefault();
  window.__metrolistInstallPrompt = e;
});
window.addEventListener("appinstalled", function () {
  window.__metrolistInstallPrompt = null;
});
(function () {
  try {
    var u = new URL(window.location.href);
    if (u.searchParams.has("_update")) {
      u.searchParams.delete("_update");
      window.history.replaceState(window.history.state, "", u);
    }
  } catch (e) {}
  if (!("serviceWorker" in navigator)) return;
  var current = window.__BUILD_HASH__;
  var applying = false;
  window.__metrolistApplyUpdate = function () {
    if (applying) return;
    applying = true;
    window.__metrolistApplying = true;
    var worker = window.__metrolistSwWaiting;
    function reloadBusted() {
      var url = new URL(window.location.href);
      url.searchParams.set("_update", Date.now().toString(36));
      window.location.replace(url);
    }
    var reloaded = false;
    function reloadOnce() {
      if (reloaded) return;
      reloaded = true;
      reloadBusted();
    }
    navigator.serviceWorker.addEventListener("controllerchange", reloadOnce);
    function purge() {
      if (!window.caches) return Promise.resolve();
      return caches
        .keys()
        .then(function (names) {
          return Promise.all(
            names
              .filter(function (n) {
                return n.indexOf("metrolist-") === 0 && n !== "metrolist-artwork-v1";
              })
              .map(function (n) {
                return caches.delete(n);
              }),
          );
        })
        .catch(function () {});
    }
    var hasWaiting = worker && worker.postMessage && worker !== window.__metrolistSwReloadStub;
    (hasWaiting ? Promise.resolve() : purge()).then(function () {
      if (hasWaiting) {
        worker.postMessage({ type: "SKIP_WAITING" });
        setTimeout(reloadOnce, 3000);
      } else reloadOnce();
    });
  };
  if (!current || current.indexOf("__NEONPOLIS") === 0) return;
  window.__metrolistUpdateTarget = null;
  window.__metrolistUpdateReady = false;
  function flag(worker, target) {
    window.__metrolistSwUpdate = true;
    if (target) window.__metrolistUpdateTarget = target;
    if (worker) window.__metrolistUpdateReady = true;
    if (
      !worker &&
      window.__metrolistUpdateReady &&
      window.__metrolistSwWaiting &&
      window.__metrolistSwWaiting !== window.__metrolistSwReloadStub
    )
      return;
    // No waiting worker: applying the prompt reloads. The
    // prompt's apply path posts SKIP_WAITING to this object.
    window.__metrolistSwReloadStub = {
      postMessage: function () {
        window.__metrolistApplyUpdate();
      },
    };
    window.__metrolistSwWaiting = worker || window.__metrolistSwReloadStub;
  }
  function watch(reg, target) {
    if (reg.waiting && navigator.serviceWorker.controller) flag(reg.waiting, target);
    reg.addEventListener("updatefound", function () {
      var w = reg.installing;
      if (!w) return;
      w.addEventListener("statechange", function () {
        if (w.state === "installed" && navigator.serviceWorker.controller) flag(w, target);
        else if (w.state === "redundant" && navigator.serviceWorker.controller) flag(null, target);
      });
    });
  }
  var firstCheck = true;
  function heal(reg, target) {
    var key = "metrolist-heal-" + target;
    try {
      if (sessionStorage.getItem(key)) return false;
      sessionStorage.setItem(key, "1");
    } catch (e) {}
    var reloaded = false;
    function reloadOnce() {
      if (reloaded) return;
      reloaded = true;
      var url = new URL(window.location.href);
      url.searchParams.set("_update", Date.now().toString(36));
      window.location.replace(url);
    }
    navigator.serviceWorker.addEventListener("controllerchange", reloadOnce);
    function purgeAndReload() {
      if (window.caches)
        caches
          .keys()
          .then(function (names) {
            return Promise.all(
              names
                .filter(function (n) {
                  return (
                    n.indexOf("metrolist-") === 0 &&
                    n !== "metrolist-artwork-v1" &&
                    n.slice(-(target.length + 1)) !== "-" + target
                  );
                })
                .map(function (n) {
                  return caches.delete(n);
                }),
            );
          })
          .then(reloadOnce, reloadOnce);
      else reloadOnce();
    }
    if (!reg) {
      purgeAndReload();
      return true;
    }
    reg
      .update()
      .then(function () {
        if (reg.waiting) reg.waiting.postMessage({ type: "SKIP_WAITING" });
        else if (reg.installing) {
          reg.installing.addEventListener("statechange", function () {
            if (this.state === "installed") this.postMessage({ type: "SKIP_WAITING" });
            else if (this.state === "redundant") purgeAndReload();
          });
        } else purgeAndReload();
        setTimeout(purgeAndReload, 60000);
      })
      .catch(purgeAndReload);
    return true;
  }
  function autoCheck() {
    try {
      return localStorage.getItem("metrolist.settings.checkForUpdates") !== "false";
    } catch (e) {
      return true;
    }
  }
  function check(manual?) {
    var initial = firstCheck;
    firstCheck = false;
    if (!initial && !manual && !autoCheck()) return;
    window.__metrolistUpdateChecking = true;
    fetch("/version.txt", { cache: "no-store" })
      .then(function (r) {
        return r.ok ? r.text() : null;
      })
      .then(function (t) {
        window.__metrolistUpdateChecking = false;
        window.__metrolistUpdateCheckedAt = Date.now();
        if (!t) return;
        if (t.trim() === current) {
          window.__metrolistSwUpdate = false;
          window.__metrolistUpdateTarget = null;
          window.__metrolistUpdateReady = false;
          return;
        }
        var target = t.trim();
        flag(null, target);
        navigator.serviceWorker.getRegistration().then(function (reg) {
          if (initial && heal(reg, target)) return;
          if (!reg) return;
          watch(reg, target);
          reg
            .update()
            .then(function () {
              if (reg.waiting) flag(reg.waiting, target);
            })
            .catch(function () {});
        });
      })
      .catch(function () {
        window.__metrolistUpdateChecking = false;
        window.__metrolistUpdateCheckFailed = true;
      });
  }
  window.__metrolistCheckForUpdate = function () {
    check(true);
  };
  navigator.serviceWorker
    .register("/sw.js")
    .catch(function () {})
    .then(function () {
      check();
    });
  setInterval(check, 15 * 60 * 1000);
  document.addEventListener("visibilitychange", function () {
    if (document.visibilityState === "visible") check();
  });
})();
(function () {
  var KEY = "metrolist-shell-theme";
  var TOKENS = {
    primary: "--md-sys-color-primary",
    primaryContainer: "--md-sys-color-primary-container",
    onPrimaryContainer: "--md-sys-color-on-primary-container",
    secondaryContainer: "--md-sys-color-secondary-container",
    onSecondaryContainer: "--md-sys-color-on-secondary-container",
    surface: "--md-sys-color-surface",
    surfaceBright: "--md-sys-color-surface-bright",
    surfaceContainer: "--md-sys-color-surface-container",
    surfaceContainerHighest: "--md-sys-color-surface-container-highest",
    onSurface: "--md-sys-color-on-surface",
    onSurfaceVariant: "--md-sys-color-on-surface-variant",
    outlineVariant: "--md-sys-color-outline-variant",
  };
  function apply(theme, persist) {
    if (!theme || typeof theme !== "object") return;
    var root = document.documentElement;
    Object.keys(TOKENS).forEach(function (k) {
      if (typeof theme[k] === "string" && /^#[0-9a-f]{6}$/i.test(theme[k])) {
        root.style.setProperty(TOKENS[k], theme[k]);
      }
    });
    if (typeof theme.dark === "boolean") {
      root.style.colorScheme = theme.dark ? "dark" : "light";
      var meta = document.querySelector('meta[name="color-scheme"]');
      if (meta) meta.setAttribute("content", theme.dark ? "dark" : "light");
    }
    if (typeof theme.surface === "string") {
      document.querySelectorAll('meta[name="theme-color"]').forEach(function (m) {
        m.setAttribute("content", theme.surface);
      });
    }
    if (persist) {
      try {
        localStorage.setItem(KEY, JSON.stringify(theme));
      } catch (e) {}
    }
  }
  window.__metrolistApplyShellTheme = function (theme) {
    apply(theme, true);
  };
  window.addEventListener("metrolist-theme", function (e) {
    apply(e.detail, true);
  });
  try {
    var saved = localStorage.getItem(KEY);
    if (saved) apply(JSON.parse(saved), false);
  } catch (e) {}
})();

// No-soft-lock guard. The Compose app heartbeats every
// two seconds once booted. If the heartbeat stops while
// the page is visible, composition is dead even though
// JS, audio, and network may still look alive: show an
// error card with Reload instead of a zombie canvas.
// Uncaught errors only arm a check; a benign error while
// the heartbeat advances shows nothing. No reporting.
window.__neonpolisHeartbeat = 0;
window.__neonpolisBooted = false;
(function () {
  var dismissedAt = 0,
    graceUntil = 0,
    shown = false;
  function show() {
    if (shown || !document.body) return;
    shown = true;
    var card = document.createElement("div");
    card.id = "error-card";
    card.setAttribute("role", "alertdialog");
    card.setAttribute("aria-live", "assertive");
    var title = document.createElement("div");
    title.className = "t";
    title.textContent = "neonpolis stopped responding";
    var body = document.createElement("div");
    body.className = "row";
    body.textContent = "Something failed and the app cannot continue. Reloading usually fixes it.";
    var reload = document.createElement("button");
    reload.type = "button";
    reload.textContent = "Reload";
    reload.addEventListener("click", function () {
      location.reload();
    });
    var dismiss = document.createElement("button");
    dismiss.type = "button";
    dismiss.className = "dismiss";
    dismiss.textContent = "Dismiss";
    dismiss.addEventListener("click", function () {
      dismissedAt = Date.now();
      shown = false;
      card.remove();
    });
    card.appendChild(title);
    card.appendChild(body);
    card.appendChild(reload);
    card.appendChild(dismiss);
    document.body.appendChild(card);
    reload.focus();
  }
  window.__neonpolisShowErrorCard = show;
  function stale(limit) {
    return (
      window.__neonpolisBooted &&
      document.visibilityState === "visible" &&
      Date.now() > graceUntil &&
      Date.now() - dismissedAt > 60000 &&
      Date.now() - window.__neonpolisHeartbeat > limit
    );
  }
  setInterval(function () {
    if (stale(20000)) show();
  }, 5000);
  function arm() {
    if (!window.__neonpolisBooted) return;
    setTimeout(function () {
      if (stale(6000)) show();
    }, 6000);
  }
  window.addEventListener("error", arm, true);
  window.addEventListener("unhandledrejection", arm);
  document.addEventListener("visibilitychange", function () {
    // Timers throttle while hidden; give the heartbeat a
    // chance to resume before calling the app dead.
    if (document.visibilityState === "visible") graceUntil = Date.now() + 10000;
  });
})();

// Seed handoff: the persisted theme carries the artwork
// seed colour and dark flag, so the Kotlin bundle can
// initialise its dynamic scheme synchronously from the
// same seed the shell painted with, instead of flashing
// the default scheme until the restored song loads.
window.__metrolistShellSeed = null;
try {
  var savedTheme = JSON.parse(localStorage.getItem("metrolist-shell-theme") || "null");
  if (savedTheme && typeof savedTheme.seed === "string")
    window.__metrolistShellSeed = {
      seed: savedTheme.seed,
      dark: savedTheme.dark === true,
    };
} catch (e) {}

// Form factor and deep-link route for the skeleton, set
// pre-paint so the first frame already matches where the
// app will land. The Appearance override the app persists
// wins over inference when present.
(function () {
  var root = document.documentElement;
  var override = null;
  try {
    override = localStorage.getItem("metrolist.settings.formFactor");
  } catch (e) {}
  var coarse = window.matchMedia && window.matchMedia("(pointer: coarse)").matches;
  var form = override || (window.innerWidth >= 840 && !coarse ? "desktop" : "touch");
  root.dataset.formFactor = form;
  var hash = window.location.hash.replace(/^#\/?/, "");
  var route = hash.split(/[/?]/)[0] || "home";
  root.dataset.route = route;
})();
