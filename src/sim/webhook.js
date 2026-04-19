import { config } from "./config.js";
import { nowVtpDatetimeString } from "./store.js";
import { statusCatalog } from "./data.js";

export async function sendWebhook({ order, status, note }) {
  if (!config.webhookUrl) return;

  const payload = {
    DATA: {
      ORDER_NUMBER: order.vtpOrderNumber,
      ORDER_REFERENCE: order.partnerOrderNumber ?? order.vtpOrderNumber,
      ORDER_STATUSDATE: nowVtpDatetimeString(new Date()),
      ORDER_STATUS: status,
      STATUS_NAME: statusCatalog[status] ?? "Unknown",
      LOCALION_CURRENTLY:
        order.locationCurrently ?? "HNI, GLM, Bưu cục Gia Lâm - HNI - Hà Nội",
      NOTE: note ?? "",
      MONEY_COLLECTION: Number(order.moneyCollection ?? 0),
      MONEY_FEECOD: Number(order.moneyFeeCod ?? 0),
      MONEY_TOTALFEE: Number(order.moneyTotalFee ?? 0),
      MONEY_TOTAL: Number(order.moneyTotal ?? 0),
      MONEY_TOTALVAT: Number(order.moneyVat ?? 0),
      EXPECTED_DELIVERY:
        order.expectedDelivery ?? "Dịch vụ chưa quy định chỉ tiêu",
      PRODUCT_WEIGHT: Number(order.productWeight ?? 0),
      ORDER_SERVICE: order.orderService ?? null,
      ORDER_SERVICE_ADD: order.orderServiceAdd ?? null,
      ORDER_PAYMENT: Number(order.orderPayment ?? 1),
      EXPECTED_DELIVERY_DATE: null,
      DETAIL: [],
      VOUCHER_VALUE: 0,
      MONEY_COLLECTION_ORIGIN: null,
      EMPLOYEE_NAME: order.employeeName ?? "Phạm Minh Đức",
      EMPLOYEE_PHONE: order.employeePhone ?? "84967299927",
      IS_RETURNING: false,
      POD: { IMAGES: [] },
      REASON_CODE: null,
      RECEIVER_FULLNAME: order.receiverFullname ?? null,
      LOCATION_CURRENTLY:
        order.locationCurrently ?? "HNI, GLM, Bưu cục Gia Lâm - HNI - Hà Nội",
    },
    TOKEN: config.webhookSecret ?? "",
  };

  try {
    const headers = { "Content-Type": "application/json" };
    if (config.webhookSecret) headers.Authorization = config.webhookSecret;

    await fetch(config.webhookUrl, {
      method: "POST",
      headers,
      body: JSON.stringify(payload),
    });
  } catch (err) {
    // eslint-disable-next-line no-console
    console.warn("[vtp-sim] webhook send failed:", err?.message ?? err);
  }
}

export function scheduleAutoJourney({ order, pushStatus }) {
  if (!config.autoJourney) return;

  const plan = [
    { status: 103, delayMs: 1500, note: "Bưu cục tiếp nhận đơn hàng" },
    { status: 104, delayMs: 2500, note: "Phân công bưu tá nhận hàng" },
    { status: 105, delayMs: 3500, note: "Bưu tá đã nhận hàng" },
    { status: 200, delayMs: 5500, note: "Nhập doanh thu tại bưu cục gốc" },
    { status: 300, delayMs: 8500, note: "Khai thác đi" },
    { status: 400, delayMs: 11500, note: "Khai thác đến" },
    { status: 500, delayMs: 14500, note: "Phân công bưu tá đi phát" },
    { status: 501, delayMs: 17500, note: "Phát thành công" },
  ];

  for (const step of plan) {
    setTimeout(() => {
      try {
        pushStatus(step.status, step.note);
      } catch {
        // ignore
      }
    }, step.delayMs);
  }
}
