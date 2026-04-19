import { fail } from "./responses.js";
import { store } from "./store.js";

export function requestLogger() {
  return (req, _res, next) => {
    // eslint-disable-next-line no-console
    console.log(`[vtp-sim] ${req.method} ${req.originalUrl}`);
    next();
  };
}

export function requireToken() {
  return (req, res, next) => {
    const token = req.header("Token");
    if (!token) {
      return fail(res, "Header Token is required");
    }

    if (!store.tokens.temp.has(token) && !store.tokens.long.has(token)) {
      return fail(res, "Token invalid or expired");
    }

    return next();
  };
}
