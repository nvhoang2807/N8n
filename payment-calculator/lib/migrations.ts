import { HPOEL_DEFAULT_PRICE, HPOEL_UNIT_TYPES, happyOneElite } from "../data/happy-one-elite/index.ts";
import { imperiaSensaPark } from "../data/imperia-sensa-park/index.ts";
import {
  serenaRiverside,
  SPECIAL_METHODS as serenaSpecialMethods,
  specialMethod as serenaSpecialMethod,
  specialMethod2 as serenaSpecialMethod2,
} from "../data/serena-riverside/index.ts";
import { NORTON_UNIT_PRICE, NORTON_UNIT_TYPES } from "../data/norton-park/index.ts";
import { units as nortonUnits } from "../data/norton-park/units.ts";
import type { Project } from "./types";

/**
 * Sửa dữ liệu dự án đã lưu trên Blob khi cấu hình trong code thay đổi, mà không cần bấm "Cập nhật"
 * trong admin. Mỗi bước chỉ sửa đúng phần cần sửa (giữ nguyên các chỉnh sửa khác trong admin),
 * chạy một lần cho mỗi dự án và được ghi lại trong project.migrations.
 */
/** "Quý 2/2027" / "quý IV/2028" → tháng đầu của quý: "04/2027" / "10/2028" */
export function quarterToMonth(text: string): string {
  const roman: Record<string, number> = { I: 1, II: 2, III: 3, IV: 4 };
  return text.replace(/Quý\s*(IV|III|II|I|[1-4])\s*\/\s*(\d{4})/gi, (_, q: string, y: string) => {
    const n = roman[q.toUpperCase()] ?? Number(q);
    return `${String((n - 1) * 3 + 1).padStart(2, "0")}/${y}`;
  });
}

/** Quy các mốc "Quý X/YYYY" trong lịch thanh toán ra tháng cố định */
function quartersToMonths(p: Project): Project {
  return {
    ...p,
    methods: p.methods.map((m) => ({
      ...m,
      milestones: m.milestones.map((x) => ({
        ...x,
        due: quarterToMonth(x.due),
        ...(x.note !== undefined ? { note: quarterToMonth(x.note) } : {}),
      })),
    })),
  };
}

export type Migration = { id: string; projectId: string; apply: (p: Project) => Project };

export const migrations: Migration[] = [
  {
    // PTTT Vay & Đặc biệt của Imperia Sensa Park không có chiết khấu PTTT (file Excel ghi 5% là nhầm)
    id: "2026-10-isp-vay-dac-biet-khong-ck",
    projectId: "imperia-sensa-park",
    apply: (p) => ({
      ...p,
      methods: p.methods.map((m) =>
        m.id === "pttt-vay" || m.id === "pttt-dac-biet"
          ? { ...m, discounts: [], summary: m.summary.replace(/^CK\s*[\d.,]+%\s*·\s*/i, "") }
          : m,
      ),
    }),
  },
  {
    // Ghi đè toàn bộ cấu hình Imperia Sensa Park bằng bản trong code (theo yêu cầu "deploy đè"),
    // chỉ giữ thứ tự, ẩn/hiện, màu và ảnh đại diện đã chỉnh trong admin
    id: "2026-10-isp-ghi-de-tu-code",
    projectId: "imperia-sensa-park",
    apply: (p) => ({
      ...imperiaSensaPark,
      order: p.order ?? imperiaSensaPark.order,
      hidden: p.hidden,
      color: p.color,
      image: p.image,
      migrations: p.migrations,
      updatedAt: p.updatedAt,
    }),
  },
  {
    // Norton Park: đơn giá tham khảo căn hộ 66 triệu/m²
    id: "2026-10-norton-don-gia-66tr",
    projectId: "norton-park",
    apply: (p) => ({
      ...p,
      defaultUnitPrice: { ...p.defaultUnitPrice, "1PN": 66_000_000, "2PN": 66_000_000, "3PN": 66_000_000 },
    }),
  },
  {
    // Norton Park: khoản đầu là "Đặt chỗ" 100 triệu (cấn trừ vào đợt ký HĐMB)
    id: "2026-10-norton-dat-cho-100tr",
    projectId: "norton-park",
    apply: (p) => ({
      ...p,
      methods: p.methods.map((m) => ({
        ...m,
        milestones: m.milestones.map((x) =>
          x.advance && x.amount !== undefined
            ? { ...x, label: "Đặt chỗ", due: "Đặt chỗ", amount: 100_000_000 }
            : x.deductAdvances && x.note === "Đã cấn trừ tiền đặt cọc"
              ? { ...x, note: "Đã cấn trừ tiền đặt chỗ" }
              : x,
        ),
      })),
    }),
  },
  {
    // Norton Park: 63 layout (mã, cảnh quan, DT tim tường/thông thủy) từ nortonpark.com.vn/calculator;
    // giữ các căn đã nhập tay trong admin nếu mã chưa có trong danh sách
    id: "2026-10-norton-63-layout",
    projectId: "norton-park",
    apply: (p) => {
      const codes = new Set(nortonUnits.map((u) => u.code));
      return {
        ...p,
        description: "Phân khu B · 63 layout căn hộ, Duplex & Podium Shop",
        unitTypes: { ...p.unitTypes, ...NORTON_UNIT_TYPES },
        defaultUnitPrice: { ...p.defaultUnitPrice, ...NORTON_UNIT_PRICE },
        units: [...nortonUnits, ...p.units.filter((u) => !codes.has(u.code))],
      };
    },
  },
  {
    // Norton Park: mỗi layout có giá dự kiến riêng như trên nortonpark.com.vn (đơn giá quy ra = giá ÷ DT tim tường)
    id: "2026-10-norton-gia-tung-can",
    projectId: "norton-park",
    apply: (p) => {
      const byCode = new Map(nortonUnits.map((u) => [u.code, u]));
      return { ...p, units: p.units.map((u) => byCode.get(u.code) ?? u) };
    },
  },
  {
    // Norton Park: Duplex & Podium Shop chưa có giá công khai → tạm 70 triệu/m² tim tường
    id: "2026-10-norton-duplex-shop-70tr",
    projectId: "norton-park",
    apply: (p) => {
      const byCode = new Map(nortonUnits.map((u) => [u.code, u]));
      return {
        ...p,
        defaultUnitPrice: { ...p.defaultUnitPrice, Duplex: 70_000_000, SHOP: 70_000_000 },
        units: p.units.map((u) => (u.type === "Duplex" || u.type === "SHOP" ? (byCode.get(u.code) ?? u) : u)),
      };
    },
  },
  {
    // Serena Riverside: thêm PTTT Đặc biệt (Tờ trình 13/10/2026), giữ nguyên các PTTT đang có
    id: "2026-10-serena-pttt-dac-biet",
    projectId: "serena-riverside",
    apply: (p) =>
      p.methods.some((m) => m.id === serenaSpecialMethod.id) ? p : { ...p, methods: [...p.methods, serenaSpecialMethod] },
  },
  {
    // Serena Riverside: đưa PTTT Đặc biệt lên đầu danh sách
    id: "2026-10-serena-dac-biet-len-dau",
    projectId: "serena-riverside",
    apply: (p) => ({
      ...p,
      methods: [
        ...p.methods.filter((m) => m.id === serenaSpecialMethod.id),
        ...p.methods.filter((m) => m.id !== serenaSpecialMethod.id),
      ],
    }),
  },
  {
    // Serena Riverside: PTTT Đặc biệt 1 & 2 theo Thông báo 11/2026/TB-ĐP (ký quỹ 5%, ghi chú tiến độ mới),
    // thay bản Đặc biệt cũ, đặt cả hai lên đầu danh sách
    id: "2026-10-serena-dac-biet-1-2",
    projectId: "serena-riverside",
    apply: (p) => ({
      ...p,
      methods: [
        serenaSpecialMethod,
        serenaSpecialMethod2,
        ...p.methods.filter((m) => m.id !== serenaSpecialMethod.id && m.id !== serenaSpecialMethod2.id),
      ],
    }),
  },
  {
    // Serena Riverside: Thông báo 11 & 12/2026/TB-ĐP — Đặc biệt 2 điều kiện vay 40%; thêm 2 PTTT
    // "Tự thanh toán Đợt 23" (không vay, CK 2.5% giá trị HĐMB). 4 PTTT đặc biệt ở đầu danh sách
    id: "2026-10-serena-dac-biet-tb-11-12",
    projectId: "serena-riverside",
    apply: (p) => {
      const ids = new Set(serenaSpecialMethods.map((m) => m.id));
      return { ...p, methods: [...serenaSpecialMethods, ...p.methods.filter((m) => !ids.has(m.id))] };
    },
  },
  {
    // Serena Riverside: bỏ 2 PTTT "Tự thanh toán Đợt 23" — CK 2.5% khi tự trả Đợt 23 chỉ ghi chú, không đưa vào tính
    id: "2026-10-serena-bo-tu-thanh-toan",
    projectId: "serena-riverside",
    apply: (p) => {
      const byId = new Map(serenaSpecialMethods.map((m) => [m.id, m]));
      return {
        ...p,
        methods: p.methods
          .filter((m) => m.id !== "pttt-dac-biet-tu-tt" && m.id !== "pttt-dac-biet-2-tu-tt")
          .map((m) => byId.get(m.id) ?? m),
      };
    },
  },
  {
    // Serena Riverside: mốc thời gian cố định (HĐMB 04/2027, bàn giao 10/2028) thay cho "Quý 2/2027", "Quý 4/2028"
    id: "2026-10-serena-moc-thang",
    projectId: "serena-riverside",
    apply: (p) => ({ ...quartersToMonths(p), timeline: p.timeline ?? { contractMonth: "2027-04", handoverMonth: "2028-10" } }),
  },
  {
    // Imperia Sensa Park: HĐMB 01/2027, bàn giao 10/2028
    id: "2026-10-isp-moc-thang",
    projectId: "imperia-sensa-park",
    apply: (p) => ({ ...quartersToMonths(p), timeline: p.timeline ?? { contractMonth: "2027-01", handoverMonth: "2028-10" } }),
  },
  {
    // Norton Park: HĐMB 12/2026, bàn giao 09/2029
    id: "2026-10-norton-moc-thang",
    projectId: "norton-park",
    apply: (p) => ({ ...p, timeline: p.timeline ?? { contractMonth: "2026-12", handoverMonth: "2029-09" } }),
  },
  {
    // Serena Riverside: câu từ lịch thanh toán và chính sách theo file "A-07-05 BẢNG TẠM TÍNH GIÁ".
    // Chỉ chép chữ (tên đợt, thời điểm, ghi chú, mô tả, chính sách vay) theo mã PTTT khi số đợt khớp;
    // giữ nguyên tỷ lệ, số tiền và mọi chỉnh sửa khác trong admin
    id: "2026-11-serena-cau-tu-theo-file",
    projectId: "serena-riverside",
    apply: (p) => ({
      ...p,
      methods: p.methods.map((m) => {
        const code = serenaRiverside.methods.find((c) => c.id === m.id);
        if (!code) return m;
        const sameShape = code.milestones.length === m.milestones.length;
        return {
          ...m,
          summary: code.summary,
          milestones: sameShape
            ? m.milestones.map((x, i) => {
                const c = code.milestones[i];
                const { note: _drop, ...rest } = x;
                return { ...rest, label: c.label, due: c.due, ...(c.note !== undefined ? { note: c.note } : {}) };
              })
            : m.milestones,
          ...(m.loan && code.loan ? { loan: { ...m.loan, policy: code.loan.policy } } : {}),
        };
      }),
    }),
  },
  {
    // Serena Riverside: mã căn, loại, hướng, diện tích tim tường / thông thủy theo file "GIỎ HÀNG SERENA" (613 căn,
    // nguồn đúng nhất) — ghi đè các căn trùng mã; căn nhân viên tự thêm (mã không có trong file) được giữ lại
    id: "2026-11-serena-can-ho-theo-gio-hang",
    projectId: "serena-riverside",
    apply: (p) => {
      const inFile = new Set(serenaRiverside.units.map((u) => u.code));
      return { ...p, units: [...serenaRiverside.units, ...p.units.filter((u) => !inFile.has(u.code))] };
    },
  },
  {
    // Serena Riverside: thêm chiết khấu Happy Surprise 1.5% (file A-07-05), mặc định không áp dụng
    id: "2026-11-serena-happy-surprise",
    projectId: "serena-riverside",
    apply: (p) => {
      const add = serenaRiverside.optionalDiscounts.find((d) => d.id === "happy-surprise")!;
      return p.optionalDiscounts.some((d) => d.id === add.id) ? p : { ...p, optionalDiscounts: [...p.optionalDiscounts, add] };
    },
  },
  {
    // Happy One Elite: 784 căn theo mặt bằng từng tầng (360.happyoneelite.vn/floor-plan) và các loại sản phẩm tương ứng;
    // căn nhân viên tự thêm (mã không có trong danh sách) được giữ lại
    id: "2026-12-hpoel-can-theo-mat-bang",
    projectId: "happy-one-elite",
    apply: (p) => {
      const inFile = new Set(happyOneElite.units.map((u) => u.code));
      return {
        ...p,
        description: happyOneElite.description,
        unitTypes: { ...p.unitTypes, ...HPOEL_UNIT_TYPES },
        defaultUnitPrice: { ...p.defaultUnitPrice, ...HPOEL_DEFAULT_PRICE },
        units: [...happyOneElite.units, ...p.units.filter((u) => !inFile.has(u.code))],
      };
    },
  },
];

/** Dự án mới trong code (data/) tự được thêm lên kho đã khởi tạo, không cần bấm "+ Thêm" trong admin */
export const AUTO_ADD = ["norton-park", "happy-one-elite"];

/** Áp các bước chưa chạy cho dự án; changed = true nếu cần ghi lại */
export function applyMigrations(project: Project): { project: Project; changed: boolean } {
  const done = new Set(project.migrations ?? []);
  let next = project;
  let changed = false;
  for (const m of migrations) {
    if (m.projectId !== project.id || done.has(m.id)) continue;
    next = { ...m.apply(next), migrations: [...(next.migrations ?? []), m.id] };
    changed = true;
  }
  return { project: next, changed };
}
