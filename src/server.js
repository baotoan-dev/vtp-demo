import express from "express";
import cors from "cors";
import path from "path";
import { fileURLToPath } from "url";

import { config } from "./sim/config.js";
import { registerRoutes } from "./sim/routes.js";
import { requestLogger } from "./sim/middleware.js";
import { store } from "./sim/store.js";
import { createPersistence, initSchema, openDb } from "./sim/db.js";

const app = express();

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const publicDir = path.join(__dirname, "..", "public");

app.disable("x-powered-by");
app.use(cors({ origin: true }));
app.use(express.json({ limit: "2mb" }));
app.use(express.urlencoded({ extended: true }));
app.use(requestLogger());

// --- Persistence (SQLite) ---
const db = openDb(config.dbPath);
initSchema(db);
export const persistence = createPersistence(db, store);
store.persistence = persistence;

// Load persisted data into the in-memory store.
persistence.hydrate();

// --- UI helpers (not part of ViettelPost API) ---
store.webhookLog = store.webhookLog ?? [];

app.post("/ui/webhook-receiver", (req, res) => {
  const entry = {
    at: Date.now(),
    headers: {
      authorization: req.header("authorization") ?? null,
    },
    body: req.body ?? null,
  };

  store.webhookLog.unshift(entry);
  store.webhookLog = store.webhookLog.slice(0, 200);

  try {
    persistence.appendWebhookLog(entry);
  } catch {
    // ignore persistence errors
  }
  return res.status(200).json({ ok: true });
});

app.get("/ui/webhook-log", (_req, res) => {
  return res.status(200).json({ items: store.webhookLog ?? [] });
});

app.use("/ui", express.static(publicDir));

registerRoutes(app);

app.listen(config.port, () => {
  // eslint-disable-next-line no-console
  console.log(`[vtp-sim] listening on http://localhost:${config.port}`);
  // eslint-disable-next-line no-console
  console.log(`[vtp-sim] webhook target: ${config.webhookUrl ?? "(disabled)"}`);
});
