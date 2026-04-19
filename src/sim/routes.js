import {
  provinces,
  districts,
  wards,
  services,
  statusCatalog,
} from "./data.js";
import { config } from "./config.js";
import { ok, fail } from "./responses.js";
import { requireToken } from "./middleware.js";
import { store, randomToken, newVtpOrderNumber } from "./store.js";
import { sendWebhook, scheduleAutoJourney } from "./webhook.js";

function toNumber(value, fallback = 0) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function computeFee({ weightGr, cod }) {
  const base = Math.max(15000, Math.ceil(weightGr / 1000) * 6000);
  const codFee = cod > 0 ? Math.min(15000, Math.ceil(cod * 0.002)) : 0;
  const vat = Math.round((base + codFee) * 0.1);
  const total = base + codFee + vat;
  return {
    MONEY_TOTAL_OLD: total,
    MONEY_TOTAL: total,
    MONEY_TOTAL_FEE: base,
    MONEY_FEE: 0,
    MONEY_COLLECTION_FEE: codFee,
    MONEY_OTHER_FEE: 0,
    MONEY_VAS: 0,
    MONEY_VAT: vat,
    KPI_HT: 48.0,
    EXCHANGE_WEIGHT: 0,
  };
}

function pushOrderStatus(order, status, note) {
  // In the simulator we only treat a few statuses as truly terminal.
  // (Real API treats more as final; keeping this loose helps testing flows.)
  if (order.currentStatus === 501 || order.currentStatus === 504) return;
  if (order.currentStatus === 107) return;

  order.currentStatus = status;
  order.journey.push({
    ORDER_STATUS: status,
    STATUS_NAME: statusCatalog[status] ?? "Unknown",
    NOTE: note ?? "",
    at: Date.now(),
  });

  try {
    store.persistence?.persistOrder?.(order);
  } catch {
    // ignore persistence errors
  }

  void sendWebhook({ order, status, note });
}

function requireSimAdmin(req, res) {
  if (!config.simAdminKey) return true;
  const key = req.header("x-sim-key") ?? "";
  if (key !== config.simAdminKey) {
    fail(res, "Unauthorized", 401);
    return false;
  }
  return true;
}

function canTransition(current, next) {
  if (current === next) return true;

  // Treat these as truly terminal in the simulator.
  if (current === 501 || current === 504) return false;

  // After customer-cancel (503) we only allow the return-complete (504).
  if (current === 503) return next === 504;

  // Partner-cancel (107) ends the lifecycle for our simulator.
  if (current === 107) return false;

  // 107: cancel by partner (same rule as UpdateOrder TYPE=4)
  if (next === 107) {
    return current < 200 && current !== 105 && current !== 107;
  }

  // 101: VTP rejects pickup (typically before pickup happens)
  if (next === 101) {
    return current === 102 || current === 103 || current === 104;
  }

  // 503: canceled by customer request (allow at any non-final stage)
  if (next === 503) {
    return current !== 501 && current !== 504;
  }

  // 504: return-to-sender success (usually after a cancel/return flow)
  if (next === 504) {
    return current === 503;
  }

  const flow = [102, 103, 104, 105, 200, 300, 400, 500, 501];
  const a = flow.indexOf(current);
  const b = flow.indexOf(next);
  if (a === -1 || b === -1) return false;

  // Only move forward by any number of steps.
  return b > a;
}

function findServicePriceList(payload) {
  const weight = toNumber(payload.PRODUCT_WEIGHT ?? payload.PRODUCT_WEIGHT, 0);
  const cod = toNumber(payload.MONEY_COLLECTION ?? 0, 0);
  return services.map((s) => ({
    ...s,
    GIA_CUOC: computeFee({ weightGr: weight, cod }).MONEY_TOTAL,
  }));
}

export function registerRoutes(app) {
  // Health
  app.get("/", (_req, res) => res.type("text/plain").send("vtp-sim ok"));

  // Categories V2
  app.get("/v2/categories/listProvinceById", (req, res) => {
    const provinceId = toNumber(req.query.provinceId, -1);
    if (provinceId === -1) return res.json(provinces);
    const item = provinces.find((p) => p.PROVINCE_ID === provinceId);
    return res.json(item ? [item] : []);
  });

  app.get("/v2/categories/listDistrict", (req, res) => {
    const provinceId = toNumber(req.query.provinceId, -1);
    if (provinceId === -1) return res.json(districts);
    return res.json(districts.filter((d) => d.PROVINCE_ID === provinceId));
  });

  app.get("/v2/categories/listWards", (req, res) => {
    const districtId = toNumber(req.query.districtId, -1);
    if (districtId === -1) return res.json(wards);
    return res.json(wards.filter((w) => w.DISTRICT_ID === districtId));
  });

  // Categories V3 (post-merge)
  app.get("/v3/categories/listProvinceNew", (_req, res) => res.json(provinces));

  app.get("/v3/categories/listWardsNew", (req, res) => {
    const provinceId = toNumber(req.query.provinceId, -1);
    if (provinceId === -1) return res.json(wards);

    const provinceDistrictIds = new Set(
      districts
        .filter((d) => d.PROVINCE_ID === provinceId)
        .map((d) => d.DISTRICT_ID),
    );
    return res.json(
      wards.filter((w) => provinceDistrictIds.has(w.DISTRICT_ID)),
    );
  });

  // Token
  app.post("/v2/user/Login", (req, res) => {
    const { USERNAME, PASSWORD } = req.body ?? {};
    if (!USERNAME || !PASSWORD)
      return fail(res, "Invalid owner account or password!");

    const token = randomToken("temp_");
    store.tokens.temp.add(token);

    try {
      store.persistence?.persistToken?.(token, "temp");
    } catch {
      // ignore
    }

    return ok(res, {
      userId: 7856551,
      token,
      partner: 7856551,
      phone: String(USERNAME),
      postcode: null,
      expired: 0,
      encrypted: null,
      source: 5,
    });
  });

  app.post("/v2/user/ownerconnect", (req, res) => {
    const headerToken = req.header("Token");
    if (!headerToken) return fail(res, "Header Token is required");
    if (
      !store.tokens.temp.has(headerToken) &&
      !store.tokens.long.has(headerToken)
    )
      return fail(res, "Token invalid or expired");

    const { USERNAME, PASSWORD } = req.body ?? {};
    if (!USERNAME || !PASSWORD)
      return fail(res, "Invalid owner account or password!");

    const token = randomToken("mock_");
    store.tokens.long.add(token);

    try {
      store.persistence?.persistToken?.(token, "long");
    } catch {
      // ignore
    }

    return ok(res, {
      userId: 7856551,
      token,
      partner: 7856551,
      phone: String(USERNAME),
      postcode: null,
      expired: 0,
      encrypted: null,
      source: 5,
    });
  });

  app.post("/v2/user/LoginVTP", (req, res) => {
    const { token: secretToken } = req.body ?? {};
    if (!secretToken) return fail(res, "Token invalid");

    const token = randomToken("mock_");
    store.tokens.long.add(token);

    try {
      store.persistence?.persistToken?.(token, "long");
    } catch {
      // ignore
    }

    return ok(res, {
      userId: 8866484,
      token,
      partner: -1,
      phone: "0382678080",
      postcode: null,
      expired: Date.now() + 1000 * 60 * 60 * 24 * 365,
      encrypted: null,
      source: 5,
      infoUpdated: true,
    });
  });

  // Services & pricing
  app.post("/v2/order/getPriceAll", requireToken(), (req, res) => {
    return res.json(findServicePriceList(req.body ?? {}));
  });

  app.post("/v2/order/getPriceAllNlp", requireToken(), (req, res) => {
    const sender = {
      PROVINCE_ID: 1,
      DISTRICT_ID: 25,
      WARD_ID: 498,
      ADDRESS: "P.Đại Mỗ - Q.Nam Từ Liêm - TP.Hà Nội",
    };
    const receiver = {
      PROVINCE_ID: 1,
      DISTRICT_ID: 4,
      WARD_ID: 74,
      ADDRESS: "P.Định Công - Q.Hoàng Mai - TP.Hà Nội",
    };

    const result = findServicePriceList(req.body ?? {});
    return res.json({
      SENDER_ADDRESS: sender,
      RECEIVER_ADDRESS: receiver,
      RESULT: result,
    });
  });

  app.post("/v2/order/getPrice", requireToken(), (req, res) => {
    const weight = toNumber(req.body?.PRODUCT_WEIGHT ?? 0, 0);
    const cod = toNumber(req.body?.MONEY_COLLECTION ?? 0, 0);
    return ok(res, computeFee({ weightGr: weight, cod }));
  });

  app.post("/v2/order/getPriceNlp", requireToken(), (req, res) => {
    const weight = toNumber(req.body?.PRODUCT_WEIGHT ?? 0, 0);
    const cod = toNumber(req.body?.MONEY_COLLECTION ?? 0, 0);
    return ok(res, computeFee({ weightGr: weight, cod }));
  });

  // Create order (NLP)
  app.post("/v2/order/createOrderNlp", requireToken(), (req, res) => {
    const body = req.body ?? {};

    const senderFullname = body.SENDER_FULLNAME;
    const senderPhone = body.SENDER_PHONE;
    const senderAddress = body.SENDER_ADDRESS;
    const receiverFullname = body.RECEIVER_FULLNAME;
    const receiverPhone = body.RECEIVER_PHONE;
    const receiverAddress = body.RECEIVER_ADDRESS;
    const orderPayment = body.ORDER_PAYMENT;
    const orderService = body.ORDER_SERVICE;

    if (
      !senderFullname ||
      !senderPhone ||
      !senderAddress ||
      !receiverFullname ||
      !receiverPhone ||
      !receiverAddress ||
      !orderPayment ||
      !orderService
    ) {
      return fail(res, "Incorrect data");
    }

    const partnerOrderNumber = body.ORDER_NUMBER ?? null;
    const checkUnique = Boolean(body.CHECK_UNIQUE);

    if (
      checkUnique &&
      partnerOrderNumber &&
      store.orderRefIndex.has(partnerOrderNumber)
    ) {
      return fail(res, "Order number already exists");
    }

    const weight = toNumber(body.PRODUCT_WEIGHT ?? 0, 0);
    const cod = toNumber(body.MONEY_COLLECTION ?? 0, 0);
    const fee = computeFee({ weightGr: weight, cod });

    const vtpOrderNumber = newVtpOrderNumber();

    const order = {
      vtpOrderNumber,
      partnerOrderNumber,
      createdAt: Date.now(),
      currentStatus: 102,
      journey: [],

      senderFullname,
      senderPhone,
      senderAddress,
      receiverFullname,
      receiverPhone,
      receiverAddress,

      orderService,
      orderServiceAdd: body.ORDER_SERVICE_ADD ?? null,
      orderPayment: toNumber(orderPayment, 1),

      productWeight: weight,
      moneyCollection: cod,

      moneyTotal: fee.MONEY_TOTAL,
      moneyTotalFee: fee.MONEY_TOTAL_FEE,
      moneyVat: fee.MONEY_VAT,
      moneyFeeCod: fee.MONEY_COLLECTION_FEE,
    };

    store.orders.set(vtpOrderNumber, order);
    if (partnerOrderNumber)
      store.orderRefIndex.set(partnerOrderNumber, vtpOrderNumber);

    try {
      store.persistence?.persistOrder?.(order);
      if (partnerOrderNumber)
        store.persistence?.upsertOrderRef?.(partnerOrderNumber, vtpOrderNumber);
    } catch {
      // ignore
    }

    pushOrderStatus(order, 102, "Đơn hàng chờ xử lý");

    scheduleAutoJourney({
      order,
      pushStatus: (status, note) => pushOrderStatus(order, status, note),
    });

    return ok(res, {
      ORDER_NUMBER: vtpOrderNumber,
      MONEY_COLLECTION: cod,
      EXCHANGE_WEIGHT: fee.EXCHANGE_WEIGHT ?? 0,
      MONEY_TOTAL: fee.MONEY_TOTAL,
      MONEY_TOTAL_FEE: fee.MONEY_TOTAL_FEE,
      MONEY_FEE: fee.MONEY_FEE,
      MONEY_COLLECTION_FEE: fee.MONEY_COLLECTION_FEE,
      MONEY_OTHER_FEE: fee.MONEY_OTHER_FEE,
      MONEY_VAS: fee.MONEY_VAS,
      MONEY_VAT: fee.MONEY_VAT,
      KPI_HT: fee.KPI_HT,
      RECEIVER_PROVINCE: 1,
      RECEIVER_DISTRICT: 4,
      RECEIVER_WARD: 74,
      SORT_CODE: body.ENABLE_SORT_CODE ? "131003" : undefined,
    });
  });

  // Create order (ID)
  app.post("/v2/order/createOrder", requireToken(), (req, res) => {
    const body = req.body ?? {};

    const senderFullname = body.SENDER_FULLNAME;
    const senderPhone = body.SENDER_PHONE;
    const senderAddress = body.SENDER_ADDRESS;
    const receiverFullname = body.RECEIVER_FULLNAME;
    const receiverPhone = body.RECEIVER_PHONE;
    const receiverAddress = body.RECEIVER_ADDRESS;
    const orderPayment = body.ORDER_PAYMENT;
    const orderService = body.ORDER_SERVICE;

    if (
      !senderFullname ||
      !senderPhone ||
      !senderAddress ||
      !receiverFullname ||
      !receiverPhone ||
      !receiverAddress ||
      !orderPayment ||
      !orderService
    ) {
      return fail(res, "Incorrect data");
    }

    const partnerOrderNumber = body.ORDER_NUMBER ?? null;
    const checkUnique = Boolean(body.CHECK_UNIQUE);

    if (
      checkUnique &&
      partnerOrderNumber &&
      store.orderRefIndex.has(partnerOrderNumber)
    ) {
      return fail(res, "Order number already exists");
    }

    const weight = toNumber(body.PRODUCT_WEIGHT ?? 0, 0);
    const cod = toNumber(body.MONEY_COLLECTION ?? 0, 0);
    const fee = computeFee({ weightGr: weight, cod });

    const vtpOrderNumber = newVtpOrderNumber();

    const order = {
      vtpOrderNumber,
      partnerOrderNumber,
      createdAt: Date.now(),
      currentStatus: 102,
      journey: [],

      senderFullname,
      senderPhone,
      senderAddress,
      receiverFullname,
      receiverPhone,
      receiverAddress,

      senderProvince: toNumber(body.SENDER_PROVINCE ?? 0),
      senderDistrict: toNumber(body.SENDER_DISTRICT ?? 0),
      senderWard: toNumber(body.SENDER_WARD ?? 0),
      receiverProvince: toNumber(body.RECEIVER_PROVINCE ?? 0),
      receiverDistrict: toNumber(body.RECEIVER_DISTRICT ?? 0),
      receiverWard: toNumber(body.RECEIVER_WARD ?? 0),

      orderService,
      orderServiceAdd: body.ORDER_SERVICE_ADD ?? null,
      orderPayment: toNumber(orderPayment, 1),

      productWeight: weight,
      moneyCollection: cod,

      moneyTotal: fee.MONEY_TOTAL,
      moneyTotalFee: fee.MONEY_TOTAL_FEE,
      moneyVat: fee.MONEY_VAT,
      moneyFeeCod: fee.MONEY_COLLECTION_FEE,
    };

    store.orders.set(vtpOrderNumber, order);
    if (partnerOrderNumber)
      store.orderRefIndex.set(partnerOrderNumber, vtpOrderNumber);

    try {
      store.persistence?.persistOrder?.(order);
      if (partnerOrderNumber)
        store.persistence?.upsertOrderRef?.(partnerOrderNumber, vtpOrderNumber);
    } catch {
      // ignore
    }

    pushOrderStatus(order, 102, "Đơn hàng chờ xử lý");

    scheduleAutoJourney({
      order,
      pushStatus: (status, note) => pushOrderStatus(order, status, note),
    });

    return ok(res, {
      ORDER_NUMBER: vtpOrderNumber,
      MONEY_COLLECTION: cod,
      EXCHANGE_WEIGHT: fee.EXCHANGE_WEIGHT ?? 0,
      MONEY_TOTAL: fee.MONEY_TOTAL,
      MONEY_TOTAL_FEE: fee.MONEY_TOTAL_FEE,
      MONEY_FEE: fee.MONEY_FEE,
      MONEY_COLLECTION_FEE: fee.MONEY_COLLECTION_FEE,
      MONEY_OTHER_FEE: fee.MONEY_OTHER_FEE,
      MONEY_VAS: fee.MONEY_VAS,
      MONEY_VAT: fee.MONEY_VAT,
      KPI_HT: fee.KPI_HT,
      RECEIVER_PROVINCE: order.receiverProvince || 1,
      RECEIVER_DISTRICT: order.receiverDistrict || 4,
      RECEIVER_WARD: order.receiverWard || 74,
      SORT_CODE: body.ENABLE_SORT_CODE ? "131003" : undefined,
    });
  });

  // Edit order
  app.post("/v2/order/edit", requireToken(), (req, res) => {
    const body = req.body ?? {};
    const vtpOrderNumber = body.ORDER_NUMBER;
    if (!vtpOrderNumber) return fail(res, "Order does not exist");

    const order = store.orders.get(String(vtpOrderNumber));
    if (!order) return fail(res, "Order does not exist");

    if (order.currentStatus >= 200) {
      return fail(res, "Order cannot be edited");
    }

    // Minimal update fields
    for (const key of [
      "receiverFullname",
      "receiverPhone",
      "receiverAddress",
    ]) {
      const bodyKey = key
        .replace("receiver", "RECEIVER_")
        .replace("Fullname", "FULLNAME")
        .replace("Phone", "PHONE")
        .replace("Address", "ADDRESS");
      if (body[bodyKey]) order[key] = body[bodyKey];
    }

    try {
      store.persistence?.persistOrder?.(order);
    } catch {
      // ignore
    }

    return ok(res, {
      ORDER_NUMBER: order.vtpOrderNumber,
      MONEY_COLLECTION: order.moneyCollection,
      MONEY_TOTAL: order.moneyTotal,
      MONEY_TOTAL_FEE: order.moneyTotalFee,
      MONEY_COLLECTION_FEE: order.moneyFeeCod,
      MONEY_VAT: order.moneyVat,
      KPI_HT: 48.0,
    });
  });

  // Update order status (cancel/approve/etc)
  app.post("/v2/order/UpdateOrder", requireToken(), async (req, res) => {
    const body = req.body ?? {};
    const type = toNumber(body.TYPE, 0);
    const vtpOrderNumber = String(body.ORDER_NUMBER ?? "");
    const note = body.NOTE ?? "";

    const order = store.orders.get(vtpOrderNumber);
    if (!order) return fail(res, "Order does not exist");

    // TYPE: 4 = cancel (only if status < 200 and not 105/107)
    if (type === 4) {
      if (
        order.currentStatus >= 200 ||
        order.currentStatus === 105 ||
        order.currentStatus === 107
      ) {
        return fail(res, "Cannot cancel order at current status");
      }

      pushOrderStatus(order, 107, note || "Đối tác yêu cầu hủy qua API");
      return ok(res, null, "Hủy đơn hàng thành công");
    }

    // TYPE: 11 = delete canceled order
    if (type === 11) {
      if (order.currentStatus !== 107) return fail(res, "Order status invalid");

      store.orders.delete(vtpOrderNumber);
      if (order.partnerOrderNumber)
        store.orderRefIndex.delete(order.partnerOrderNumber);

      try {
        store.persistence?.deleteOrder?.(order);
      } catch {
        // ignore
      }
      return ok(res, null, "Xóa đơn hàng thành công");
    }

    // TYPE 1/2/3 etc: just acknowledge and optionally push status
    return ok(res, null, "OK");
  });

  // Printing
  app.post("/v2/order/printing-code", requireToken(), (req, res) => {
    const expiryTime = toNumber(req.body?.EXPIRY_TIME ?? 0, 0);
    const orderArray = Array.isArray(req.body?.ORDER_ARRAY)
      ? req.body.ORDER_ARRAY.map(String)
      : [];

    if (!orderArray.length) return fail(res, "Incorrect data");

    const missing = orderArray.filter((o) => !store.orders.has(String(o)));
    if (missing.length) return fail(res, "Order does not exist");

    const code = randomToken("print_");
    store.printCodes.set(code, { orderNumbers: orderArray, expiryTime });

    try {
      store.persistence?.persistPrintCode?.(code, {
        orderNumbers: orderArray,
        expiryTime,
      });
    } catch {
      // ignore
    }

    return ok(res, null, code);
  });

  // Local print page compatible with ViettelPost format
  app.get("/DigitalizePrint/report.do", (req, res) => {
    const bill = String(req.query.bill ?? "");
    const type = String(req.query.type ?? "1");
    const showPostage = String(req.query.showPostage ?? "1");

    const record = store.printCodes.get(bill);
    if (!record)
      return res.status(404).type("text/plain").send("Invalid bill code");

    if (record.expiryTime && Date.now() > record.expiryTime)
      return res.status(410).type("text/plain").send("Bill code expired");

    const ordersHtml = record.orderNumbers
      .map((orderNumber) => {
        const order = store.orders.get(orderNumber);
        if (!order) return "";
        const postage =
          showPostage === "1"
            ? `<div><b>Cước:</b> ${order.moneyTotal}</div>`
            : "";
        return `
          <div style="border:1px solid #ccc; padding:12px; margin:12px 0; font-family: Arial, sans-serif;">
            <div><b>Loại nhãn:</b> ${type}</div>
            <div><b>Mã vận đơn:</b> ${order.vtpOrderNumber}</div>
            <div><b>Người gửi:</b> ${order.senderFullname} (${order.senderPhone})</div>
            <div><b>Đ/c gửi:</b> ${order.senderAddress}</div>
            <div><b>Người nhận:</b> ${order.receiverFullname} (${order.receiverPhone})</div>
            <div><b>Đ/c nhận:</b> ${order.receiverAddress}</div>
            ${postage}
          </div>
        `;
      })
      .join("\n");

    return res
      .status(200)
      .type("text/html")
      .send(
        `<!doctype html><html><head><meta charset="utf-8"><title>VTP Print</title></head><body>${ordersHtml}</body></html>`,
      );
  });

  // If caller wants a "public" print URL, we expose it via informational endpoint
  app.get("/v2/order/printing-url", (req, res) => {
    const code = String(req.query.code ?? "");
    if (!code) return fail(res, "Incorrect data");

    const base = config.publicBaseUrl || `${req.protocol}://${req.get("host")}`;
    const url = `${base}/DigitalizePrint/report.do?type=1&bill=${encodeURIComponent(code)}&showPostage=1`;
    return ok(res, { url });
  });

  // --- Simulator admin endpoints (not part of ViettelPost API) ---
  app.get("/sim/order/:orderNumber", (req, res) => {
    if (!requireSimAdmin(req, res)) return;
    const orderNumber = String(req.params.orderNumber ?? "");
    const order = store.orders.get(orderNumber);
    if (!order) return fail(res, "Order does not exist", 404);
    return res.json({
      ORDER_NUMBER: order.vtpOrderNumber,
      ORDER_REFERENCE: order.partnerOrderNumber,
      CURRENT_STATUS: order.currentStatus,
      STATUS_NAME: statusCatalog[order.currentStatus] ?? "Unknown",
      JOURNEY: order.journey ?? [],
      ORDER: order,
    });
  });

  app.post("/sim/order/push-status", (req, res) => {
    if (!requireSimAdmin(req, res)) return;
    const body = req.body ?? {};
    const orderNumber = String(body.ORDER_NUMBER ?? "");
    const nextStatus = toNumber(body.STATUS, 0);
    const note = body.NOTE ?? "";
    const force = Boolean(body.FORCE);

    if (!orderNumber || !nextStatus) return fail(res, "Incorrect data", 400);

    const order = store.orders.get(orderNumber);
    if (!order) return fail(res, "Order does not exist", 404);

    if (!force && !canTransition(order.currentStatus, nextStatus)) {
      return fail(res, "Invalid status transition", 400);
    }

    pushOrderStatus(order, nextStatus, note);
    return ok(res, {
      ORDER_NUMBER: order.vtpOrderNumber,
      CURRENT_STATUS: order.currentStatus,
      STATUS_NAME: statusCatalog[order.currentStatus] ?? "Unknown",
    });
  });
}
