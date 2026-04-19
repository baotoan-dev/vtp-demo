import crypto from "crypto";

/**
 * In-memory store (restart = reset).
 */
export const store = {
  // Optional persistence adapter, set by server.js
  persistence: null,
  tokens: {
    temp: new Set(),
    long: new Set(),
  },
  orders: new Map(), // vtpOrderNumber -> order
  orderRefIndex: new Map(), // partner ORDER_NUMBER (reference) -> vtpOrderNumber
  printCodes: new Map(), // code -> { orderNumbers: string[], expiryTime: number }
  webhookLog: [], // newest-first; filled by /ui/webhook-receiver
};

export function randomToken(prefix) {
  return `${prefix}${crypto.randomBytes(18).toString("base64url")}`;
}

export function newVtpOrderNumber() {
  // 11-12 digits numeric string
  const now = Date.now().toString();
  const tail = Math.floor(Math.random() * 1000)
    .toString()
    .padStart(3, "0");
  return (now + tail).slice(-12);
}

export function nowVtpDatetimeString(date = new Date()) {
  const pad2 = (n) => String(n).padStart(2, "0");
  return `${pad2(date.getDate())}/${pad2(date.getMonth() + 1)}/${date.getFullYear()} ${pad2(date.getHours())}:${pad2(date.getMinutes())}:${pad2(date.getSeconds())}`;
}
