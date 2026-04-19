export const provinces = [
  { PROVINCE_ID: 1, PROVINCE_CODE: "HNI", PROVINCE_NAME: "Hà Nội" },
  { PROVINCE_ID: 2, PROVINCE_CODE: "HCM", PROVINCE_NAME: "Hồ Chí Minh" },
];

export const districts = [
  {
    DISTRICT_ID: 4,
    DISTRICT_VALUE: "0004",
    DISTRICT_NAME: "QUẬN HOÀNG MAI",
    PROVINCE_ID: 1,
  },
  {
    DISTRICT_ID: 25,
    DISTRICT_VALUE: "0025",
    DISTRICT_NAME: "QUẬN NAM TỪ LIÊM",
    PROVINCE_ID: 1,
  },
  {
    DISTRICT_ID: 43,
    DISTRICT_VALUE: "0043",
    DISTRICT_NAME: "QUẬN 1",
    PROVINCE_ID: 2,
  },

  // NEW district marker for "2-level address" (post-merge). Example for Hà Nội
  {
    DISTRICT_ID: 100000001,
    DISTRICT_VALUE: "NEW",
    DISTRICT_NAME: "Bỏ qua - Sử dụng địa chỉ 2 cấp",
    PROVINCE_ID: 1,
  },
];

export const wards = [
  { WARDS_ID: 74, WARDS_NAME: "PHƯỜNG ĐỊNH CÔNG", DISTRICT_ID: 4 },
  { WARDS_ID: 498, WARDS_NAME: "PHƯỜNG ĐẠI MỖ", DISTRICT_ID: 25 },
  { WARDS_ID: 405, WARDS_NAME: "PHƯỜNG THẠCH BÀN", DISTRICT_ID: 4 },
  { WARDS_ID: 25, WARDS_NAME: "PHƯỜNG NGUYỄN THÁI BÌNH", DISTRICT_ID: 43 },
];

export const services = [
  {
    MA_DV_CHINH: "PHS",
    TEN_DICHVU: "Nội tỉnh tiết kiệm",
    THOI_GIAN: "48 giờ",
    EXTRA_SERVICE: [
      { SERVICE_CODE: "GBP", SERVICE_NAME: "Báo phát", DESCRIPTION: null },
      {
        SERVICE_CODE: "XMG",
        SERVICE_NAME: "Thu tiền xem hàng",
        DESCRIPTION: null,
      },
    ],
  },
  {
    MA_DV_CHINH: "VCN",
    TEN_DICHVU: "Chuyển phát nhanh",
    THOI_GIAN: "24 giờ",
    EXTRA_SERVICE: [
      {
        SERVICE_CODE: "GGD",
        SERVICE_NAME: "Giao tại điểm giao dịch",
        DESCRIPTION: null,
      },
    ],
  },
  {
    MA_DV_CHINH: "VCBO",
    TEN_DICHVU: "Chuyển phát bưu kiện",
    THOI_GIAN: "48 giờ",
    EXTRA_SERVICE: [],
  },
];

export const statusCatalog = {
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

export const finalStatuses = new Set([101, 107, 201, 501, 503, 504]);
