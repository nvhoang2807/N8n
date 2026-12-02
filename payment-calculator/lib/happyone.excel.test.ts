import { test } from "node:test";
import assert from "node:assert/strict";
import { computeQuote } from "./calc.ts";
import { validateProject } from "./validate.ts";
import { happyOneElite as hpo } from "../data/happy-one-elite/index.ts";

// Số liệu lấy từ file "FINAL-HPOEL_PTG.xlsx" (sheet HPOEL - PBG): căn EA.01.01, giá bán 3.150.000.000,
// ưu đãi KH thân thiết 1.5% + mua sỉ 2%. Mỗi đợt bỏ các dòng 0 đ; Đợt 25 = tỷ lệ bàn giao + phí bảo trì.
const rep = (n: number, v: number) => Array<number>(n).fill(v);
const excel: Record<string, { total: number; bank: number; schedule: number[] }> = {
  "khong-vay-chuan": {
    total: 3_333_960_000,
    bank: 0,
    schedule: [148_837_500, 148_837_500, 193_488_750, 163_721_250, ...rep(10, 81_860_625), 327_442_500, ...rep(5, 98_232_750), 818_606_250 + 59_535_000, 163_721_250],
  },
  "khong-vay-linh-hoat": {
    total: 3_404_520_000,
    bank: 0,
    schedule: [151_987_500, 151_987_500, 197_583_750, ...rep(12, 50_155_875), 66_874_500, ...rep(10, 50_155_875), 1_504_676_250 + 60_795_000, 167_186_250],
  },
  "khong-vay-nhanh-40": {
    total: 3_192_840_000,
    bank: 0,
    schedule: [142_537_500, 1_140_300_000, 128_283_750, 313_582_500, ...rep(3, 156_791_250), 783_956_250 + 57_015_000, 156_791_250],
  },
  "khong-vay-nhanh-65": {
    total: 3_051_720_000,
    bank: 0,
    schedule: [136_237_500, 1_771_087_500, 190_732_500, 749_306_250 + 54_495_000, 149_861_250],
  },
  "khong-vay-nhanh-90": {
    total: 2_804_760_000,
    bank: 0,
    schedule: [125_212_500, 2_253_825_000, 237_903_750, 50_085_000, 137_733_750],
  },
  "co-vay-doi-ung": {
    total: 3_404_520_000,
    bank: 1_170_303_750 + 334_372_500 + 668_745_000 + 167_186_250,
    schedule: [151_987_500, 151_987_500, 197_583_750, 1_170_303_750, 334_372_500, 334_372_500, 668_745_000, 167_186_250 + 60_795_000, 167_186_250],
  },
  "co-vay-linh-hoat": {
    total: 3_404_520_000,
    bank: 1_504_676_250,
    schedule: [151_987_500, 151_987_500, 30_397_500, 1_504_676_250, 83_593_125, 83_593_125, 167_186_250, 83_593_125, 83_593_125, 835_931_250 + 60_795_000, 167_186_250],
  },
};

test("Happy One Elite: khớp file Excel — đủ 7 PTTT, từng đợt", () => {
  assert.equal(hpo.methods.length, Object.keys(excel).length);
  for (const [id, expected] of Object.entries(excel)) {
    const q = computeQuote(hpo, hpo.methods.find((m) => m.id === id)!, {
      listPrice: 3_150_000_000,
      netArea: 50.59,
      optionalDiscounts: { "kh-than-thiet": 0.015, "mua-si": 0.02 },
    });
    assert.equal(q.total, expected.total, `${id}: tổng`);
    assert.equal(q.mismatch, 0, `${id}: lệch tổng`);
    assert.equal(q.bankPays, expected.bank, `${id}: ngân hàng giải ngân`);
    assert.deepEqual(
      q.schedule.map((r) => r.amount).filter((a) => a !== 0),
      expected.schedule,
      `${id}: lịch thanh toán`,
    );
  }
});

test("Happy One Elite: ưu đãi khảo sát nguyện vọng trừ vào VBTT Đợt 1, tổng HĐMB giữ nguyên", () => {
  const input = {
    listPrice: 3_150_000_000,
    netArea: 50.59,
    optionalDiscounts: { "kh-than-thiet": 0.015, "mua-si": 0.02 },
  };
  for (const method of hpo.methods) {
    const base = computeQuote(hpo, method, input);
    const q = computeQuote(hpo, method, {
      ...input,
      optionalDiscounts: { ...input.optionalDiscounts, "khao-sat-nguyen-vong": 37_500_000 },
    });
    assert.equal(q.total, base.total, `${method.id}: tổng HĐMB không đổi`);
    assert.equal(q.creditApplied, 37_500_000);
    assert.equal(q.mismatch, 0, `${method.id}: lệch`);
    assert.equal(q.schedule[0].label, "VBTT – Đợt 1");
    assert.equal(q.schedule[0].amount, base.schedule[0].amount - 37_500_000, `${method.id}: VBTT Đợt 1`);
    assert.equal(q.schedule[0].credit, 37_500_000);
    // Các đợt sau (kể cả đợt cuối "phần còn lại") giữ nguyên
    assert.deepEqual(
      q.schedule.slice(1).map((r) => r.amount),
      base.schedule.slice(1).map((r) => r.amount),
      `${method.id}: các đợt sau`,
    );
    assert.equal(q.customerPays, base.customerPays - 37_500_000);
  }
});

test("Happy One Elite: cấu hình hợp lệ, mốc VBTT trước HĐMB 6 tháng", () => {
  const { errors } = validateProject(hpo);
  assert.deepEqual(errors, []);
  const q = computeQuote(hpo, hpo.methods[0], {
    listPrice: 3_150_000_000,
    netArea: 50.59,
    timeline: { contract: "2027-06", handover: "2029-07", start: "2026-12" },
  });
  assert.deepEqual(
    q.schedule.slice(0, 3).map((r) => r.month),
    ["2026-12", "2027-01", "2027-06"],
  );
  assert.equal(q.schedule.find((r) => r.label === "Đợt 25")!.month, "2029-07");
});

test("Ưu đãi trừ vào đợt thanh toán: kiểm tra cấu hình khi lưu trong admin", () => {
  const credit = hpo.paymentCredits![0];
  const check = (patch: Partial<typeof hpo>) => validateProject({ ...hpo, ...patch });

  // Mức mặc định ngoài danh sách, tên trống, trùng mã với chiết khấu % → lỗi
  assert.ok(check({ paymentCredits: [{ ...credit, default: 1 }] }).errors.some((e) => e.includes("mức mặc định")));
  assert.ok(check({ paymentCredits: [{ ...credit, label: " " }] }).errors.some((e) => e.includes("chưa đặt tên")));
  assert.ok(check({ paymentCredits: [{ ...credit, id: "mua-si" }] }).errors.some((e) => e.includes("Trùng mã ưu đãi")));

  // Có ưu đãi nhưng PTTT không có đợt nào tick "Trừ ưu đãi" → nhắc
  const noTick = hpo.methods.map((m) => ({ ...m, milestones: m.milestones.map(({ applyCredits: _a, ...x }) => x) }));
  assert.equal(check({ methods: noTick }).warnings.filter((w) => w.includes("chưa có đợt nào tick")).length, hpo.methods.length);

  // Dự án khác không khai báo ưu đãi loại này: không bắt buộc, không nhắc gì
  assert.deepEqual(check({ paymentCredits: [], methods: noTick }).errors, []);
  assert.equal(check({ paymentCredits: [], methods: noTick }).warnings.some((w) => w.includes("Trừ ưu đãi")), false);

  // Không tick ở đợt "phần còn lại"
  const onRemainder = hpo.methods.map((m) => ({
    ...m,
    milestones: m.milestones.map((x) => (x.remainder ? { ...x, applyCredits: true } : x)),
  }));
  assert.ok(check({ methods: onRemainder }).errors.some((e) => e.includes("phần còn lại")));
});
