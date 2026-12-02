import type { Loan, Milestone, PaymentMethod, Project } from "../../lib/types";
import { units } from "./units.ts";

/**
 * Happy One Elite — cấu hình theo file "FINAL-HPOEL_PTG.xlsx" (sheet "HPOEL - PBG", phiếu báo giá dự kiến 11/11/2026).
 *
 *  - Giá bán chưa VAT, chưa phí bảo trì. Mọi ưu đãi tính trên giá bán (base "list").
 *  - VAT 10% trên giá sau ưu đãi (không trừ tiền sử dụng đất); phí bảo trì 2% trên giá sau ưu đãi.
 *  - Giai đoạn VBTT (2 đợt) thu trên giá sau ưu đãi CHƯA VAT; VAT của giai đoạn này thu cùng Đợt 1 ký HĐMB.
 *  - Giai đoạn HĐMB: tỷ lệ trên giá gồm VAT, Đợt 1 → Đợt 24 cách nhau 30 ngày, Đợt 25 bàn giao (+ PBT 2%), Đợt 26 GCN.
 *  - PTTT có vay: ô chữ đỏ = ngân hàng giải ngân, chữ xanh = CĐT tạm ứng (không tính vào tổng khách trả).
 *  - Chưa có giỏ hàng: nhân viên nhập mã căn, diện tích thông thủy và giá bán cả căn (customUnits).
 */

const VBTT_TO_CONTRACT = 6; // VBTT 31/12/2026 → HĐMB 30/06/2027
const CONTRACT = "Ký HĐMB (Dự kiến 30/06/2027)";
const HANDOVER = "Thông báo bàn giao nhà (Dự kiến 07/2029)"; // file ghi "Quý 3.2029" → tháng đầu quý
const CERTIFICATE = "Sau 30 ngày từ Đợt 25 – Thông báo nộp hồ sơ làm GCN";

type Row = [dot: number, percent: number, extra?: Partial<Milestone>];

function hdmb([dot, percent, extra = {}]: Row): Milestone {
  if (dot === 1) {
    return {
      label: "Đợt 1",
      due: CONTRACT,
      note: "Gồm VAT giai đoạn VBTT",
      percent,
      addPendingVat: true,
      monthsAfterContract: 0,
      ...extra,
    };
  }
  if (dot === 25) {
    return { label: "Đợt 25", due: HANDOVER, note: "Gồm phí bảo trì 2%", percent, includeMaintenance: true, ...extra };
  }
  if (dot === 26) return { label: "Đợt 26", due: CERTIFICATE, percent, remainder: true, ...extra };
  return {
    label: `Đợt ${dot}`,
    due: `Sau 30 ngày từ Đợt ${dot - 1}`,
    ...(dot === 14 ? { note: "Cất nóc" } : {}),
    percent,
    monthsAfterContract: dot - 1,
    ...extra,
  };
}

/** VBTT Đợt 1 5% + Đợt 2 (vbtt2) trên giá chưa VAT, rồi các đợt HĐMB */
function schedule(vbtt2: number, rows: Row[]): Milestone[] {
  return [
    {
      label: "VBTT – Đợt 1",
      due: "Ký VBTT",
      note: "Tính trên giá chưa VAT",
      percent: 0.05,
      percentBase: "net",
      applyCredits: true,
      monthsAfterContract: -VBTT_TO_CONTRACT,
    },
    {
      label: "VBTT – Đợt 2",
      due: "Sau 30 ngày từ VBTT Đợt 1",
      note: "Tính trên giá chưa VAT",
      percent: vbtt2,
      percentBase: "net",
      monthsAfterContract: 1 - VBTT_TO_CONTRACT,
    },
    ...rows.map(hdmb),
  ];
}

const range = (from: number, to: number, percent: number): Row[] =>
  Array.from({ length: to - from + 1 }, (_, i) => [from + i, percent]);

function method(id: string, name: string, summary: string, discount: number, milestones: Milestone[], loan?: Loan): PaymentMethod {
  return {
    id,
    name,
    summary,
    discounts: discount > 0 ? [{ label: `Ưu đãi theo tiến độ thanh toán (${name})`, percent: discount, base: "list" }] : [],
    milestones,
    ...(loan ? { loan } : {}),
  };
}

/** "HTLS 24 tháng" trong file; ân hạn gốc, thời hạn và LS sau hỗ trợ là giả định, nhân viên chỉnh được */
const LOAN: Loan = {
  bank: "Ngân hàng tài trợ dự án",
  policy: "Hỗ trợ lãi suất 24 tháng (HTLS 24 tháng).",
  supportMonths: 24,
  customerRate: 0,
  termYears: 20,
  rateAfter: 0.1,
  gracePrincipalMonths: 24,
};
/** Bảng tính tự gắn nhãn "Ngân hàng giải ngân" cho đợt payer = bank, nên không cần ghi chú */
const bank: Partial<Milestone> = { payer: "bank", note: undefined };

/** Loại sản phẩm theo mặt bằng trên 360.happyoneelite.vn (OFT = officetel → "OT" như Excel) */
export const HPOEL_UNIT_TYPES: Record<string, string> = {
  CH: "Căn hộ",
  OT: "Officetel",
  "TMDV-VP": "Thương mại dịch vụ – VP",
  TMDV: "Thương mại dịch vụ (shop)",
};

/** Đơn giá mặc định 59,8 triệu/m² thông thủy cho mọi loại; nhân viên sửa được trên bảng tính */
export const HPOEL_DEFAULT_PRICE: Record<string, number> = Object.fromEntries(Object.keys(HPOEL_UNIT_TYPES).map((k) => [k, 59_800_000]));

export const happyOneElite: Project = {
  id: "happy-one-elite",
  name: "Happy One Elite",
  developer: "Vạn Xuân Group",
  description: "784 căn: căn hộ, officetel & thương mại dịch vụ",
  unitTypes: HPOEL_UNIT_TYPES,
  defaultUnitPrice: HPOEL_DEFAULT_PRICE,
  timeline: { contractMonth: "2027-06", handoverMonth: "2029-07" },
  vatRate: 0.1,
  maintenanceRate: 0.02,
  priceArea: "net",
  customUnits: true,
  optionalDiscounts: [
    {
      id: "kh-than-thiet",
      label: "Ưu đãi khách hàng thân thiết",
      options: [0, 0.005, 0.0075, 0.01, 0.015],
      default: 0,
      base: "list",
    },
    {
      id: "mua-si",
      label: "Ưu đãi mua sỉ",
      options: [0, 0.005, 0.01, 0.015, 0.02],
      default: 0,
      base: "list",
    },
  ],
  // Ưu đãi khảo sát nguyện vọng: số tiền cố định trừ vào VBTT Đợt 1, không giảm giá bán / tổng HĐMB
  paymentCredits: [
    {
      id: "khao-sat-nguyen-vong",
      label: "Ưu đãi khảo sát nguyện vọng",
      options: [0, 12_500_000, 25_000_000, 37_500_000, 50_000_000],
      default: 0,
    },
  ],
  units,
  methods: [
    method(
      "khong-vay-chuan",
      "Không vay – Chuẩn",
      "Ưu đãi 2% · giãn theo tiến độ, 25% khi bàn giao",
      0.02,
      schedule(0.05, [[1, 0.05], [2, 0.05], ...range(3, 12, 0.025), [14, 0.1], [16, 0.03], [18, 0.03], [20, 0.03], [22, 0.03], [24, 0.03], [25, 0.25], [26, 0.05]]),
    ),
    method(
      "khong-vay-linh-hoat",
      "Không vay – Linh hoạt",
      "1.5% mỗi 30 ngày, 45% khi bàn giao",
      0,
      schedule(0.05, [[1, 0.05], ...range(2, 13, 0.015), [14, 0.02], ...range(15, 24, 0.015), [25, 0.45], [26, 0.05]]),
    ),
    method(
      "khong-vay-nhanh-40",
      "Không vay – Nhanh 40%",
      "Ưu đãi 6% · 45% trong giai đoạn VBTT",
      0.06,
      schedule(0.4, [[1, 0], [14, 0.1], [16, 0.05], [18, 0.05], [20, 0.05], [25, 0.25], [26, 0.05]]),
    ),
    method(
      "khong-vay-nhanh-65",
      "Không vay – Nhanh 65%",
      "Ưu đãi 10% · 70% trong giai đoạn VBTT",
      0.1,
      schedule(0.65, [[1, 0], [25, 0.25], [26, 0.05]]),
    ),
    method(
      "khong-vay-nhanh-90",
      "Không vay – Nhanh 90%",
      "Ưu đãi 17% · 95% trong giai đoạn VBTT",
      0.17,
      schedule(0.9, [[1, 0], [25, 0], [26, 0.05]]),
    ),
    method(
      "co-vay-doi-ung",
      "Có vay – Đối ứng",
      "Hỗ trợ lãi suất 24 tháng · Ngân hàng giải ngân 70%",
      0,
      schedule(0.05, [
        [1, 0.05],
        [2, 0.35, bank],
        [14, 0.1],
        [18, 0.1, bank],
        [25, 0.2, { ...bank, includeMaintenance: undefined }],
        [25, 0.05],
        [26, 0.05, bank],
      ]),
      LOAN,
    ),
    method(
      "co-vay-linh-hoat",
      "Có vay – Linh hoạt",
      "Hỗ trợ lãi suất 24 tháng · CĐT tạm ứng 10% · Ngân hàng giải ngân 45%",
      0,
      schedule(0.05, [
        [1, 0, { note: "Gồm VAT giai đoạn VBTT. CĐT tạm ứng 10% giá trị căn hộ gồm VAT khi ký HĐMB (khách không thanh toán khoản này)" }],
        [2, 0.45, bank],
        [3, 0.025],
        [4, 0.025],
        [14, 0.05],
        [15, 0.025],
        [16, 0.025],
        [25, 0.25],
        [26, 0.05],
      ]),
      LOAN,
    ),
  ],
  notes: [
    "Giá bán chưa bao gồm thuế VAT, chưa phí bảo trì, chưa trừ ưu đãi. Các ưu đãi tính trên giá bán.",
    "Giai đoạn VBTT thanh toán theo giá sau ưu đãi chưa VAT; VAT của giai đoạn này thu cùng Đợt 1 khi ký HĐMB.",
    "Ưu đãi khảo sát nguyện vọng trừ vào VBTT Đợt 1, không làm giảm giá bán và giá trị HĐMB.",
    "Giá trị trên bảng tính chỉ mang tính chất tham khảo, giá trị thực tế căn cứ theo Hợp đồng mua bán.",
  ],
};
