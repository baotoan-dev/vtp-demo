export const config = {
  port: Number(process.env.PORT ?? 3001),

  // If set, simulator will POST order-journey updates to this URL.
  webhookUrl: process.env.WEBHOOK_URL || null,

  dbPath: process.env.DB_PATH || "./data/vtp-sim.sqlite",
  simAdminKey: process.env.SIM_ADMIN_KEY || null,
  // Optional shared secret; if set, simulator will send `Authorization: <secret>`.
  webhookSecret: process.env.WEBHOOK_SECRET || null,

  // If true, simulator will emit a short journey after order creation.
  autoJourney: (process.env.AUTO_JOURNEY ?? "false").toLowerCase() === "true",

  // Base URL for printing links returned by /v2/order/printing-code
  publicBaseUrl: process.env.PUBLIC_BASE_URL || null,
};
