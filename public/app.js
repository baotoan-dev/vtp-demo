function $(id) {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing element: ${id}`);
  return el;
}

const els = {
  baseUrl: $("baseUrl"),
  longToken: $("longToken"),
  tempToken: $("tempToken"),

  username: $("username"),
  password: $("password"),
  vtpSecretToken: $("vtpSecretToken"),

  weight: $("weight"),
  cod: $("cod"),
  orderService: $("orderService"),

  partnerOrderNumber: $("partnerOrderNumber"),
  senderName: $("senderName"),
  senderPhone: $("senderPhone"),
  senderAddress: $("senderAddress"),
  receiverName: $("receiverName"),
  receiverPhone: $("receiverPhone"),
  receiverAddress: $("receiverAddress"),
  orderPayment: $("orderPayment"),
  checkUnique: $("checkUnique"),

  vtpOrderNumber: $("vtpOrderNumber"),
  cancelNote: $("cancelNote"),

  printExpiry: $("printExpiry"),
  printCode: $("printCode"),

  webhookLog: $("webhookLog"),
  pollWebhook: $("pollWebhook"),

  customMethod: $("customMethod"),
  customPath: $("customPath"),
  customHeaders: $("customHeaders"),
  customBody: $("customBody"),

  output: $("output"),
  lastMeta: $("lastMeta"),
};

const statusCatalog = {
  101: "ViettelPost từ chối nhận",
  102: "Đơn hàng chờ xử lý",
  103: "Giao cho bưu cục",
  104: "Giao cho Bưu tá đi nhận",
  105: "Bưu Tá đã nhận hàng",
  107: "Đối tác yêu cầu hủy qua API",
  200: "Nhận từ bưu tá - Bưu cục gốc",
  300: "Khai thác đi",
  400: "Khai thác đến",
  500: "Giao bưu tá đi phát",
  501: "Phát thành công",
  503: "Hủy - Theo yêu cầu khách hàng",
  504: "Hoàn thành công - Chuyển trả người gửi",
};

const stateKey = "vtpSimUiState.v1";

function loadState() {
  try {
    const raw = localStorage.getItem(stateKey);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function saveState(next) {
  localStorage.setItem(stateKey, JSON.stringify(next));
}

let state = loadState();

function defaultBaseUrl() {
  return window.location.origin;
}

function ensureDefaults() {
  state.baseUrl = state.baseUrl || defaultBaseUrl();
  state.tempToken = state.tempToken || "";
  state.longToken = state.longToken || "";
  state.lastOrderNumber = state.lastOrderNumber || "";
  state.lastPrintCode = state.lastPrintCode || "";
  state.partnerOrderNumber =
    state.partnerOrderNumber || `BM${String(Date.now()).slice(-6)}`;
  state.printExpiry = state.printExpiry || String(Date.now() + 5 * 60 * 1000);
}

function syncToUi() {
  els.baseUrl.value = state.baseUrl;
  els.tempToken.value = state.tempToken;
  els.longToken.value = state.longToken;
  els.vtpOrderNumber.value = state.lastOrderNumber;
  els.printCode.value = state.lastPrintCode;
  els.partnerOrderNumber.value = state.partnerOrderNumber;
  els.printExpiry.value = state.printExpiry;

  // Help the custom request headers keep up
  try {
    const headers = JSON.parse(els.customHeaders.value || "{}");
    if (state.longToken && (!headers.Token || headers.Token === "")) {
      headers.Token = state.longToken;
      els.customHeaders.value = JSON.stringify(headers, null, 2);
    }
  } catch {
    // ignore
  }
}

function setState(patch) {
  state = { ...state, ...patch };
  ensureDefaults();
  saveState(state);
  syncToUi();
}

function setOutput(meta, data) {
  els.lastMeta.textContent = meta;
  els.output.textContent = formatOut(meta, data);
}

function formatOut(meta, data) {
  const body = typeof data === "string" ? data : JSON.stringify(data, null, 2);
  return `// ${meta}\n${body ?? ""}`;
}

function setInlineOutput(outputEl, meta, data) {
  if (!outputEl) return;
  outputEl.textContent = formatOut(meta, data);
}

async function httpJson({ method, path, headers, body }) {
  const url = new URL(path, state.baseUrl).toString();
  const init = { method, headers: { ...(headers || {}) } };

  if (body !== undefined && method !== "GET") {
    init.headers["Content-Type"] = "application/json";
    init.body = JSON.stringify(body);
  }

  const started = Date.now();
  const res = await fetch(url, init);
  const elapsed = Date.now() - started;

  const text = await res.text();
  let parsed;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    parsed = text;
  }

  return { status: res.status, elapsed, data: parsed };
}

async function run(label, req, opts = {}) {
  try {
    const r = await httpJson(req);
    setOutput(`${label} — HTTP ${r.status} — ${r.elapsed}ms`, r.data);
    setInlineOutput(
      opts.outputEl,
      `${label} — HTTP ${r.status} — ${r.elapsed}ms`,
      r.data,
    );
    return r.data;
  } catch (err) {
    setOutput(`${label} — ERROR`, String(err?.message ?? err));
    setInlineOutput(
      opts.outputEl,
      `${label} — ERROR`,
      String(err?.message ?? err),
    );
    throw err;
  }
}

function bind(id, handler) {
  $(id).addEventListener("click", async (e) => {
    e.preventDefault();
    try {
      await handler();
    } catch (err) {
      // Ensure any unexpected handler-level error is visible to the user.
      setOutput(`${id} — ERROR`, String(err?.message ?? err));
    }
  });
}

// --- Buttons ---

bind("btnSaveConfig", () => {
  setState({
    baseUrl: els.baseUrl.value.trim() || defaultBaseUrl(),
    tempToken: els.tempToken.value.trim(),
    longToken: els.longToken.value.trim(),
    partnerOrderNumber:
      els.partnerOrderNumber.value.trim() || state.partnerOrderNumber,
    printExpiry: els.printExpiry.value.trim() || state.printExpiry,
  });
  setOutput("Config saved", state);
});

bind("btnClearLocal", () => {
  localStorage.removeItem(stateKey);
  state = {};
  ensureDefaults();
  saveState(state);
  syncToUi();
  setOutput("localStorage cleared", state);
});

bind("btnClearOutput", () => {
  els.output.textContent = "";
  els.lastMeta.textContent = "Chưa có request.";

  for (const id of [
    "outToken",
    "outPrice",
    "outOrder",
    "outPrint",
    "outCategories",
    "outCustom",
  ]) {
    const el = document.getElementById(id);
    if (el) el.textContent = "";
  }
});

bind("btnLogin", async () => {
  const data = await run(
    "Login",
    {
      method: "POST",
      path: "/v2/user/Login",
      body: {
        USERNAME: els.username.value.trim(),
        PASSWORD: els.password.value,
      },
    },
    { outputEl: document.getElementById("outToken") },
  );

  const tempToken = data?.data?.token || "";
  if (tempToken) setState({ tempToken });
});

bind("btnOwnerconnect", async () => {
  const data = await run(
    "Ownerconnect",
    {
      method: "POST",
      path: "/v2/user/ownerconnect",
      headers: { Token: els.tempToken.value.trim() },
      body: {
        USERNAME: els.username.value.trim(),
        PASSWORD: els.password.value,
      },
    },
    { outputEl: document.getElementById("outToken") },
  );

  const longToken = data?.data?.token || "";
  if (longToken) setState({ longToken });
});

bind("btnLoginVtp", async () => {
  const data = await run(
    "LoginVTP",
    {
      method: "POST",
      path: "/v2/user/LoginVTP",
      body: { token: els.vtpSecretToken.value.trim() },
    },
    { outputEl: document.getElementById("outToken") },
  );

  const longToken = data?.data?.token || "";
  if (longToken) setState({ longToken });
});

bind("btnGetPrice", async () => {
  await run(
    "GetPrice",
    {
      method: "POST",
      path: "/v2/order/getPrice",
      headers: { Token: els.longToken.value.trim() },
      body: {
        PRODUCT_WEIGHT: Number(els.weight.value || 0),
        PRODUCT_PRICE: 0,
        MONEY_COLLECTION: Number(els.cod.value || 0),
        ORDER_SERVICE_ADD: "",
        ORDER_SERVICE: els.orderService.value.trim(),
        PRODUCT_LENGTH: 0,
        PRODUCT_WIDTH: 0,
        PRODUCT_HEIGHT: 0,
        PRODUCT_TYPE: "HH",
        NATIONAL_TYPE: 1,
        SENDER_PROVINCE: 1,
        SENDER_DISTRICT: 25,
        SENDER_WARD: 498,
        RECEIVER_PROVINCE: 1,
        RECEIVER_DISTRICT: 4,
        RECEIVER_WARD: 74,
      },
    },
    { outputEl: document.getElementById("outPrice") },
  );
});

bind("btnGetPriceAll", async () => {
  await run(
    "GetPriceAll",
    {
      method: "POST",
      path: "/v2/order/getPriceAll",
      headers: { Token: els.longToken.value.trim() },
      body: {
        SENDER_DISTRICT: 25,
        SENDER_PROVINCE: 1,
        SENDER_WARD: 498,
        RECEIVER_DISTRICT: 4,
        RECEIVER_PROVINCE: 1,
        RECEIVER_WARD: 74,
        PRODUCT_TYPE: "HH",
        PRODUCT_WEIGHT: Number(els.weight.value || 0),
        PRODUCT_PRICE: 0,
        MONEY_COLLECTION: Number(els.cod.value || 0),
        PRODUCT_LENGTH: 0,
        PRODUCT_WIDTH: 0,
        PRODUCT_HEIGHT: 0,
        TYPE: 1,
      },
    },
    { outputEl: document.getElementById("outPrice") },
  );
});

bind("btnGetPriceNlp", async () => {
  await run(
    "GetPriceNlp",
    {
      method: "POST",
      path: "/v2/order/getPriceNlp",
      headers: { Token: els.longToken.value.trim() },
      body: {
        PRODUCT_WEIGHT: Number(els.weight.value || 0),
        PRODUCT_PRICE: 0,
        MONEY_COLLECTION: Number(els.cod.value || 0),
        ORDER_SERVICE_ADD: "",
        ORDER_SERVICE: els.orderService.value.trim(),
        SENDER_ADDRESS: els.senderAddress.value.trim(),
        RECEIVER_ADDRESS: els.receiverAddress.value.trim(),
        PRODUCT_LENGTH: 0,
        PRODUCT_WIDTH: 0,
        PRODUCT_HEIGHT: 0,
        PRODUCT_TYPE: "HH",
        NATIONAL_TYPE: 1,
      },
    },
    { outputEl: document.getElementById("outPrice") },
  );
});

bind("btnGetPriceAllNlp", async () => {
  await run(
    "GetPriceAllNlp",
    {
      method: "POST",
      path: "/v2/order/getPriceAllNlp",
      headers: { Token: els.longToken.value.trim() },
      body: {
        SENDER_ADDRESS: els.senderAddress.value.trim(),
        RECEIVER_ADDRESS: els.receiverAddress.value.trim(),
        RECEIVER_PROVINCE: 1,
        PRODUCT_TYPE: "HH",
        PRODUCT_WEIGHT: Number(els.weight.value || 0),
        PRODUCT_PRICE: 0,
        MONEY_COLLECTION: Number(els.cod.value || 0),
        PRODUCT_LENGTH: 0,
        PRODUCT_WIDTH: 0,
        PRODUCT_HEIGHT: 0,
        TYPE: 1,
      },
    },
    { outputEl: document.getElementById("outPrice") },
  );
});

bind("btnCreateOrderNlp", async () => {
  const partnerOrderNumber =
    els.partnerOrderNumber.value.trim() || `BM${String(Date.now()).slice(-6)}`;
  setState({ partnerOrderNumber });

  const data = await run(
    "CreateOrderNlp",
    {
      method: "POST",
      path: "/v2/order/createOrderNlp",
      headers: { Token: els.longToken.value.trim() },
      body: {
        ORDER_NUMBER: partnerOrderNumber,
        SENDER_FULLNAME: els.senderName.value.trim(),
        SENDER_ADDRESS: els.senderAddress.value.trim(),
        SENDER_PHONE: els.senderPhone.value.trim(),
        RECEIVER_FULLNAME: els.receiverName.value.trim(),
        RECEIVER_ADDRESS: els.receiverAddress.value.trim(),
        RECEIVER_PHONE: els.receiverPhone.value.trim(),
        PRODUCT_NAME: "Hàng test",
        PRODUCT_QUANTITY: 1,
        PRODUCT_PRICE: 0,
        PRODUCT_WEIGHT: Number(els.weight.value || 0),
        PRODUCT_LENGTH: 0,
        PRODUCT_WIDTH: 0,
        PRODUCT_HEIGHT: 0,
        ORDER_PAYMENT: Number(els.orderPayment.value || 3),
        ORDER_SERVICE: els.orderService.value.trim(),
        PRODUCT_TYPE: "HH",
        ORDER_SERVICE_ADD: null,
        ORDER_NOTE: "",
        MONEY_COLLECTION: Number(els.cod.value || 0),
        EXTRA_MONEY: 0,
        CHECK_UNIQUE: els.checkUnique.value === "true",
        ENABLE_SORT_CODE: true,
      },
    },
    { outputEl: document.getElementById("outOrder") },
  );

  const vtpOrderNumber = data?.data?.ORDER_NUMBER || "";
  if (vtpOrderNumber) setState({ lastOrderNumber: vtpOrderNumber });
});

bind("btnCreateOrderId", async () => {
  const partnerOrderNumber =
    els.partnerOrderNumber.value.trim() || `BM${String(Date.now()).slice(-6)}`;
  setState({ partnerOrderNumber });

  const data = await run(
    "CreateOrder (ID)",
    {
      method: "POST",
      path: "/v2/order/createOrder",
      headers: { Token: els.longToken.value.trim() },
      body: {
        ORDER_NUMBER: partnerOrderNumber,
        SENDER_FULLNAME: els.senderName.value.trim(),
        SENDER_ADDRESS: els.senderAddress.value.trim(),
        SENDER_PHONE: els.senderPhone.value.trim(),
        RECEIVER_FULLNAME: els.receiverName.value.trim(),
        RECEIVER_ADDRESS: els.receiverAddress.value.trim(),
        RECEIVER_PHONE: els.receiverPhone.value.trim(),
        PRODUCT_NAME: "Hàng test",
        PRODUCT_QUANTITY: 1,
        PRODUCT_PRICE: 0,
        PRODUCT_WEIGHT: Number(els.weight.value || 0),
        PRODUCT_LENGTH: 0,
        PRODUCT_WIDTH: 0,
        PRODUCT_HEIGHT: 0,
        ORDER_PAYMENT: Number(els.orderPayment.value || 3),
        ORDER_SERVICE: els.orderService.value.trim(),
        PRODUCT_TYPE: "HH",
        ORDER_SERVICE_ADD: null,
        ORDER_NOTE: "",
        MONEY_COLLECTION: Number(els.cod.value || 0),
        EXTRA_MONEY: 0,
        CHECK_UNIQUE: els.checkUnique.value === "true",
        ENABLE_SORT_CODE: true,
        SENDER_PROVINCE: 1,
        SENDER_DISTRICT: 25,
        SENDER_WARD: 498,
        RECEIVER_PROVINCE: 1,
        RECEIVER_DISTRICT: 4,
        RECEIVER_WARD: 74,
      },
    },
    { outputEl: document.getElementById("outOrder") },
  );

  const vtpOrderNumber = data?.data?.ORDER_NUMBER || "";
  if (vtpOrderNumber) setState({ lastOrderNumber: vtpOrderNumber });
});

bind("btnCancel", async () => {
  const vtpOrderNumber = els.vtpOrderNumber.value.trim();
  const data = await run(
    "Cancel (UpdateOrder TYPE=4)",
    {
      method: "POST",
      path: "/v2/order/UpdateOrder",
      headers: { Token: els.longToken.value.trim() },
      body: {
        TYPE: 4,
        ORDER_NUMBER: vtpOrderNumber,
        NOTE: els.cancelNote.value.trim(),
      },
    },
    { outputEl: document.getElementById("outOrder") },
  );

  return data;
});

bind("btnDeleteCanceled", async () => {
  const vtpOrderNumber = els.vtpOrderNumber.value.trim();
  await run(
    "Delete canceled (UpdateOrder TYPE=11)",
    {
      method: "POST",
      path: "/v2/order/UpdateOrder",
      headers: { Token: els.longToken.value.trim() },
      body: {
        TYPE: 11,
        ORDER_NUMBER: vtpOrderNumber,
        NOTE: "",
      },
    },
    { outputEl: document.getElementById("outOrder") },
  );
});

bind("btnEditOrder", async () => {
  const vtpOrderNumber = els.vtpOrderNumber.value.trim();
  await run(
    "Edit order",
    {
      method: "POST",
      path: "/v2/order/edit",
      headers: { Token: els.longToken.value.trim() },
      body: {
        ORDER_NUMBER: vtpOrderNumber,
        RECEIVER_FULLNAME: els.receiverName.value.trim(),
        RECEIVER_PHONE: els.receiverPhone.value.trim(),
        RECEIVER_ADDRESS: els.receiverAddress.value.trim(),
      },
    },
    { outputEl: document.getElementById("outOrder") },
  );
});

bind("btnPrintingCode", async () => {
  const vtpOrderNumber = els.vtpOrderNumber.value.trim();
  const expiry = Number(els.printExpiry.value || Date.now() + 5 * 60 * 1000);
  setState({ printExpiry: String(expiry) });

  const data = await run(
    "Printing code",
    {
      method: "POST",
      path: "/v2/order/printing-code",
      headers: { Token: els.longToken.value.trim() },
      body: {
        EXPIRY_TIME: expiry,
        ORDER_ARRAY: [vtpOrderNumber],
      },
    },
    { outputEl: document.getElementById("outPrint") },
  );

  const code = data?.message || "";
  if (code) setState({ lastPrintCode: code });
});

bind("btnPrintingUrl", async () => {
  const code = els.printCode.value.trim();
  if (!code) {
    setInlineOutput(
      document.getElementById("outPrint"),
      "Printing URL",
      "Missing print code",
    );
    return;
  }

  await run(
    "Printing URL",
    {
      method: "GET",
      path: `/v2/order/printing-url?code=${encodeURIComponent(code)}`,
    },
    { outputEl: document.getElementById("outPrint") },
  );
});

bind("btnOpenPrint", () => {
  const code = els.printCode.value.trim();
  if (!code) {
    setOutput("Open print", "Missing print code");
    setInlineOutput(
      document.getElementById("outPrint"),
      "Open print",
      "Missing print code",
    );
    return;
  }

  const url = new URL("/DigitalizePrint/report.do", state.baseUrl);
  url.searchParams.set("type", "1");
  url.searchParams.set("bill", code);
  url.searchParams.set("showPostage", "1");
  window.open(url.toString(), "_blank", "noopener,noreferrer");

  setInlineOutput(document.getElementById("outPrint"), "Open print", {
    url: url.toString(),
  });
});

bind("btnProvinces", async () => {
  await run(
    "Provinces",
    {
      method: "GET",
      path: "/v2/categories/listProvinceById?provinceId=-1",
    },
    { outputEl: document.getElementById("outCategories") },
  );
});

bind("btnDistricts", async () => {
  await run(
    "Districts",
    {
      method: "GET",
      path: "/v2/categories/listDistrict?provinceId=-1",
    },
    { outputEl: document.getElementById("outCategories") },
  );
});

bind("btnWards", async () => {
  await run(
    "Wards",
    {
      method: "GET",
      path: "/v2/categories/listWards?districtId=-1",
    },
    { outputEl: document.getElementById("outCategories") },
  );
});

bind("btnProvincesV3", async () => {
  await run(
    "Provinces v3",
    { method: "GET", path: "/v3/categories/listProvinceNew" },
    { outputEl: document.getElementById("outCategories") },
  );
});

bind("btnWardsV3", async () => {
  await run(
    "Wards v3",
    { method: "GET", path: "/v3/categories/listWardsNew?provinceId=-1" },
    { outputEl: document.getElementById("outCategories") },
  );
});

async function pushSimStatus(status, note) {
  const vtpOrderNumber = els.vtpOrderNumber.value.trim();
  if (!vtpOrderNumber) {
    setInlineOutput(
      document.getElementById("outOrder"),
      "Push status",
      "Missing VTP ORDER_NUMBER",
    );
    return;
  }

  await run(
    `Sim push status ${status}`,
    {
      method: "POST",
      path: "/sim/order/push-status",
      body: {
        ORDER_NUMBER: vtpOrderNumber,
        STATUS: status,
        NOTE: note ?? "",
      },
    },
    { outputEl: document.getElementById("outOrder") },
  );
}

function buildStatusButtons() {
  const container = document.getElementById("statusButtons");
  if (!container) return;

  container.innerHTML = "";
  const codes = Object.keys(statusCatalog)
    .map((x) => Number(x))
    .filter((n) => Number.isFinite(n))
    .sort((a, b) => a - b);

  for (const code of codes) {
    const btn = document.createElement("button");
    const name = statusCatalog[code] ?? "";
    btn.type = "button";
    btn.textContent = `${code} ${name}`.trim();
    btn.addEventListener("click", (e) => {
      e.preventDefault();
      pushSimStatus(code, name).catch(() => {});
    });
    container.appendChild(btn);
  }
}

async function refreshWebhookLog() {
  const url = new URL("/ui/webhook-log", state.baseUrl).toString();
  const res = await fetch(url);
  const data = await res.json();
  els.webhookLog.textContent = JSON.stringify(data, null, 2);
}

bind("btnOrderInspect", async () => {
  const vtpOrderNumber = els.vtpOrderNumber.value.trim();
  if (!vtpOrderNumber) {
    setInlineOutput(
      document.getElementById("outOrder"),
      "Inspect order",
      "Missing VTP ORDER_NUMBER",
    );
    return;
  }

  await run(
    "Inspect order",
    {
      method: "GET",
      path: `/sim/order/${encodeURIComponent(vtpOrderNumber)}`,
    },
    { outputEl: document.getElementById("outOrder") },
  );
});

bind("btnRefreshWebhook", async () => {
  try {
    await refreshWebhookLog();
  } catch (err) {
    els.webhookLog.textContent = String(err?.message ?? err);
  }
});

bind("btnClearWebhook", async () => {
  // Simple clear by clearing UI only (store is reset on restart).
  els.webhookLog.textContent = "";
});

let pollTimer = null;
els.pollWebhook.addEventListener("change", () => {
  if (els.pollWebhook.checked) {
    pollTimer = setInterval(() => {
      refreshWebhookLog().catch(() => {});
    }, 2000);
  } else {
    if (pollTimer) clearInterval(pollTimer);
    pollTimer = null;
  }
});

bind("btnCustomSend", async () => {
  const method = els.customMethod.value;
  const path = els.customPath.value.trim();

  let headers = {};
  let body = undefined;

  try {
    headers = JSON.parse(els.customHeaders.value || "{}");
  } catch {
    setOutput("Custom request", "Headers JSON không hợp lệ");
    return;
  }

  if (state.longToken && (!headers.Token || headers.Token === ""))
    headers.Token = state.longToken;

  if (method !== "GET") {
    try {
      body = JSON.parse(els.customBody.value || "{}");
    } catch {
      setOutput("Custom request", "Body JSON không hợp lệ");
      return;
    }
  }

  await run(
    `Custom ${method} ${path}`,
    { method, path, headers, body },
    { outputEl: document.getElementById("outCustom") },
  );
});

// Init
ensureDefaults();
setState(state);
buildStatusButtons();
