import fs from "fs";
import path from "path";
import Database from "better-sqlite3";

function ensureDir(dirPath) {
  fs.mkdirSync(dirPath, { recursive: true });
}

export function openDb(dbPath) {
  const resolved = path.resolve(dbPath);
  ensureDir(path.dirname(resolved));
  return new Database(resolved);
}

export function initSchema(db) {
  db.pragma("journal_mode = WAL");
  db.pragma("foreign_keys = ON");

  db.exec(`
    CREATE TABLE IF NOT EXISTS meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS tokens (
      token TEXT PRIMARY KEY,
      kind TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS orders (
      vtp_order_number TEXT PRIMARY KEY,
      partner_order_number TEXT,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      current_status INTEGER NOT NULL,
      order_json TEXT NOT NULL,
      journey_json TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS order_ref_index (
      partner_order_number TEXT PRIMARY KEY,
      vtp_order_number TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS print_codes (
      code TEXT PRIMARY KEY,
      created_at INTEGER NOT NULL,
      expiry_time INTEGER,
      order_numbers_json TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS webhook_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      at INTEGER NOT NULL,
      authorization TEXT,
      body_json TEXT
    );

    CREATE INDEX IF NOT EXISTS idx_webhook_log_at ON webhook_log(at DESC);
  `);

  db.prepare("INSERT OR REPLACE INTO meta(key,value) VALUES(?,?)").run(
    "schema_version",
    "1",
  );
}

export function createPersistence(db, store) {
  const stmts = {
    tokenUpsert: db.prepare(
      "INSERT OR REPLACE INTO tokens(token,kind,created_at) VALUES(@token,@kind,@created_at)",
    ),
    tokenDelete: db.prepare("DELETE FROM tokens WHERE token = ?"),
    tokenAll: db.prepare("SELECT token, kind, created_at FROM tokens"),

    orderUpsert: db.prepare(
      `INSERT OR REPLACE INTO orders(
        vtp_order_number, partner_order_number, created_at, updated_at,
        current_status, order_json, journey_json
      ) VALUES(
        @vtp_order_number, @partner_order_number, @created_at, @updated_at,
        @current_status, @order_json, @journey_json
      )`,
    ),
    orderDelete: db.prepare("DELETE FROM orders WHERE vtp_order_number = ?"),
    orderAll: db.prepare(
      "SELECT vtp_order_number, partner_order_number, created_at, updated_at, current_status, order_json, journey_json FROM orders",
    ),

    refUpsert: db.prepare(
      "INSERT OR REPLACE INTO order_ref_index(partner_order_number, vtp_order_number) VALUES(?,?)",
    ),
    refDelete: db.prepare(
      "DELETE FROM order_ref_index WHERE partner_order_number = ?",
    ),
    refAll: db.prepare(
      "SELECT partner_order_number, vtp_order_number FROM order_ref_index",
    ),

    printUpsert: db.prepare(
      "INSERT OR REPLACE INTO print_codes(code, created_at, expiry_time, order_numbers_json) VALUES(@code,@created_at,@expiry_time,@order_numbers_json)",
    ),
    printAll: db.prepare(
      "SELECT code, created_at, expiry_time, order_numbers_json FROM print_codes",
    ),

    webhookInsert: db.prepare(
      "INSERT INTO webhook_log(at, authorization, body_json) VALUES(@at, @authorization, @body_json)",
    ),
    webhookRecent: db.prepare(
      "SELECT id, at, authorization, body_json FROM webhook_log ORDER BY at DESC, id DESC LIMIT ?",
    ),
    webhookTrim: db.prepare(
      "DELETE FROM webhook_log WHERE id NOT IN (SELECT id FROM webhook_log ORDER BY at DESC, id DESC LIMIT ?)",
    ),
  };

  function hydrate() {
    // tokens
    for (const row of stmts.tokenAll.all()) {
      if (row.kind === "temp") store.tokens.temp.add(row.token);
      if (row.kind === "long") store.tokens.long.add(row.token);
    }

    // orders
    for (const row of stmts.orderAll.all()) {
      let order;
      let journey;
      try {
        order = JSON.parse(row.order_json);
      } catch {
        continue;
      }
      try {
        journey = JSON.parse(row.journey_json);
      } catch {
        journey = [];
      }

      order.vtpOrderNumber = row.vtp_order_number;
      order.partnerOrderNumber =
        row.partner_order_number ?? order.partnerOrderNumber ?? null;
      order.createdAt = row.created_at;
      order.updatedAt = row.updated_at;
      order.currentStatus = row.current_status;
      order.journey = Array.isArray(journey) ? journey : [];

      store.orders.set(row.vtp_order_number, order);
    }

    for (const row of stmts.refAll.all()) {
      store.orderRefIndex.set(row.partner_order_number, row.vtp_order_number);
    }

    // print codes
    for (const row of stmts.printAll.all()) {
      let orderNumbers;
      try {
        orderNumbers = JSON.parse(row.order_numbers_json);
      } catch {
        orderNumbers = [];
      }
      store.printCodes.set(row.code, {
        orderNumbers: Array.isArray(orderNumbers) ? orderNumbers : [],
        expiryTime: row.expiry_time ?? 0,
      });
    }

    // webhook log
    const recent = stmts.webhookRecent.all(200);
    store.webhookLog = recent.map((r) => {
      let body = null;
      try {
        body = r.body_json ? JSON.parse(r.body_json) : null;
      } catch {
        body = r.body_json;
      }
      return {
        at: r.at,
        headers: { authorization: r.authorization ?? null },
        body,
      };
    });
  }

  function persistToken(token, kind) {
    const k = kind === "temp" ? "temp" : "long";
    stmts.tokenUpsert.run({ token, kind: k, created_at: Date.now() });
  }

  function persistOrder(order) {
    const now = Date.now();
    order.updatedAt = now;
    stmts.orderUpsert.run({
      vtp_order_number: order.vtpOrderNumber,
      partner_order_number: order.partnerOrderNumber ?? null,
      created_at: order.createdAt ?? now,
      updated_at: now,
      current_status: order.currentStatus ?? 0,
      order_json: JSON.stringify(order),
      journey_json: JSON.stringify(order.journey ?? []),
    });
  }

  function deleteOrder(order) {
    stmts.orderDelete.run(order.vtpOrderNumber);
    if (order.partnerOrderNumber) stmts.refDelete.run(order.partnerOrderNumber);
  }

  function upsertOrderRef(partnerOrderNumber, vtpOrderNumber) {
    stmts.refUpsert.run(partnerOrderNumber, vtpOrderNumber);
  }

  function persistPrintCode(code, { orderNumbers, expiryTime }) {
    stmts.printUpsert.run({
      code,
      created_at: Date.now(),
      expiry_time: expiryTime ?? null,
      order_numbers_json: JSON.stringify(orderNumbers ?? []),
    });
  }

  function appendWebhookLog(entry) {
    stmts.webhookInsert.run({
      at: entry.at,
      authorization: entry.headers?.authorization ?? null,
      body_json: entry.body ? JSON.stringify(entry.body) : null,
    });
    stmts.webhookTrim.run(200);
  }

  return {
    hydrate,
    persistToken,
    persistOrder,
    deleteOrder,
    upsertOrderRef,
    persistPrintCode,
    appendWebhookLog,
  };
}
