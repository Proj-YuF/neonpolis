const log = (...args) => console.debug("[sqlite-worker]", ...args);

const isWebKit =
  /AppleWebKit/.test(navigator.userAgent) &&
  !/Chrome\/|Chromium\/|Edg\/|OPR\//.test(navigator.userAgent);

const BUSY_TIMEOUT_MS = 250;
const BUSY_RETRY_BUDGET_MS = 15000;
const BUSY_RETRY_MIN_MS = 50;
const BUSY_RETRY_MAX_MS = 500;

let sqlite3 = null;
const initPromise = (async () => {
  const { default: sqlite3InitModule } = await import("./sqlite/index.mjs");
  sqlite3 = await sqlite3InitModule({
    print: (...a) => log("[sqlite3]", ...a),
    printErr: (...a) => log("[sqlite3-err]", ...a),
  });
  if (isWebKit) {
    sqlite3.__sahPool = await sqlite3.installOpfsSAHPoolVfs({
      name: "opfs-sahpool",
      directory: "/sahpool",
      initialCapacity: 16,
    });
  }
  log(
    "worker init: crossOriginIsolated=" + self.crossOriginIsolated,
    "sqliteVersion=" + sqlite3.version.libVersion,
    "vfs=" + (isWebKit ? "opfs-sahpool" : "opfs"),
    "opfs=" +
      !!(isWebKit ? sqlite3.__sahPool && sqlite3.__sahPool.OpfsSAHPoolDb : sqlite3.oo1.OpfsDb),
  );
  return sqlite3;
})();
initPromise.catch(() => {});

const databases = new Map(); // databaseId -> { db, path }
const statements = new Map(); // statementId -> { stmt, databaseId }
let nextDatabaseId = 1;
let nextStatementId = 1;

let stepProducedRows = false;

async function importLegacyDatabase(pool, path) {
  const name = path.split("/").filter(Boolean).pop();
  let root;
  let bytes;
  try {
    root = await navigator.storage.getDirectory();
    const handle = await root.getFileHandle(name);
    bytes = new Uint8Array(await (await handle.getFile()).arrayBuffer());
  } catch (err) {
    if (err && err.name === "NotFoundError") return;
    throw err;
  }
  if (bytes.length === 0) return;
  const header = "SQLite format 3\0";
  let valid = bytes.length >= 100;
  for (let i = 0; valid && i < header.length; i++) {
    if (bytes[i] !== header.charCodeAt(i)) valid = false;
  }
  if (!valid) {
    log("legacy import skipped, bad header:", name, bytes.length);
    return;
  }
  try {
    await pool.importDb(path, bytes);
  } catch (err) {
    log("legacy import deferred:", name, String((err && err.message) || err));
    return;
  }
  try {
    await root.removeEntry(name);
    for (const sidecar of [name + "-wal", name + "-shm", name + "-journal"]) {
      try {
        await root.removeEntry(sidecar);
      } catch (_) {
        /* absent */
      }
    }
  } catch (_) {
    /* a leftover root file re-imports next open */
  }
  log("legacy import done:", name, bytes.length);
}

async function exportDatabase(s3, path) {
  for (const entry of databases.values()) {
    if (entry.path === path) {
      try {
        entry.db.exec("PRAGMA wal_checkpoint(TRUNCATE)");
      } catch (_) {
        /* no WAL */
      }
      break;
    }
  }
  if (isWebKit) {
    const pool = s3.__sahPool;
    if (!pool) throw new Error("opfs-sahpool VFS unavailable");
    const names = pool.getFileNames().map((n) => (n.startsWith("/") ? n : "/" + n));
    if (!names.includes(path)) return null;
    return new Uint8Array(pool.exportFile(path));
  }
  const name = path.split("/").filter(Boolean).pop();
  try {
    const root = await navigator.storage.getDirectory();
    const handle = await root.getFileHandle(name);
    return new Uint8Array(await (await handle.getFile()).arrayBuffer());
  } catch (err) {
    if (err && err.name === "NotFoundError") return null;
    throw err;
  }
}

async function handle(data) {
  const s3 = await initPromise;
  switch (data.cmd) {
    case "open": {
      const path = data.fileName.startsWith("/") ? data.fileName : "/" + data.fileName;
      let db;
      if (isWebKit) {
        const pool = s3.__sahPool;
        if (!pool || !pool.OpfsSAHPoolDb) {
          throw new Error(
            "opfs-sahpool VFS unavailable; crossOriginIsolated=" + self.crossOriginIsolated,
          );
        }
        await importLegacyDatabase(pool, path);
        db = new pool.OpfsSAHPoolDb(path);
      } else {
        if (!s3.oo1.OpfsDb) {
          throw new Error(
            "OPFS VFS unavailable (oo1.OpfsDb missing); crossOriginIsolated=" +
              self.crossOriginIsolated,
          );
        }
        db = new s3.oo1.OpfsDb(path);
      }
      db.exec("PRAGMA busy_timeout = " + BUSY_TIMEOUT_MS);
      const databaseId = nextDatabaseId++;
      databases.set(databaseId, { db, path });
      log("open", path, "databaseId=" + databaseId);
      return { databaseId };
    }
    case "delete": {
      const path = data.fileName.startsWith("/") ? data.fileName : "/" + data.fileName;
      for (const [databaseId, entry] of databases) {
        if (entry.path !== path) continue;
        for (const [sid, stmtEntry] of statements) {
          if (stmtEntry.databaseId === databaseId) {
            try {
              stmtEntry.stmt.finalize();
            } catch (_) {
              /* already finalized */
            }
            statements.delete(sid);
          }
        }
        try {
          entry.db.close();
        } catch (_) {
          /* already closed */
        }
        databases.delete(databaseId);
      }
      if (isWebKit) {
        const pool = s3.__sahPool;
        if (pool) {
          try {
            pool.unlink(path);
          } catch (_) {
            /* absent */
          }
        }
      } else {
        const name = path.split("/").filter(Boolean).pop();
        try {
          const root = await navigator.storage.getDirectory();
          await root.removeEntry(name);
        } catch (_) {
          /* absent */
        }
      }
      log("delete", path);
      return {};
    }
    case "export": {
      const path = data.fileName.startsWith("/") ? data.fileName : "/" + data.fileName;
      const bytes = await exportDatabase(s3, path);
      if (!bytes) throw new Error("missing");
      return { __transfer: bytes.buffer, data: { bytes } };
    }
    case "prepare": {
      const entry = databases.get(data.databaseId);
      const db = entry && entry.db;
      if (!db) throw new Error("unknown databaseId " + data.databaseId);
      const stmt = db.prepare(data.sql);
      const statementId = nextStatementId++;
      statements.set(statementId, { stmt, databaseId: data.databaseId });
      let columnNames = [];
      try {
        columnNames = stmt.getColumnNames() || [];
      } catch (_) {
        columnNames = [];
      }
      return {
        statementId,
        parameterCount: stmt.parameterCount,
        columnNames,
      };
    }
    case "step": {
      const entry = statements.get(data.statementId);
      if (!entry) throw new Error("unknown statementId " + data.statementId);
      const { stmt } = entry;
      stmt.reset();
      stmt.clearBindings();
      const bindings = Array.from(data.bindings || [], (v) => (v === undefined ? null : v));
      if (bindings.length > 0) stmt.bind(bindings);
      const rows = [];
      let columnTypes = [];
      stepProducedRows = false;
      try {
        while (stmt.step()) {
          stepProducedRows = true;
          const columnCount = stmt.columnCount;
          if (rows.length === 0) {
            columnTypes = [];
            for (let i = 0; i < columnCount; i++) {
              columnTypes.push(s3.capi.sqlite3_column_type(stmt.pointer, i));
            }
          }
          const row = [];
          for (let i = 0; i < columnCount; i++) row.push(stmt.get(i));
          rows.push(row);
        }
      } catch (err) {
        try {
          stmt.reset();
        } catch (_) {
          /* keep the busy error */
        }
        throw err;
      }
      if (rows.length === 0) {
        columnTypes = Array.from({ length: stmt.columnCount }, () => 5);
      }
      stmt.reset();
      return { rows, columnTypes };
    }
    case "close": {
      if (data.statementId != null) {
        const entry = statements.get(data.statementId);
        if (entry) {
          try {
            entry.stmt.finalize();
          } catch (_) {
            /* already finalized */
          }
          statements.delete(data.statementId);
        }
      }
      if (data.databaseId != null) {
        for (const [sid, entry] of statements) {
          if (entry.databaseId === data.databaseId) {
            try {
              entry.stmt.finalize();
            } catch (_) {
              /* ignore */
            }
            statements.delete(sid);
          }
        }
        const entry = databases.get(data.databaseId);
        if (entry) {
          entry.db.close();
          databases.delete(data.databaseId);
        }
      }
      return undefined; // one-way per protocol
    }
    default:
      throw new Error("unknown cmd " + data.cmd);
  }
}

function isBusyError(err) {
  if (!err) return false;
  const code = err.resultCode;
  if (typeof code === "number" && (code & 0xff) === 5) return true;
  if (typeof code === "number" && (code & 0xff) === 6) return true;
  const message = String(err.message || err);
  return /database is locked|database table is locked|SQLITE_BUSY|GetSyncHandleError|Access Handles cannot be created/i.test(
    message,
  );
}

let queue = Promise.resolve();
function enqueue(id, data, deadline, delayMs) {
  queue = queue.then(async () => {
    try {
      const result = await handle(data);
      if (result === undefined) return;
      if (result && result.__transfer) {
        self.postMessage({ id, data: result.data }, [result.__transfer]);
      } else {
        self.postMessage({ id, data: result });
      }
    } catch (err) {
      const retryable =
        (data.cmd === "open" ||
          data.cmd === "prepare" ||
          data.cmd === "export" ||
          (data.cmd === "step" && !stepProducedRows)) &&
        isBusyError(err) &&
        Date.now() < deadline;
      if (retryable) {
        log("busy, retrying", data.cmd, "in", delayMs + "ms");
        setTimeout(
          () => enqueue(id, data, deadline, Math.min(delayMs * 2, BUSY_RETRY_MAX_MS)),
          delayMs,
        );
        return;
      }
      const message = String((err && err.message) || err);
      log("error handling", data && data.cmd, message);
      self.postMessage({ id, error: message });
    }
  });
}

self.onmessage = (event) => {
  const { id, data } = event.data;
  enqueue(id, data, Date.now() + BUSY_RETRY_BUDGET_MS, BUSY_RETRY_MIN_MS);
};
