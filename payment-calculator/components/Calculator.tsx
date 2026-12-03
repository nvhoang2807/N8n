"use client";

import { useEffect, useMemo, useState } from "react";
import {
  applyPriceOptions,
  computeQuote,
  formatMonth,
  monthIndex,
  monthKey,
  formatPercent,
  formatShort,
  formatVnd,
  unitListPrice,
  type LoanType,
  type Quote,
} from "@/lib/calc.ts";
import { projectColorVars } from "@/lib/color.ts";
import { fromPercentText, parseNumber, toPercentText } from "@/lib/numbers.ts";
import CashFlowBox from "./CashFlowBox";
import UnitPicker, { normalizeCode } from "./UnitPicker";
import type { PaymentMethod, Project, Unit } from "@/lib/types";

type State = {
  unitCode: string;
  /** Đơn giá/m² nhân viên nhập; rỗng = dùng giá mặc định */
  unitPrice: string;
  /** Giá niêm yết cả căn (VND) nhập thẳng như ô "Giá niêm yết" trong Excel; có thì bỏ qua đơn giá/m² */
  listTotal: string;
  methodId: string;
  optional: Record<string, number>;
  /** Lựa chọn tùy chọn đơn giá (vị trí trong choices), theo id */
  priceOpts: Record<string, number>;
  /** Tháng ký HĐMB (YYYY-MM); rỗng = theo mốc mặc định của dự án */
  contractDate: string;
  /** Tiền hiện có và tiền để dành mỗi tháng (VND, chuỗi số) */
  cash: string;
  saving: string;
  /** Lũy tiến % của tiền để dành (chuỗi %), tăng theo tháng hoặc năm; tiền thuê mỗi tháng (VND) */
  /** Tab kết quả đang xem */
  tab: "schedule" | "loan";
  savingGrowth: string;
  savingGrowthPer: "month" | "year";
  rent: string;
  rateAfter: string;
  termYears: string;
  loanType: LoanType;
  customer: string;
  /** Căn nhập tay (dự án cho phép căn ngoài danh sách): loại, DT thông thủy, DT tim tường */
  customType: string;
  customNet: string;
  customGross: string;
  /** CK PTTT áp dụng cho khách (chuỗi %), theo id PTTT */
  methodDiscount: Record<string, string>;
};

const ADVISOR_KEY = "advisor";

/** Các ưu đãi nhân viên chọn mức: chiết khấu % trên giá + ưu đãi số tiền trừ vào đợt thanh toán */
const choosable = (project: Project) => [...project.optionalDiscounts, ...(project.paymentCredits ?? [])];

function initialState(project: Project): State {
  return {
    // Dự án cho nhập căn ngoài danh sách: để trống, nhân viên tự chọn căn
    unitCode: project.customUnits ? "" : (project.units[0]?.code ?? ""),
    unitPrice: "",
    listTotal: "",
    methodId: project.methods[0]?.id ?? "",
    optional: Object.fromEntries(choosable(project).map((d) => [d.id, d.default])),
    priceOpts: Object.fromEntries((project.priceOptions ?? []).map((o) => [o.id, o.default])),
    contractDate: "",
    cash: "",
    saving: "",
    tab: "schedule",
    savingGrowth: "",
    savingGrowthPer: "month",
    rent: "",
    rateAfter: "",
    termYears: "",
    loanType: "declining",
    customer: "",
    customType: Object.keys(project.unitTypes)[0] ?? "",
    customNet: "",
    customGross: "",
    methodDiscount: {},
  };
}

/** Đọc trạng thái từ URL để nhân viên gửi link cho khách */
function stateFromUrl(project: Project): State {
  const q = new URLSearchParams(window.location.search);
  const s = initialState(project);
  const unit = q.get("u");
  if (unit && (project.customUnits || findUnit(project, unit))) s.unitCode = unit;
  if (project.customUnits) {
    const type = q.get("lc");
    if (type && project.unitTypes[type]) s.customType = type;
    s.customNet = q.get("tt") ?? "";
    s.customGross = q.get("tim") ?? "";
  }
  if (project.adjustableMethodDiscount) {
    for (const m of project.methods) {
      const v = q.get(`ckm_${m.id}`);
      if (v) s.methodDiscount[m.id] = v;
    }
  }
  const method = q.get("m");
  if (method && project.methods.some((m) => m.id === method)) s.methodId = method;
  s.unitPrice = q.get("dg") ?? "";
  s.listTotal = digits(q.get("gn") ?? "");
  s.contractDate = (q.get("hd") ?? "").slice(0, 7);
  s.cash = digits(q.get("tm") ?? "");
  s.saving = digits(q.get("td") ?? "");
  if (q.get("tab") === "vay") s.tab = "loan";
  s.savingGrowth = q.get("tp") ?? "";
  if (q.get("tf") === "nam") s.savingGrowthPer = "year";
  s.rent = digits(q.get("tn") ?? "");
  s.rateAfter = q.get("ls") ?? "";
  s.termYears = q.get("tg") ?? "";
  if (q.get("kv") === "deu") s.loanType = "annuity";
  s.customer = q.get("kh") ?? "";
  for (const o of project.priceOptions ?? []) {
    const raw = q.get(`gia_${o.id}`);
    if (raw !== null && o.choices[Number(raw)]) s.priceOpts[o.id] = Number(raw);
  }
  for (const d of choosable(project)) {
    const raw = q.get(`ck_${d.id}`);
    if (raw !== null && d.options.includes(Number(raw))) s.optional[d.id] = Number(raw);
  }
  return s;
}

function stateToUrl(project: Project, s: State): string {
  const q = new URLSearchParams();
  if (s.unitCode) q.set("u", s.unitCode);
  if (s.unitPrice) q.set("dg", s.unitPrice);
  if (s.listTotal) q.set("gn", s.listTotal);
  q.set("m", s.methodId);
  for (const o of project.priceOptions ?? []) {
    const v = s.priceOpts[o.id] ?? o.default;
    if (v !== o.default) q.set(`gia_${o.id}`, String(v));
  }
  // Chỉ ghi mức khác mặc định (kể cả 0 khi mặc định khác 0)
  for (const d of choosable(project)) {
    const v = s.optional[d.id] ?? d.default;
    if (v !== d.default) q.set(`ck_${d.id}`, String(v));
  }
  if (s.contractDate) q.set("hd", s.contractDate);
  if (s.cash) q.set("tm", s.cash);
  if (s.saving) q.set("td", s.saving);
  if (s.tab === "loan") q.set("tab", "vay");
  if (s.savingGrowth) q.set("tp", s.savingGrowth);
  if (s.savingGrowth && s.savingGrowthPer === "year") q.set("tf", "nam");
  if (s.rent) q.set("tn", s.rent);
  if (s.rateAfter) q.set("ls", s.rateAfter);
  if (s.termYears) q.set("tg", s.termYears);
  if (s.loanType === "annuity") q.set("kv", "deu");
  if (s.customer) q.set("kh", s.customer);
  if (s.customNet) q.set("tt", s.customNet);
  if (s.customGross) q.set("tim", s.customGross);
  if (s.customNet || s.customGross) q.set("lc", s.customType);
  for (const [k, v] of Object.entries(s.methodDiscount)) if (v) q.set(`ckm_${k}`, v);
  return `${window.location.pathname}?${q.toString()}`;
}

const digits = (v: string) => v.replace(/\D/g, "");

/** Vị trí đợt ký HĐMB: đợt cuối có mốc 0 tháng sau HĐMB; không có thì đợt "Đợt 1" */
function contractMilestoneIndex(method: PaymentMethod): number {
  const ms = method.milestones;
  for (let i = ms.length - 1; i >= 0; i--) if (ms[i].monthsAfterContract === 0) return i;
  const first = ms.findIndex((m) => m.label === "Đợt 1");
  return first >= 0 ? first : 0;
}

const DEFAULT_TOTAL_LABEL = "Tổng giá trị HĐMB";
const totalLabelOf = (project: Project) => project.totalLabel?.trim() || DEFAULT_TOTAL_LABEL;

const pricedAreaOf = (project: Project, u: Unit) => (project.priceArea === "net" ? u.netArea : u.grossArea);

/** Tìm căn theo mã, bỏ qua hoa/thường, dấu gạch và khoảng trắng ("b0602" → B-06-02) */
function findUnit(project: Project, code: string): Unit | undefined {
  const q = normalizeCode(code);
  if (!q) return undefined;
  return (
    project.units.find((u) => u.code.toLowerCase() === code.trim().toLowerCase()) ??
    project.units.find((u) => normalizeCode(u.code) === q)
  );
}

/** Căn nhân viên tự nhập; chỉ hợp lệ khi đã có diện tích dùng để tính giá */
function customUnit(project: Project, s: State): Unit | undefined {
  const u: Unit = {
    code: s.unitCode.trim() || "—",
    type: s.customType,
    netArea: parseNumber(s.customNet) ?? 0,
    grossArea: parseNumber(s.customGross) ?? 0,
  };
  return pricedAreaOf(project, u) > 0 ? u : undefined;
}

export default function Calculator({
  project,
  projectList,
}: {
  project: Project;
  projectList: { id: string; name: string }[];
}) {
  const [state, setState] = useState<State | null>(null);
  const [advisor, setAdvisor] = useState({ name: "", phone: "" });
  const [copied, setCopied] = useState(false);
  const [saving, setSaving] = useState(false);
  /** Lọc danh sách mã căn theo loại căn; rỗng = tất cả */
  const [typeFilter, setTypeFilter] = useState("");

  useEffect(() => {
    setState(stateFromUrl(project));
    try {
      const saved = localStorage.getItem(ADVISOR_KEY);
      if (saved) setAdvisor(JSON.parse(saved));
    } catch {}
  }, [project]);

  useEffect(() => {
    if (state) window.history.replaceState(null, "", stateToUrl(project, state));
  }, [state, project]);

  useEffect(() => {
    try {
      localStorage.setItem(ADVISOR_KEY, JSON.stringify(advisor));
    } catch {}
  }, [advisor]);

  const listedUnit: Unit | undefined = state
    ? findUnit(project, state.unitCode)
    : undefined;
  const customMode =
    !!state && !listedUnit && !!project.customUnits && (!!state.unitCode || project.units.length === 0);
  const unit: Unit | undefined = customMode ? customUnit(project, state) : listedUnit;

  const perM2 = state?.unitPrice ? Number(state.unitPrice) : undefined;
  const listTotal = state?.listTotal ? Number(state.listTotal) : 0;
  const listPrice = unit
    ? applyPriceOptions(project, listTotal > 0 ? listTotal : unitListPrice(project, unit, perM2), state?.priceOpts)
    : 0;

  // Các loại căn có trong danh sách (theo thứ tự khai báo của dự án) kèm số mã căn
  const listedTypes = useMemo(() => {
    const count = new Map<string, number>();
    for (const u of project.units) count.set(u.type, (count.get(u.type) ?? 0) + 1);
    const order = Object.keys(project.unitTypes);
    return [...count.entries()]
      .sort(([a], [b]) => (order.indexOf(a) + 1 || 999) - (order.indexOf(b) + 1 || 999))
      .map(([type, n]) => ({ type, n, label: project.unitTypes[type] ?? type }));
  }, [project]);

  const unitOptions = useMemo(
    () =>
      project.units.filter((u) => !typeFilter || u.type === typeFilter).map((u) => ({
        code: u.code,
        detail: [
          project.unitTypes[u.type] ?? u.type,
          u.bedrooms !== undefined ? `${u.bedrooms}PN` : "",
          `${pricedAreaOf(project, u)} m²`,
          u.price !== undefined ? `${formatVnd(u.price)} đ` : "",
        ]
          .filter(Boolean)
          .join(" · "),
      })),
    [project, typeFilter],
  );

  // Tháng hiện tại: mốc bắt đầu của dòng tiền (chỉ dùng sau khi trang đã chạy trên trình duyệt)
  const nowMonth = useMemo(() => {
    const d = new Date();
    return monthKey(d.getFullYear() * 12 + d.getMonth());
  }, []);
  // Tháng ký HĐMB: người dùng chọn, không thì theo mốc mặc định của dự án (VD "Quý 2/2027" → 04/2027)
  const contractMonth =
    state && monthIndex(state.contractDate) !== undefined ? state.contractDate : project.timeline?.contractMonth;

  const quotes = useMemo(() => {
    if (!state || !unit || listPrice <= 0) return [];
    const timeline = {
      contract: contractMonth,
      handover: project.timeline?.handoverMonth,
      certificate: project.timeline?.certificateMonth,
      start: nowMonth,
    };
    return project.methods.map((m) => ({
      method: m,
      quote: computeQuote(project, m, {
        listPrice,
        netArea: unit.netArea,
        optionalDiscounts: state.optional,
        methodDiscount: project.adjustableMethodDiscount
          ? fromPercentText(state.methodDiscount[m.id] ?? "")
          : undefined,
        timeline,
        rateAfter: state.rateAfter ? Number(state.rateAfter) / 100 : undefined,
        termYears: state.termYears ? Number(state.termYears) : undefined,
        loanType: state.loanType,
      }),
    }));
  }, [state, project, unit, listPrice, contractMonth, nowMonth]);

  if (!state) return <main className="page" />;

  const update = (patch: Partial<State>) => setState((s) => (s ? { ...s, ...patch } : s));
  const selected = quotes.find((q) => q.method.id === state.methodId) ?? quotes[0];
  const priceType = customMode ? state.customType : unit?.type;
  // Căn có giá công bố riêng → đơn giá quy ra = giá căn ÷ diện tích tính giá
  const unitArea = unit ? pricedAreaOf(project, unit) : 0;
  const unitPerM2 = !customMode && unit?.price !== undefined && unitArea > 0 ? Math.round(unit.price / unitArea) : undefined;
  const defaultPerM2 = unitPerM2 ?? (priceType ? project.defaultUnitPrice[priceType] : undefined);
  const areaName = project.priceArea === "net" ? "thông thủy" : "tim tường";
  const maxMethodDiscount = selected?.method.discounts[0]?.percent;

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {}
  };

  // Xuất ảnh PNG giống bản in: chỉ căn hộ + PTTT đang chọn, ẩn ô nhập và bảng so sánh
  const saveImage = async () => {
    if (saving) return;
    setSaving(true);
    const root = document.documentElement;
    root.classList.add("capturing");
    try {
      const { toBlob } = await import("html-to-image");
      const blob = await toBlob(document.body, {
        pixelRatio: 2,
        backgroundColor: getComputedStyle(document.body).backgroundColor,
      });
      if (!blob) throw new Error("empty image");
      const name = [project.id, unit?.code, selected?.method.name]
        .filter(Boolean)
        .join("-")
        .replace(/[^\p{L}\p{N}-]+/gu, "-")
        .replace(/^-+|-+$/g, "");
      const file = new File([blob], `${name}.png`, { type: "image/png" });
      if (window.matchMedia("(pointer: coarse)").matches && navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file], title: file.name }).catch(() => {});
      } else {
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = file.name;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
    } catch {
      alert("Không tạo được hình, vui lòng thử lại hoặc dùng In / Lưu PDF.");
    } finally {
      root.classList.remove("capturing");
      setSaving(false);
    }
  };

  return (
    <main className="page" style={projectColorVars(project.color)}>
      <header className="top hero">
        <div className="hero-title">
          {project.image && <img src={project.image} alt="" className="project-avatar" />}
          <div>
            <p className="eyebrow">Bảng tạm tính chi tiết giá trị HĐMB</p>
            <h1>{project.name}</h1>
            <p className="muted">
              {[project.developer, project.description].filter(Boolean).join(" · ")}
            </p>
          </div>
        </div>
        <div className="actions no-print">
          <button onClick={copyLink}>{copied ? "Đã sao chép ✓" : "Sao chép link"}</button>
          {selected && (
            <button onClick={saveImage} disabled={saving}>
              {saving ? "Đang tạo hình…" : "Tải hình"}
            </button>
          )}
          <button className="primary" onClick={() => window.print()}>
            In / Lưu PDF
          </button>
        </div>
      </header>

      <section className="card no-print">
        <h2>
          <span className="step">1</span>Chọn dự án & căn hộ
        </h2>
        <div className="grid">
          <label>
            Dự án
            <select
              value={project.id}
              onChange={(e) => {
                const q = state.customer ? `?kh=${encodeURIComponent(state.customer)}` : "";
                window.location.href = `/${e.target.value}${q}`;
              }}
            >
              {projectList.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
          {listedTypes.length > 1 && !customMode && (
            <label>
              Loại căn
              <select
                value={typeFilter}
                onChange={(e) => {
                  const type = e.target.value;
                  setTypeFilter(type);
                  // Đổi sang loại khác → chọn sẵn mã căn đầu tiên của loại đó
                  const first = project.units.find((u) => u.type === type);
                  if (type && first && listedUnit?.type !== type) update({ unitCode: first.code, unitPrice: "", listTotal: "" });
                }}
              >
                <option value="">Tất cả loại căn ({project.units.length})</option>
                {listedTypes.map((t) => (
                  <option key={t.type} value={t.type}>
                    {t.label} ({t.n})
                  </option>
                ))}
              </select>
            </label>
          )}
          <label>
            Mã căn
            <UnitPicker
              value={state.unitCode}
              options={unitOptions}
              allowCustom={project.customUnits}
              onChange={(code) =>
                update(project.customUnits ? { unitCode: code } : { unitCode: code, unitPrice: "", listTotal: "" })
              }
            />
          </label>
          {customMode && (
            <>
              <label>
                Loại căn
                <select value={state.customType} onChange={(e) => update({ customType: e.target.value })}>
                  {Object.entries(project.unitTypes).map(([code, label]) => (
                    <option key={code} value={code}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                DT thông thủy (m²)
                <input
                  inputMode="decimal"
                  value={state.customNet}
                  placeholder="VD: 130"
                  onChange={(e) => update({ customNet: e.target.value })}
                />
              </label>
              <label>
                DT tim tường (m²)
                <input
                  inputMode="decimal"
                  value={state.customGross}
                  placeholder="VD: 145"
                  onChange={(e) => update({ customGross: e.target.value })}
                />
              </label>
            </>
          )}
          {(unit || customMode) && (
            <label>
              Đơn giá (đ/m² {areaName})
              <input
                inputMode="numeric"
                value={
                  listTotal > 0 && unitArea > 0
                    ? formatVnd(Math.round(listTotal / unitArea))
                    : formatVnd(Number(state.unitPrice || defaultPerM2 || 0))
                }
                onChange={(e) => update({ unitPrice: digits(e.target.value), listTotal: "" })}
              />
              {!state.unitPrice && unitPerM2 !== undefined && unit?.price !== undefined ? (
                <small className="muted">
                  Quy ra từ giá căn {formatVnd(unit.price)} đ ÷ {unitArea} m² — sửa nếu bảng giá khác
                </small>
              ) : !state.unitPrice && defaultPerM2 ? (
                <small className="muted">Đơn giá tham khảo theo loại căn — sửa theo bảng giá thực tế</small>
              ) : null}
              {(() => {
                const base = Number(state.unitPrice || defaultPerM2 || 0);
                const applied = applyPriceOptions(project, base, state.priceOpts);
                return base > 0 && applied !== base ? (
                  <small className="muted">Đơn giá áp dụng: {formatVnd(applied)} đ/m² (đã gồm tùy chọn bên cạnh)</small>
                ) : null;
              })()}
            </label>
          )}
          {unit && (
            <label>
              Giá niêm yết cả căn (đ) — tùy chọn
              <input
                inputMode="numeric"
                value={listTotal > 0 ? formatVnd(listTotal) : ""}
                placeholder={formatVnd(unitListPrice(project, unit, perM2))}
                onChange={(e) => update({ listTotal: digits(e.target.value) })}
              />
              <small className="muted">
                Nhập đúng giá niêm yết trong bảng giá (như ô “Giá niêm yết” trong Excel, trước mọi chiết khấu). Có nhập
                thì đơn giá/m² tự quy ra, không bị làm tròn.
              </small>
            </label>
          )}
          {(project.priceOptions ?? []).map((o) => (
            <label key={o.id}>
              {o.label}
              <select
                value={state.priceOpts[o.id] ?? o.default}
                onChange={(e) => update({ priceOpts: { ...state.priceOpts, [o.id]: Number(e.target.value) } })}
              >
                {o.choices.map((c, i) => (
                  <option key={i} value={i}>
                    {c.label}
                    {c.percent ? ` (${c.percent > 0 ? "+" : ""}${formatPercent(c.percent)} đơn giá)` : ""}
                  </option>
                ))}
              </select>
            </label>
          ))}
          {project.optionalDiscounts.map((d) => (
            <label key={d.id}>
              {d.label}
              <select
                value={state.optional[d.id] ?? d.default}
                onChange={(e) => update({ optional: { ...state.optional, [d.id]: Number(e.target.value) } })}
              >
                {d.options.map((o) => (
                  <option key={o} value={o}>
                    {o === 0 ? "Không áp dụng" : formatPercent(o)}
                  </option>
                ))}
              </select>
            </label>
          ))}
          {(project.paymentCredits ?? []).map((c) => (
            <label key={c.id}>
              {c.label}
              <select
                value={state.optional[c.id] ?? c.default}
                onChange={(e) => update({ optional: { ...state.optional, [c.id]: Number(e.target.value) } })}
              >
                {c.options.map((o) => (
                  <option key={o} value={o}>
                    {o === 0 ? "Không áp dụng" : `${formatVnd(o)} đ`}
                  </option>
                ))}
              </select>
              <small className="muted">Trừ vào đợt thanh toán, không làm giảm giá trị HĐMB</small>
            </label>
          ))}
          <label>
            Tên khách hàng (tùy chọn)
            <input value={state.customer} onChange={(e) => update({ customer: e.target.value })} />
          </label>
          <label>
            Tháng ký HĐMB dự kiến
            <input
              type="month"
              value={contractMonth ?? ""}
              onChange={(e) => update({ contractDate: e.target.value })}
            />
            {project.timeline?.contractMonth && !state.contractDate && (
              <small className="muted">
                Theo dự kiến của CĐT: {formatMonth(project.timeline.contractMonth)}, bàn giao{" "}
                {project.timeline.handoverMonth ? formatMonth(project.timeline.handoverMonth) : "—"}
              </small>
            )}
          </label>
        </div>
        {customMode ? (
          <p className="muted small">
            {project.units.length > 0 && state.unitCode ? `Mã căn “${state.unitCode}” chưa có trong danh sách. ` : ""}
            Nhập loại căn, diện tích và đơn giá để tính. Giá gốc = đơn giá × DT {areaName}.
          </p>
        ) : (
          !unit && (
            state.unitCode ? (
              <p className="warn">Không tìm thấy mã căn “{state.unitCode}”.</p>
            ) : (
              <p className="muted small">Chọn mã căn để xem bảng tính.</p>
            )
          )
        )}
      </section>

      {unit && (
        <section className="card unit">
          <UnitFacts project={project} unit={unit} customer={state.customer} priceOpts={state.priceOpts} />
        </section>
      )}

      {quotes.length > 0 && (
        <section className="card no-print">
          <h2>
            <span className="step">2</span>So sánh phương thức thanh toán
          </h2>
          <p className="muted">
            Bấm vào một PTTT để xem chi tiết. “Tiết kiệm” so với PTTT có {totalLabelOf(project).toLowerCase()} cao nhất.
          </p>
          <Compare
            totalLabel={totalLabelOf(project)}
            quotes={quotes}
            selectedId={selected.method.id}
            onSelect={(id) => update({ methodId: id })}
          />
        </section>
      )}

      {selected && (
        <>
          <nav className="tabs result-tabs no-print" role="tablist">
            <button
              role="tab"
              aria-selected={state.tab === "schedule"}
              className={state.tab === "schedule" ? "active" : ""}
              onClick={() => update({ tab: "schedule" })}
            >
              Lịch thanh toán
            </button>
            <button
              role="tab"
              aria-selected={state.tab === "loan"}
              className={state.tab === "loan" ? "active" : ""}
              onClick={() => update({ tab: "loan" })}
            >
              {selected.quote.loan ? "Ước tính khoản vay" : "Tiền để dành"}
            </button>
          </nav>

          <div className={state.tab === "schedule" ? "tab-panel" : "tab-panel tab-hidden"}>
          <section className="card">
            <h2>
              <span className="step no-print">3</span>Chi tiết giá trị — {selected.method.name}
            </h2>
            <p className="muted">{selected.method.summary}</p>
            {project.adjustableMethodDiscount && maxMethodDiscount !== undefined && (
              <div className="grid no-print">
                <label>
                  CK PTTT áp dụng cho khách (%, tối đa {formatPercent(maxMethodDiscount)})
                  <input
                    inputMode="decimal"
                    value={state.methodDiscount[selected.method.id] ?? toPercentText(maxMethodDiscount)}
                    onChange={(e) =>
                      update({ methodDiscount: { ...state.methodDiscount, [selected.method.id]: e.target.value } })
                    }
                  />
                </label>
              </div>
            )}
            <Breakdown project={project} quote={selected.quote} />
          </section>

          <section className="card">
            <h2>Lịch thanh toán</h2>
            <Schedule quote={selected.quote} />
          </section>
          </div>

          <div className={state.tab === "loan" ? "tab-panel" : "tab-panel tab-hidden"}>
          {selected.quote.loan && (
            <section className="card">
              <LoanBox
                method={selected.method}
                quote={selected.quote}
                rateAfter={state.rateAfter}
                termYears={state.termYears}
                loanType={state.loanType}
                onChange={update}
              />
            </section>
          )}

          <section className="card no-print">
            <CashFlowBox
              quote={selected.quote}
              startMonth={nowMonth}
              cash={state.cash}
              saving={state.saving}
              growth={state.savingGrowth}
              growthPer={state.savingGrowthPer}
              rent={state.rent}
              onChange={update}
            />
          </section>
          </div>
        </>
      )}

      <section className="card notes">
        <h2>Ghi chú</h2>
        <ul>
          {(project.notes ?? []).map((n) => (
            <li key={n}>{n}</li>
          ))}
          <li>Bảng tính được lập ngày {new Intl.DateTimeFormat("vi-VN").format(new Date())}.</li>
        </ul>
        <div className="advisor">
          <label className="no-print">
            Chuyên viên tư vấn
            <input value={advisor.name} onChange={(e) => setAdvisor({ ...advisor, name: e.target.value })} />
          </label>
          <label className="no-print">
            Số điện thoại
            <input
              inputMode="tel"
              value={advisor.phone}
              onChange={(e) => setAdvisor({ ...advisor, phone: e.target.value })}
            />
          </label>
          {(advisor.name || advisor.phone) && (
            <p className="print-only">
              Chuyên viên tư vấn: <strong>{advisor.name}</strong> {advisor.phone && `· ${advisor.phone}`}
            </p>
          )}
        </div>
      </section>
    </main>
  );
}

function UnitFacts({
  project,
  unit,
  customer,
  priceOpts,
}: {
  project: Project;
  unit: Unit;
  customer: string;
  priceOpts: Record<string, number>;
}) {
  const facts = (
    [
      ["Mã căn", unit.code],
      ["Loại", project.unitTypes[unit.type] ?? unit.type],
      ["Phòng ngủ", unit.bedrooms !== undefined ? String(unit.bedrooms) : undefined],
      ["WC", unit.bathrooms !== undefined ? String(unit.bathrooms) : undefined],
      ["Hướng", unit.direction],
      ["DT tim tường", unit.grossArea > 0 ? `${unit.grossArea} m²` : undefined],
      ["DT thông thủy", unit.netArea > 0 ? `${unit.netArea} m²` : undefined],
      ["DT sân vườn", unit.gardenArea ? `${unit.gardenArea} m²` : undefined],
      ...(project.priceOptions ?? []).map(
        (o): [string, string | undefined] => [o.label, o.choices[priceOpts[o.id] ?? o.default]?.label],
      ),
    ] as [string, string | undefined][]
  ).filter((f): f is [string, string] => !!f[1]);
  return (
    <>
      {customer && (
        <p className="customer">
          Kính gửi Quý khách: <strong>{customer}</strong>
        </p>
      )}
      <dl className="facts">
        {facts.map(([k, v]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
    </>
  );
}

function Compare({
  quotes,
  selectedId,
  onSelect,
  totalLabel,
}: {
  quotes: { method: PaymentMethod; quote: Quote }[];
  selectedId: string;
  onSelect: (id: string) => void;
  totalLabel: string;
}) {
  const maxTotal = Math.max(...quotes.map((q) => q.quote.total));
  return (
    <div className="table-wrap">
      <table className="compare stack">
        <thead>
          <tr>
            <th>PTTT</th>
            <th className="num">{totalLabel}</th>
            <th className="num">Tiết kiệm</th>
            <th className="num">Đến khi ký HĐMB</th>
            <th className="num">Ngân hàng cho vay</th>
          </tr>
        </thead>
        <tbody>
          {quotes.map(({ method, quote }) => {
            // Vốn khách cần chuẩn bị tới hết đợt ký HĐMB (đợt có mốc 0 tháng sau HĐMB)
            const contractIdx = contractMilestoneIndex(method);
            const upfront = quote.schedule
              .slice(0, contractIdx + 1)
              .filter((r) => r.payer === "customer")
              .reduce((s, r) => s + r.amount, 0);
            const saving = maxTotal - quote.total;
            return (
              <tr
                key={method.id}
                className={method.id === selectedId ? "selected" : ""}
                onClick={() => onSelect(method.id)}
              >
                <td>
                  <strong>{method.name}</strong>
                  <div className="muted small">{method.summary}</div>
                </td>
                <td className="num" data-label={totalLabel}>{formatShort(quote.total)}</td>
                <td className="num good" data-label="Tiết kiệm">{saving > 0 ? `−${formatShort(saving)}` : "—"}</td>
                <td className="num" data-label="Đến khi ký HĐMB">{formatShort(upfront)}</td>
                <td className="num" data-label="Ngân hàng cho vay">{quote.bankPays > 0 ? formatShort(quote.bankPays) : "—"}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function Breakdown({ project, quote }: { project: Project; quote: Quote }) {
  const rows: { label: string; value: number; strong?: boolean; minus?: boolean }[] = [
    { label: "Giá công bố (chưa VAT, chưa phí bảo trì)", value: quote.listPrice },
    ...quote.discounts.map((d) => ({
      label: `${d.label} (${formatPercent(d.percent)})`,
      value: d.amount,
      minus: true,
    })),
    { label: "Giá sau chiết khấu (chưa VAT, chưa phí bảo trì)", value: quote.netPrice, strong: true },
  ];
  if (quote.landValue > 0) rows.push({ label: "Giá trị tiền sử dụng đất (không chịu VAT)", value: quote.landValue });
  rows.push(
    { label: `Thuế VAT ${formatPercent(project.vatRate)}`, value: quote.vat },
    { label: "Giá căn hộ gồm VAT (chưa phí bảo trì)", value: quote.priceWithVat, strong: true },
    { label: `Phí bảo trì ${formatPercent(project.maintenanceRate)}`, value: quote.maintenance },
  );
  return (
    <>
      <div className="table-wrap">
        <table>
          <tbody>
            {rows.map((r) => (
              <tr key={r.label} className={r.strong ? "strong" : ""}>
                <td>{r.label}</td>
                <td className={`num ${r.minus ? "good" : ""}`}>
                  {r.minus ? "−" : ""}
                  {formatVnd(r.value)}
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <td>
                {project.totalLabel?.trim() ? totalLabelOf(project) : `${DEFAULT_TOTAL_LABEL} (gồm VAT & phí bảo trì)`}
              </td>
              <td className="num">{formatVnd(quote.total)}</td>
            </tr>
            {quote.creditApplied > 0 && (
              <>
                {quote.credits.map((c) => (
                  <tr key={c.label}>
                    <td>
                      {c.label}
                      {creditTarget(quote) ? ` (trừ vào ${creditTarget(quote)})` : ""}
                    </td>
                    <td className="num good">−{formatVnd(c.amount)}</td>
                  </tr>
                ))}
                <tr>
                  <td>Khách hàng thanh toán sau ưu đãi</td>
                  <td className="num">{formatVnd(quote.total - quote.creditApplied)}</td>
                </tr>
              </>
            )}
          </tfoot>
        </table>
      </div>
      <div className="kpis">
        <div className="kpi-main">
          <span>{totalLabelOf(project)}</span>
          <strong>{formatShort(quote.total)}</strong>
        </div>
        <div>
          <span>Tổng chiết khấu</span>
          <strong className="good">{formatShort(quote.totalDiscount + quote.creditApplied)}</strong>
        </div>
        <div>
          <span>Khách tự thanh toán</span>
          <strong>{formatShort(quote.customerPays)}</strong>
        </div>
        {quote.bankPays > 0 && (
          <div>
            <span>Ngân hàng giải ngân</span>
            <strong>{formatShort(quote.bankPays)}</strong>
          </div>
        )}
      </div>
    </>
  );
}

/** Tên đợt đã trừ ưu đãi số tiền (VD "VBTT – Đợt 1") */
function creditTarget(quote: Quote): string | undefined {
  return quote.schedule.find((r) => r.credit)?.label;
}

function Schedule({ quote }: { quote: Quote }) {
  const showDates = quote.schedule.some((r) => r.month);
  return (
    <div className="table-wrap">
      <table className="schedule stack">
        <thead>
          <tr>
            <th>Đợt</th>
            <th>Thời điểm thanh toán</th>
            {showDates && <th>Dự kiến</th>}
            <th className="num">Tỷ lệ</th>
            <th className="num">Giá trị (đ)</th>
            <th className="num">Lũy kế</th>
          </tr>
        </thead>
        <tbody>
          {quote.schedule.map((r) => (
            <tr key={r.index} className={r.payer === "bank" ? "bank" : ""}>
              <td className="nowrap">
                <strong>{r.label}</strong>
              </td>
              <td className="due">
                {r.due}
                {r.note && <div className="muted small">{r.note}</div>}
                {r.credit ? (
                  <div className="muted small">
                    Đã trừ {quote.credits.map((c) => c.label.toLowerCase()).join(", ")}: −{formatVnd(r.credit)} đ
                  </div>
                ) : null}
                {r.payer === "bank" && <span className="tag">Ngân hàng giải ngân</span>}
              </td>
              {showDates && <td data-label="Dự kiến">{r.month ? formatMonth(r.month) : "—"}</td>}
              <td className="num" data-label="Tỷ lệ">{r.percent !== undefined ? formatPercent(r.percent) : "—"}</td>
              <td className="num amount" data-label="Giá trị (đ)">{formatVnd(r.amount)}</td>
              <td className="num muted" data-label="Lũy kế">{r.cumulativePercent !== undefined ? formatPercent(r.cumulativePercent) : "—"}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <td colSpan={showDates ? 4 : 3}>Tổng cộng</td>
            <td className="num" data-label="Tổng cộng">{formatVnd(quote.total - quote.creditApplied - quote.mismatch)}</td>
            <td />
          </tr>
        </tfoot>
      </table>
      {quote.mismatch !== 0 && (
        <p className="warn">Cấu hình tiến độ lệch {formatVnd(quote.mismatch)} đ so với tổng giá trị HĐMB.</p>
      )}
    </div>
  );
}

const LOAN_TYPES: { value: LoanType; label: string; hint: string }[] = [
  { value: "declining", label: "Dư nợ giảm dần", hint: "Gốc trả đều, lãi tính trên dư nợ còn lại — số tiền trả giảm dần" },
  { value: "annuity", label: "Trả góp đều", hint: "Gốc + lãi bằng nhau mỗi tháng" },
];

function LoanBox({
  method,
  quote,
  rateAfter,
  termYears,
  loanType,
  onChange,
}: {
  method: PaymentMethod;
  quote: Quote;
  rateAfter: string;
  termYears: string;
  loanType: LoanType;
  onChange: (patch: Partial<State>) => void;
}) {
  const loan = quote.loan!;
  const type = LOAN_TYPES.find((t) => t.value === loan.type)!;
  return (
    <>
      <h2>Ước tính khoản vay — {method.name}</h2>
      <p>{loan.policy}</p>
      <div className="loan-types no-print" role="radiogroup" aria-label="Cách trả nợ">
        {LOAN_TYPES.map((t) => (
          <button
            key={t.value}
            type="button"
            role="radio"
            aria-checked={loanType === t.value}
            className={loanType === t.value ? "active" : ""}
            onClick={() => onChange({ loanType: t.value })}
          >
            <strong>{t.label}</strong>
            <span>{t.hint}</span>
          </button>
        ))}
      </div>
      <div className="grid no-print">
        <label>
          Lãi suất thả nổi giả định sau ưu đãi (%/năm)
          <input
            inputMode="decimal"
            value={rateAfter || String(Math.round(loan.rateAfter * 1000) / 10)}
            onChange={(e) => onChange({ rateAfter: e.target.value.replace(",", ".") })}
          />
        </label>
        <label>
          Thời hạn vay (năm)
          <input
            inputMode="numeric"
            value={termYears || String(loan.termYears)}
            onChange={(e) => onChange({ termYears: digits(e.target.value) })}
          />
        </label>
      </div>
      <div className="kpis loan-kpis">
        <div>
          <span>Số tiền vay</span>
          <strong>{formatShort(loan.amount)}</strong>
        </div>
        {loan.supportMonths > 0 && (
          <div>
            <span>
              Khách trả tháng đầu ({loan.supportMonths} tháng ưu đãi
              {loan.customerRate > 0 ? `, LS ${formatPercent(loan.customerRate)}` : ""})
            </span>
            <strong>{loan.monthlyDuringSupport > 0 ? `${formatShort(loan.monthlyDuringSupport)}/tháng` : "0 đ"}</strong>
          </div>
        )}
        <div>
          <span>{loan.supportMonths > 0 ? "Tháng đầu sau ưu đãi (gốc + lãi)" : "Tháng đầu (gốc + lãi)"}</span>
          <strong>{formatShort(loan.firstFullPayment)}/tháng</strong>
        </div>
        {loan.supportMonths > 0 && (
          <div>
            <span>CĐT hỗ trợ lãi (ước tính)</span>
            <strong className="good">{formatShort(loan.supportValue)}</strong>
          </div>
        )}
        <div>
          <span>Tổng lãi khách trả</span>
          <strong>{formatShort(loan.totalInterest)}</strong>
        </div>
        <div>
          <span>Tổng gốc + lãi</span>
          <strong>{formatShort(loan.totalPayment)}</strong>
        </div>
      </div>
      <p className="muted small">
        Giả định: vay {loan.termYears} năm, <strong>{type.label.toLowerCase()}</strong>
        {loan.graceMonths > 0 ? `, ân hạn gốc ${loan.graceMonths} tháng` : ", trả gốc từ tháng đầu"}, lãi suất thả nổi{" "}
        {formatPercent(loan.rateAfter)}/năm
        {loan.type === "annuity" ? " (số tiền góp được tính lại khi hết ân hạn/ưu đãi)" : ""}. Số liệu thực tế theo thẩm
        định của ngân hàng.
      </p>
      <details className="loan-schedule no-print">
        <summary>Xem lịch trả nợ từng tháng ({loan.schedule.length} kỳ)</summary>
        <div className="table-wrap">
          <table className="stack">
            <thead>
              <tr>
                <th>Kỳ</th>
                <th className="num">Dư nợ đầu kỳ</th>
                <th className="num">Gốc</th>
                <th className="num">Lãi</th>
                <th className="num">Tổng trả</th>
                <th className="num">Dư nợ còn lại</th>
              </tr>
            </thead>
            <tbody>
              {loan.schedule.map((r) => (
                <tr key={r.month} className={r.supported ? "supported" : ""}>
                  <td className="nowrap">
                    <strong>Tháng {r.month}</strong>
                    {r.supported && <span className="tag">CĐT hỗ trợ lãi</span>}
                  </td>
                  <td className="num" data-label="Dư nợ đầu kỳ">{formatVnd(r.opening)}</td>
                  <td className="num" data-label="Gốc">{formatVnd(r.principal)}</td>
                  <td className="num" data-label="Lãi">{formatVnd(r.interest)}</td>
                  <td className="num amount" data-label="Tổng trả">{formatVnd(r.payment)}</td>
                  <td className="num muted" data-label="Dư nợ còn lại">{formatVnd(r.closing)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <td>Tổng cộng</td>
                <td />
                <td className="num" data-label="Gốc">{formatVnd(loan.amount)}</td>
                <td className="num" data-label="Lãi">{formatVnd(loan.totalInterest)}</td>
                <td className="num" data-label="Tổng trả">{formatVnd(loan.totalPayment)}</td>
                <td />
              </tr>
            </tfoot>
          </table>
        </div>
      </details>
    </>
  );
}
