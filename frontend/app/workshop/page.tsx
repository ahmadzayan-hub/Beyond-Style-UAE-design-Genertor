"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import * as api from "@/lib/api";
import { Alert, Badge, Button, Card, Checkbox, EmptyState, Field, Input, Select, Skeleton, TextArea } from "@/components/ui";

type Lang = "ar" | "en";
type Mode = "operations" | "technical";
type Session = { mode: Mode; token: string };
type Translate = (ar: string, en: string) => string;

const STATE_LABELS: Record<string, [string, string]> = {
  NEW: ["طلب جديد", "New"], DESIGN_REVIEW: ["مراجعة التصميم", "Design review"],
  TECHNICAL_CHECK: ["الفحص الفني", "Technical check"], APPROVED: ["معتمد للتصنيع", "Approved"],
  MANUFACTURING: ["التصنيع", "Manufacturing"], QC: ["فحص الجودة", "Quality control"],
  REWORK: ["إعادة العمل", "Rework"], READY: ["جاهز للتسليم", "Ready"], DELIVERED: ["تم التسليم", "Delivered"],
};
const RELEASED_STATES: api.WorkshopState[] = ["APPROVED", "MANUFACTURING", "QC", "REWORK", "READY", "DELIVERED"];
const RELEASE_TRANSITIONS: api.WorkshopState[] = ["APPROVED", "MANUFACTURING", "QC", "READY", "DELIVERED"];

function stateLabel(state: string, lang: Lang) { return STATE_LABELS[state]?.[lang === "ar" ? 0 : 1] || state; }
function materialLabel(order: api.WorkshopOrder, lang: Lang) {
  const spec = order.release?.context?.material_spec;
  return (lang === "ar" ? spec?.label_ar : spec?.label_en) || order.material;
}
function dateLabel(value: string | null | undefined, lang: Lang): string {
  if (!value) return lang === "ar" ? "غير متوفر" : "Not available";
  const parsed = new Date(value);
  if (!Number.isFinite(parsed.getTime())) return value;
  return new Intl.DateTimeFormat(lang === "ar" ? "ar-AE-u-nu-latn" : "en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Dubai" }).format(parsed);
}
function errorLabel(error: unknown, lang: Lang): string {
  if (error instanceof api.WorkshopApiError) {
    if (error.reasons.length) return error.reasons.map((r) => lang === "ar" ? r.reason_ar : r.reason_en).join(" • ");
    return (lang === "ar" ? error.reasonAr : error.reasonEn) || error.message;
  }
  if (error instanceof api.ApiError && error.code === "CONNECTION_FAILED") {
    return lang === "ar" ? "تعذر الاتصال بالورشة. قد لا يكون الإجراء قد وصل؛ حدّث الطلب قبل إعادة الإرسال." : "Could not reach the workshop. Refresh the order before submitting again because the outcome may be uncertain.";
  }
  return error instanceof Error ? error.message : lang === "ar" ? "تعذر إكمال الإجراء." : "The action could not be completed.";
}

function Detail({ label, children }: { label: string; children: React.ReactNode }) {
  return <div className="min-w-0"><dt className="text-xs text-ink-500">{label}</dt><dd className="mt-1 break-words text-sm font-medium text-ink-900">{children}</dd></div>;
}

function CreateOrder({ specifications, busy, lang, onCreate }: {
  specifications: api.WorkshopMaterialSpecification[]; busy: boolean; lang: Lang;
  onCreate: (body: { version_id: string; material: string; notes?: string }) => Promise<boolean>;
}) {
  const t: Translate = (ar, en) => lang === "ar" ? ar : en;
  const [versionId, setVersionId] = useState("");
  const [material, setMaterial] = useState("");
  const [notes, setNotes] = useState("");
  const spec = specifications.find((s) => s.id === material);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!versionId.trim() || !spec || busy) return;
    if (await onCreate({ version_id: versionId.trim(), material, ...(notes.trim() ? { notes: notes.trim() } : {}) })) {
      setVersionId(""); setMaterial(""); setNotes("");
    }
  };
  return <Card title={t("فتح طلب ورشة", "Open a workshop order")} subtitle={t("استخدم النسخة التي اعتمدها العميل، واختر خامتها المعتمدة نفسها.", "Use the customer-approved version and select its already-approved material.")} data-testid="workshop-create">
    <form onSubmit={submit} className="flex flex-col gap-4">
      <Field label={t("معرّف النسخة المعتمدة", "Approved version ID")} htmlFor="workshop-version-id">
        <Input id="workshop-version-id" data-testid="workshop-version-id" value={versionId} onChange={(e) => setVersionId(e.target.value)} dir="ltr" autoComplete="off" spellCheck={false} required pattern="[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}" disabled={busy} />
      </Field>
      <Field label={t("الخامة المطابقة للنسخة", "Material matching the version")} htmlFor="workshop-material">
        <Select id="workshop-material" data-testid="workshop-material" value={material} onChange={(e) => setMaterial(e.target.value)} required disabled={busy || !specifications.length}>
          <option value="">{t("اختر الخامة المعتمدة", "Select the approved material")}</option>
          {specifications.map((s) => <option key={s.id} value={s.id}>{lang === "ar" ? s.label_ar : s.label_en}</option>)}
        </Select>
      </Field>
      <p className="text-xs leading-relaxed text-ink-500">{t("هذا الاختيار لا يغيّر خامة التصميم. سيرفض النظام أي اختلاف عن النسخة المعتمدة، وتبقى معايرة الخامة شرطًا مستقلًا قبل التصنيع.", "This choice does not change the design material. A mismatch with the approved version is rejected; material calibration remains a separate production requirement.")}</p>
      {spec && <div className="rounded-xl bg-cream-100 p-3 text-xs" data-testid="workshop-selected-material"><span className="font-semibold">{t("حالة المعايرة: ", "Calibration: ")}</span><bdi>{spec.calibration_status}</bdi></div>}
      <Field label={t("ملاحظات الطلب (اختياري)", "Order notes (optional)")} htmlFor="workshop-create-notes"><TextArea id="workshop-create-notes" rows={2} maxLength={2000} value={notes} onChange={(e) => setNotes(e.target.value)} disabled={busy} /></Field>
      <Button type="submit" data-testid="workshop-create-submit" disabled={busy || !versionId.trim() || !spec}>{t("فتح الطلب", "Open order")}</Button>
    </form>
  </Card>;
}

function TechnicalReview({ order, busy, lang, technicalMode, proofReady, onReview }: {
  order: api.WorkshopOrder; busy: boolean; lang: Lang; technicalMode: boolean; proofReady: boolean;
  onReview: (body: api.WorkshopTechnicalReviewInput) => Promise<boolean>;
}) {
  const t: Translate = (ar, en) => lang === "ar" ? ar : en;
  const [evidence, setEvidence] = useState("");
  const [checks, setChecks] = useState<api.WorkshopTechnicalChecks>({ material: false, dimensions: false, arabic_connectivity: false, calibration: false });
  const release = order.release;
  const permitted = technicalMode && proofReady && order.state === "TECHNICAL_CHECK" && release?.prerequisites_met === true && !!release?.context_sha256;
  const complete = Object.values(checks).every(Boolean) && evidence.trim().length >= 3 && evidence.trim().length <= 500;
  const review = release?.technical_review;
  const recordedEvidence = typeof review?.evidence_reference === "string" ? review.evidence_reference : null;
  const fields: { key: keyof api.WorkshopTechnicalChecks; ar: string; en: string }[] = [
    { key: "material", ar: "تحققت من مطابقة الخامة والطلاء للنسخة المعتمدة.", en: "I checked the material and finish against the approved version." },
    { key: "dimensions", ar: "راجعت الأبعاد والسماكة الفعلية ومقياس الملفات.", en: "I reviewed the actual dimensions, thickness and file scale." },
    { key: "arabic_connectivity", ar: "راجعت سلامة النص والنقاط والوصلات ومواضع التعليق.", en: "I reviewed text integrity, dots, connections and attachment points." },
    { key: "calibration", ar: "راجعت دليل معايرة الورشة لهذه الخامة والسماكة.", en: "I reviewed workshop calibration evidence for this material and thickness." },
  ];
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!permitted || !complete || busy || !release.context_sha256) return;
    await onReview({ context_sha256: release.context_sha256, evidence_reference: evidence.trim(), checks });
  };
  return <Card title={t("المراجعة الفنية", "Technical review")} subtitle={t("المراجعة مرتبطة بالخامة والأبعاد والقواعد المعروضة لهذا الطلب.", "The review is bound to this order's material, dimensions and rules.")} data-testid="workshop-technical-review">
    {review && <Alert tone="info" className="mb-4">{t("توجد مراجعة فنية مسجلة. صلاحيتها الحالية تظهر ضمن حالة الإصدار.", "A technical review is recorded. Its current validity is reflected in release status.")}{recordedEvidence && <p className="mt-2 break-words"><span className="font-semibold">{t("مرجع الدليل: ", "Evidence reference: ")}</span>{recordedEvidence}</p>}</Alert>}
    {!technicalMode ? <p className="text-sm leading-relaxed text-ink-600">{t("لتسجيل المراجعة، افتح وضع المراجعة الفنية بمفتاح صلاحية فني منفصل.", "To record the review, open technical-review mode with its separate technical credential.")}</p> : <form onSubmit={submit} className="flex flex-col gap-4">
      {!permitted && <Alert tone="warning">{!proofReady ? t("يلزم تحميل رسم المراجعة والنص المطابقين لسياق هذا الطلب قبل الإقرار.", "Load the review drawing and exact text matching this order's context before attesting.") : order.state !== "TECHNICAL_CHECK" ? t("تُسجّل المراجعة فقط عندما يصل الطلب إلى الفحص الفني.", "Review can be recorded only at the technical-check stage.") : t("عالج موانع الخامة أو الاعتماد أو المعايرة أولًا، ثم حدّث الطلب.", "Resolve the material, approval or calibration prerequisites, then refresh the order.")}</Alert>}
      <fieldset disabled={!permitted || busy} className="flex flex-col gap-3">
        <legend className="mb-3 text-sm font-semibold text-ink-800">{t("إقرارات المراجعة", "Review checks")}</legend>
        {fields.map((field) => <Checkbox key={field.key} data-testid={`workshop-check-${field.key}`} checked={checks[field.key]} onChange={(e) => setChecks({ ...checks, [field.key]: e.target.checked })} label={lang === "ar" ? field.ar : field.en} required />)}
        <Field label={t("مرجع دليل المراجعة", "Review evidence reference")} htmlFor="workshop-evidence-reference"><Input id="workshop-evidence-reference" data-testid="workshop-evidence-reference" value={evidence} onChange={(e) => setEvidence(e.target.value)} minLength={3} maxLength={500} required /></Field>
      </fieldset>
      <Button type="submit" data-testid="workshop-review-submit" disabled={!permitted || !complete || busy}>{t("تسجيل المراجعة الفنية", "Record technical review")}</Button>
    </form>}
  </Card>;
}

function TransitionForm({ order, busy, lang, onTransition }: {
  order: api.WorkshopOrder; busy: boolean; lang: Lang;
  onTransition: (body: api.WorkshopTransitionInput) => Promise<boolean>;
}) {
  const t: Translate = (ar, en) => lang === "ar" ? ar : en;
  const [next, setNext] = useState<api.WorkshopState | "">("");
  const [note, setNote] = useState("");
  const [receiver, setReceiver] = useState("");
  const [staff, setStaff] = useState("");
  const [received, setReceived] = useState("");
  const allowed = order.allowed_next || [];
  const releaseBlocked = (state: api.WorkshopState) => RELEASE_TRANSITIONS.includes(state) && order.release?.eligible !== true;
  const needsDelivery = next === "DELIVERED";
  const valid = next !== "" && allowed.includes(next) && !releaseBlocked(next) && (!needsDelivery || !!(receiver.trim() && staff.trim() && received));
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!valid || busy || !next) return;
    await onTransition({ to_state: next, ...(note.trim() ? { note: note.trim() } : {}), ...(needsDelivery ? { receiver_name: receiver.trim(), staff_number: staff.trim(), actual_received_date: received } : {}) });
  };
  if (!allowed.length) return <Card title={t("الخطوة التالية", "Next step")}><p className="text-sm text-ink-600">{t("لا توجد انتقالات متاحة لهذا الطلب.", "No further transitions are available for this order.")}</p></Card>;
  return <Card title={t("الخطوة التالية", "Next step")} subtitle={t("تظهر فقط الخطوات التالية التي يتيحها النظام؛ لا يمكن تجاوز المراحل.", "Only the next steps provided by the server are shown; stages cannot be skipped.")}>
    <form onSubmit={submit} className="flex flex-col gap-4">
      <Field label={t("نقل الطلب إلى", "Move order to")} htmlFor="workshop-next-state"><Select id="workshop-next-state" data-testid="workshop-next-state" value={next} onChange={(e) => setNext(e.target.value as api.WorkshopState | "")} required disabled={busy}>
        <option value="">{t("اختر المرحلة التالية", "Select the next stage")}</option>
        {allowed.map((state) => <option key={state} value={state} disabled={releaseBlocked(state)}>{stateLabel(state, lang)}{releaseBlocked(state) ? t(" (الإصدار محظور)", " (release blocked)") : ""}</option>)}
      </Select></Field>
      {allowed.some(releaseBlocked) && <p className="text-xs text-warn-800">{t("الاعتماد أو التصنيع يتطلبان استيفاء شروط الإصدار والمراجعة الفنية.", "Approval or manufacturing requires release eligibility and technical review.")}</p>}
      {needsDelivery && <fieldset className="grid gap-3 rounded-xl border border-ink-200 p-3" disabled={busy}>
        <legend className="px-1 text-sm font-semibold">{t("إثبات التسليم الفعلي", "Actual delivery record")}</legend>
        <Field label={t("اسم المستلم", "Receiver name")} htmlFor="workshop-receiver"><Input id="workshop-receiver" data-testid="workshop-receiver" value={receiver} onChange={(e) => setReceiver(e.target.value)} required maxLength={120} /></Field>
        <Field label={t("رقم الموظف", "Staff number")} htmlFor="workshop-staff"><Input id="workshop-staff" data-testid="workshop-staff" value={staff} onChange={(e) => setStaff(e.target.value)} required maxLength={40} /></Field>
        <Field label={t("تاريخ الاستلام الفعلي", "Actual received date")} htmlFor="workshop-received-date"><Input id="workshop-received-date" data-testid="workshop-received-date" type="date" value={received} onChange={(e) => setReceived(e.target.value)} required dir="ltr" /></Field>
      </fieldset>}
      <Field label={t("ملاحظة الإجراء (اختياري)", "Action note (optional)")} htmlFor="workshop-transition-note"><TextArea id="workshop-transition-note" rows={2} value={note} onChange={(e) => setNote(e.target.value)} disabled={busy} maxLength={2000} /></Field>
      <Button type="submit" data-testid="workshop-transition-submit" disabled={!valid || busy}>{t("تأكيد الانتقال", "Confirm transition")}</Button>
    </form>
  </Card>;
}

export default function WorkshopConsole() {
  const [lang, setLang] = useState<Lang>("ar");
  const t: Translate = (ar, en) => lang === "ar" ? ar : en;
  const [mode, setMode] = useState<Mode>("operations");
  const [adminToken, setAdminToken] = useState("");
  const [technicalToken, setTechnicalToken] = useState("");
  const [session, setSession] = useState<Session | null>(null);
  const [orders, setOrders] = useState<api.WorkshopOrder[] | null>(null);
  const [specifications, setSpecifications] = useState<api.WorkshopMaterialSpecification[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [loadedAt, setLoadedAt] = useState<string | null>(null);
  const [proof, setProof] = useState<{ orderId: string; data: api.WorkshopAgreementProof; imageUrl: string } | null>(null);
  const [proofLoading, setProofLoading] = useState(false);
  const [proofError, setProofError] = useState<string | null>(null);
  const [proofRefresh, setProofRefresh] = useState(0);
  const [renderedProofUrl, setRenderedProofUrl] = useState<string | null>(null);
  const [expandedProof, setExpandedProof] = useState(false);
  // Discard any late request result after logout, credential changes or
  // unmount. Credentials and operational data exist only in this component.
  const epoch = useRef(0);
  useEffect(() => () => { epoch.current += 1; }, []);
  useEffect(() => {
    const previousLang = document.documentElement.lang;
    const previousDir = document.documentElement.dir;
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === "ar" ? "rtl" : "ltr";
    return () => { document.documentElement.lang = previousLang; document.documentElement.dir = previousDir; };
  }, [lang]);

  const selected = orders?.find((o) => o.order_id === selectedId) || null;
  const selectedContext = selected?.release?.context_sha256;
  const proofMatches = !!(selected && selectedContext && proof?.orderId === selected.order_id && proof.data.manufacturing_context_sha256 === selectedContext);
  const proofReady = proofMatches && renderedProofUrl === proof?.imageUrl;
  useEffect(() => {
    let cancelled = false;
    let imageUrl: string | null = null;
    setProof(null); setProofError(null); setRenderedProofUrl(null); setExpandedProof(false);
    if (!session || !selectedId) { setProofLoading(false); return; }
    setProofLoading(true);
    api.workshopAgreementProof(session.token, selectedId).then((data) => {
      if (cancelled) return;
      if (typeof data.svg !== "string" || !data.svg.trim() || typeof data.exact_text !== "string") throw new Error(lang === "ar" ? "رسم المراجعة أو النص غير متاح." : "The review drawing or exact text is unavailable.");
      // Render as an image rather than injecting SVG into the DOM. This
      // isolates any active SVG content while preserving the server proof.
      imageUrl = URL.createObjectURL(new Blob([data.svg], { type: "image/svg+xml;charset=utf-8" }));
      setProof({ orderId: selectedId, data, imageUrl });
    }).catch((e) => { if (!cancelled) setProofError(errorLabel(e, lang)); }).finally(() => { if (!cancelled) setProofLoading(false); });
    return () => { cancelled = true; if (imageUrl) URL.revokeObjectURL(imageUrl); };
  }, [session, selectedId, selectedContext, proofRefresh, lang]);
  const waiting = connecting || busy !== null;
  const resetRead = () => {
    epoch.current += 1; setSession(null); setOrders(null); setSpecifications([]); setSelectedId(null);
    setError(null); setNotice(null); setLoadedAt(null); setConnecting(false); setBusy(null); setProof(null); setProofError(null);
  };
  const clearSession = () => { resetRead(); setAdminToken(""); setTechnicalToken(""); };
  const changeMode = (value: Mode) => { resetRead(); setMode(value); };
  const connect = async (event?: FormEvent) => {
    event?.preventDefault();
    const token = (mode === "operations" ? adminToken : technicalToken).trim();
    if (!token || waiting) return;
    const current = ++epoch.current;
    setConnecting(true); setError(null); setNotice(null); setSession(null);
    try {
      const [list, materials] = await Promise.all([api.workshopOrders(token), api.workshopMaterialSpecifications(token)]);
      if (epoch.current !== current) return;
      setOrders(list.orders); setSpecifications(materials.specifications); setSession({ mode, token });
      setSelectedId((prior) => list.orders.some((o) => o.order_id === prior) ? prior : list.orders[0]?.order_id || null);
      setLoadedAt(new Date().toISOString());
    } catch (e) {
      if (epoch.current !== current) return;
      setOrders(null); setSpecifications([]); setSelectedId(null); setError(errorLabel(e, lang));
    } finally { if (epoch.current === current) setConnecting(false); }
  };
  const replaceOrder = (updated: api.WorkshopOrder) => {
    setOrders((rows) => rows?.some((o) => o.order_id === updated.order_id)
      ? rows.map((o) => o.order_id === updated.order_id ? updated : o) : [updated, ...(rows || [])]);
  };
  const refreshOne = async (orderId: string) => {
    if (!session || waiting) return;
    const current = epoch.current;
    setBusy("refresh"); setError(null); setNotice(null);
    try { const updated = await api.workshopOrder(session.token, orderId); if (epoch.current === current) { replaceOrder(updated); setLoadedAt(new Date().toISOString()); setProofRefresh((n) => n + 1); } }
    catch (e) { if (epoch.current === current) setError(errorLabel(e, lang)); }
    finally { if (epoch.current === current) setBusy(null); }
  };
  const mutate = async (kind: string, action: () => Promise<api.WorkshopOrder>, success: string, orderId?: string): Promise<boolean> => {
    if (!session || waiting) return false;
    const current = epoch.current;
    setBusy(kind); setError(null); setNotice(null);
    try {
      const updated = await action();
      if (epoch.current !== current) return false;
      replaceOrder(updated); setSelectedId(updated.order_id); setLoadedAt(new Date().toISOString()); setNotice(success); return true;
    } catch (e) {
      if (epoch.current !== current) return false;
      setError(errorLabel(e, lang));
      // A conflict can mean the approved context changed. Read current
      // state; do not retry the write or conceal the server rejection.
      if (orderId) { try { const fresh = await api.workshopOrder(session.token, orderId); if (epoch.current === current) replaceOrder(fresh); } catch { /* retain the original error */ } }
      return false;
    } finally { if (epoch.current === current) setBusy(null); }
  };
  const downloadPack = async (format: "json" | "svg" | "dxf" | "pdf") => {
    if (!session || session.mode !== "operations" || !selected || waiting || selected.release?.eligible !== true || !RELEASED_STATES.includes(selected.state)) return;
    const current = epoch.current;
    setBusy(`pack:${format}`); setError(null); setNotice(null);
    try {
      const pack = await api.workshopProductionPack(session.token, selected.order_id);
      if (epoch.current !== current) return;
      if (!pack || typeof pack !== "object" || pack.order_id !== selected.order_id) throw new Error(t("حزمة الورشة لا تطابق الطلب المحدد؛ لم يُنزّل أي ملف.", "The workshop pack does not match the selected order; no file was downloaded."));
      let file: Blob;
      if (format === "json") {
        file = new Blob([JSON.stringify(pack, null, 2)], { type: "application/json;charset=utf-8" });
      } else {
        const artifact = pack.artifacts?.[format];
        if (!artifact || typeof artifact.content !== "string" || !artifact.content.length) throw new Error(t(`ملف ${format.toUpperCase()} غير متاح في حزمة الورشة؛ لم يُنشأ بديل.`, `The ${format.toUpperCase()} file is unavailable in the workshop pack; no fallback was created.`));
        if (format === "pdf") {
          if (artifact.content_encoding !== "base64") throw new Error(t("تعذر قراءة ترميز ملف PDF القادم من الورشة.", "The workshop PDF encoding could not be read."));
          let bytes: Uint8Array;
          try { const raw = window.atob(artifact.content); bytes = Uint8Array.from(raw, (char) => char.charCodeAt(0)); }
          catch { throw new Error(t("بيانات ملف PDF غير قابلة للقراءة؛ لم يُنزّل ملف.", "The PDF data is unreadable; no file was downloaded.")); }
          if (String.fromCharCode(...bytes.slice(0, 5)) !== "%PDF-") throw new Error(t("المحتوى المستلم ليس ملف PDF صالحًا للتنزيل.", "The received content is not a downloadable PDF file."));
          file = new Blob([bytes], { type: "application/pdf" });
        } else {
          if (artifact.content_encoding && !["utf-8", "text"].includes(artifact.content_encoding)) throw new Error(t("ترميز ملف الورشة غير مدعوم؛ لم يُحوّل المحتوى أو يُستبدل.", "The workshop artifact encoding is unsupported; content was not converted or replaced."));
          file = new Blob([artifact.content], { type: format === "svg" ? "image/svg+xml;charset=utf-8" : "application/dxf;charset=utf-8" });
        }
      }
      const url = URL.createObjectURL(file);
      const link = document.createElement("a"); link.href = url; link.download = `beyond-style-workshop-${selected.order_id}.${format}`;
      document.body.appendChild(link); link.click(); link.remove(); window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setNotice(t(`تم تجهيز ملف ${format.toUpperCase()} الفعلي من الورشة للتنزيل.`, `The actual workshop ${format.toUpperCase()} file is ready to download.`));
    } catch (e) {
      if (epoch.current !== current) return;
      setError(errorLabel(e, lang));
      try { const fresh = await api.workshopOrder(session.token, selected.order_id); if (epoch.current === current) replaceOrder(fresh); } catch { /* retain the pack error */ }
    } finally { if (epoch.current === current) setBusy(null); }
  };

  return <main className="mx-auto flex min-h-screen w-full max-w-7xl flex-col gap-5 px-4 pb-16 pt-6" dir={lang === "ar" ? "rtl" : "ltr"} lang={lang} data-testid="workshop-console">
    <header className="flex flex-wrap items-start justify-between gap-4 border-b border-cream-300 pb-5">
      <div className="min-w-0"><a href="/" dir="ltr" className="text-xs font-semibold tracking-[0.22em] text-gold-600">BEYOND STYLE</a><h1 className="mt-2 font-display text-3xl text-ink-900 sm:text-4xl">{t("ورشة التصنيع", "Workshop console")}</h1><p className="mt-2 max-w-2xl text-sm leading-relaxed text-ink-600">{t("تابع النسخة المعتمدة من المراجعة الفنية إلى التصنيع والتسليم.", "Follow the approved design through technical review, manufacturing and delivery.")}</p></div>
      <nav className="flex flex-wrap items-center gap-2" aria-label={t("روابط الورشة", "Workshop navigation")}><a href="/admin" className="rounded-xl border border-ink-200 bg-white px-3 py-2 text-sm text-ink-700 hover:border-gold-500">{t("لوحة الإدارة", "Dashboard")}</a><Button type="button" variant="secondary" onClick={() => setLang(lang === "ar" ? "en" : "ar")} data-testid="workshop-lang-toggle">{lang === "ar" ? "English" : "عربي"}</Button></nav>
    </header>

    <Card title={t("صلاحية الدخول", "Access credential")} subtitle={t("يبقى المفتاح في ذاكرة هذه الصفحة فقط، ويُمسح عند إعادة تحميلها أو إنهاء الجلسة.", "The credential stays in this page's memory only and is cleared on reload or when you clear the session.")}>
      <form onSubmit={connect} className="flex flex-col gap-4">
        <fieldset className="flex flex-wrap gap-2" disabled={waiting}><legend className="mb-2 text-xs font-semibold text-ink-600">{t("وضع العمل", "Working mode")}</legend>
          <Button type="button" size="sm" variant={mode === "operations" ? "primary" : "ghost"} aria-pressed={mode === "operations"} onClick={() => changeMode("operations")} data-testid="workshop-mode-operations">{t("عمليات الورشة", "Workshop operations")}</Button>
          <Button type="button" size="sm" variant={mode === "technical" ? "primary" : "ghost"} aria-pressed={mode === "technical"} onClick={() => changeMode("technical")} data-testid="workshop-mode-technical">{t("المراجعة الفنية", "Technical review")}</Button>
        </fieldset>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <Field className="min-w-0 flex-1" label={mode === "operations" ? t("مفتاح عمليات الورشة", "Workshop operations credential") : t("مفتاح المراجعة الفنية المنفصل", "Separate technical-review credential")} htmlFor="workshop-access-token">
            <Input id="workshop-access-token" data-testid="workshop-access-token" type="password" dir="ltr" autoComplete="off" autoCapitalize="none" spellCheck={false} value={mode === "operations" ? adminToken : technicalToken} onChange={(e) => { resetRead(); mode === "operations" ? setAdminToken(e.target.value) : setTechnicalToken(e.target.value); }} disabled={waiting} required />
          </Field>
          <Button type="submit" loading={connecting} disabled={waiting || !(mode === "operations" ? adminToken.trim() : technicalToken.trim())} data-testid="workshop-load">{session ? t("تحديث القائمة", "Refresh list") : t("تحميل الطلبات", "Load orders")}</Button>
          <Button type="button" variant="ghost" onClick={clearSession} disabled={waiting} data-testid="workshop-clear-session">{t("مسح الجلسة", "Clear session")}</Button>
        </div>
        {mode === "technical" && <p className="text-xs leading-relaxed text-ink-600">{t("هذه الصلاحية تتيح القراءة والمراجعة الفنية فقط. المفتاح المنفصل لا يثبت بمفرده هوية شخص مختلف.", "This credential permits reading and technical review only. A separate credential alone does not verify a different person's identity.")}</p>}
      </form>
    </Card>
    {error && <Alert tone="danger" className="break-words" title={t("لم يُؤكَّد الإجراء", "Action not confirmed")} data-testid="workshop-error">{error}</Alert>}
    {notice && <Alert tone="success" data-testid="workshop-notice">{notice}</Alert>}
    {connecting && <div aria-label={t("تحميل بيانات الورشة", "Loading workshop data")} aria-busy="true" className="grid gap-4 lg:grid-cols-3"><Skeleton className="h-48" /><Skeleton className="h-48 lg:col-span-2" /></div>}
    {!session && !connecting && <EmptyState title={t("الطلبات لم تُحمّل بعد", "Orders not loaded")} body={t("أدخل صلاحية العمليات أو المراجعة الفنية لقراءة البيانات الحالية.", "Enter an operations or technical-review credential to read current data.")} />}

    {session && orders && <>
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-ink-500"><p>{t("الطلبات المحمّلة: ", "Loaded orders: ")}<bdi className="font-semibold text-ink-800">{orders.length}</bdi></p><p>{t("آخر قراءة بتوقيت دبي: ", "Last read, Dubai time: ")}{dateLabel(loadedAt, lang)}</p><Badge tone={session.mode === "technical" ? "info" : "neutral"}>{session.mode === "technical" ? t("قراءة ومراجعة فنية", "Read and review") : t("عمليات الورشة", "Operations")}</Badge></div>
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(260px,340px)_minmax(0,1fr)]">
        <aside className="flex min-w-0 flex-col gap-5">
          <Card title={t("قائمة الطلبات", "Orders")} data-testid="workshop-order-list">
            {!orders.length ? <EmptyState title={t("لا توجد طلبات ورشة", "No workshop orders")} body={session.mode === "operations" ? t("افتح طلبًا من نسخة معتمدة باستخدام النموذج أدناه.", "Open an order from an approved version using the form below.") : t("ستظهر الطلبات هنا بعد أن ينشئها فريق العمليات.", "Orders will appear after the operations team creates them.")} /> : <ul className="flex max-h-[36rem] flex-col gap-2 overflow-y-auto p-0.5">
              {orders.map((order) => <li key={order.order_id}><button type="button" data-testid={`workshop-order-${order.order_id}`} aria-pressed={selectedId === order.order_id} disabled={waiting} onClick={() => { setSelectedId(order.order_id); setError(null); setNotice(null); void refreshOne(order.order_id); }} className={`flex w-full min-w-0 flex-col gap-2 rounded-xl border p-3 text-start transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-gold-500 disabled:opacity-60 ${selectedId === order.order_id ? "border-gold-500 bg-gold-50" : "border-ink-100 bg-white hover:border-gold-300"}`}>
                <div className="flex w-full items-center justify-between gap-2"><span className="font-mono text-xs" dir="ltr">{order.order_id.slice(0, 8)}</span><Badge tone={order.state === "DELIVERED" ? "ok" : order.state === "REWORK" ? "warn" : "neutral"}>{stateLabel(order.state, lang)}</Badge></div>
                <span className="w-full break-words text-sm text-ink-800">{materialLabel(order, lang)}</span>
                <span className={`text-xs ${order.release?.eligible ? "text-ok-800" : "text-warn-800"}`}>{order.release?.eligible ? t("شروط الإصدار مستوفاة", "Release requirements met") : t("توجد متطلبات قبل الإصدار", "Release requirements pending")}</span>
              </button></li>)}
            </ul>}
          </Card>
          {session.mode === "operations" && <CreateOrder specifications={specifications} busy={waiting} lang={lang} onCreate={(body) => mutate("create", () => api.createWorkshopOrder(session.token, body), t("تم فتح طلب الورشة من النسخة المعتمدة.", "Workshop order opened from the approved version."))} />}
        </aside>

        <section className="flex min-w-0 flex-col gap-5" aria-label={t("تفاصيل الطلب", "Order details")}>
          {!selected ? <EmptyState title={t("اختر طلبًا لعرض تفاصيله", "Select an order to see its details")} /> : <>
            <Card title={t("النسخة المعتمدة والخامة", "Approved version and material")} action={<Button type="button" size="sm" variant="ghost" disabled={waiting} onClick={() => void refreshOne(selected.order_id)} data-testid="workshop-refresh-order">{t("تحديث", "Refresh")}</Button>} data-testid="workshop-order-detail">
              <div className="mb-4 flex flex-wrap gap-2"><Badge tone="gold">{stateLabel(selected.state, lang)}</Badge><Badge tone={selected.release?.eligible ? "ok" : "warn"}>{selected.release?.eligible ? t("مؤهل للإصدار", "Release eligible") : t("الإصدار محظور", "Release blocked")}</Badge></div>
              <dl className="grid gap-4 sm:grid-cols-2">
                <Detail label={t("رقم الطلب", "Order ID")}><bdi className="break-all font-mono text-xs">{selected.order_id}</bdi></Detail>
                <Detail label={t("معرّف النسخة المعتمدة", "Approved version ID")}><bdi className="break-all font-mono text-xs">{selected.design_version_id}</bdi></Detail>
                <Detail label={t("الخامة والطلاء", "Material and finish")}>{materialLabel(selected, lang)}</Detail>
                <Detail label={t("السماكة", "Thickness")}>{typeof selected.release?.context?.thickness_mm === "number" ? <><bdi>{selected.release.context.thickness_mm}</bdi> {t("مم", "mm")}</> : t("غير متوفرة", "Not available")}</Detail>
                <Detail label={t("نوع المنتج", "Product")}><bdi>{selected.release?.context?.product || t("غير متوفر", "Not available")}</bdi></Detail>
                <Detail label={t("نسخة قواعد التصنيع", "Manufacturing rules version")}><bdi className="break-all text-xs">{selected.release?.context?.rules_version || t("غير متوفرة", "Not available")}</bdi></Detail>
              </dl>
              <details className="mt-5 rounded-xl bg-cream-100 p-3"><summary className="cursor-pointer text-xs font-semibold text-ink-700">{t("بصمات الاعتماد والسياق", "Approval and context hashes")}</summary><dl className="mt-3 grid gap-3"><Detail label={t("بصمة اعتماد العميل", "Customer approval hash")}><bdi className="break-all font-mono text-xs">{selected.approval_hash}</bdi></Detail><Detail label={t("بصمة سياق المراجعة الفنية", "Technical-review context hash")}><bdi className="break-all font-mono text-xs">{selected.release?.context_sha256 || t("غير متوفرة", "Not available")}</bdi></Detail></dl></details>
            </Card>
            <Card title={t("متطلبات الإصدار للورشة", "Workshop release requirements")} tone={selected.release?.eligible ? "success" : "warning"} data-testid="workshop-release">
              {!selected.release ? <p className="text-sm">{t("حالة الإصدار غير متاحة. حدّث الطلب قبل المتابعة.", "Release status is unavailable. Refresh the order before continuing.")}</p> : selected.release.eligible ? <p className="text-sm text-ok-800">{t("استوفى هذا السياق متطلبات الإصدار. يراجع النظام صلاحيتها مرة أخرى عند الانتقال أو تنزيل الحزمة.", "This context meets release requirements. The server checks them again when moving the order or downloading the pack.")}</p> : <>
                <p className="mb-3 text-sm text-warn-800">{selected.release.prerequisites_met ? t("المتطلبات السابقة للمراجعة الفنية مستوفاة؛ أكمل المراجعة الفنية لهذا السياق.", "Prerequisites are met; complete the technical review for this context.") : t("عالج الموانع التالية قبل إصدار ملفات التصنيع.", "Resolve these blockers before releasing production files.")}</p>
                <ul className="flex flex-col gap-2" data-testid="workshop-release-reasons">{selected.release.reasons.map((reason) => <li key={reason.code} className="rounded-xl border border-warn-600/20 bg-white/80 p-3 text-sm" data-testid={`workshop-blocker-${reason.code}`}><p>{lang === "ar" ? reason.reason_ar : reason.reason_en}</p><bdi className="mt-1 block break-all font-mono text-[10px] text-ink-500">{reason.code}</bdi></li>)}</ul>
              </>}
            </Card>
            <Card title={t("رسم المراجعة والنص المعتمد", "Review drawing and approved text")} subtitle={t("رسم بالمقاسات للمراجعة، وليس ملفًا مصرحًا به للتصنيع. لا تستخدم لقطة الشاشة كملف ورشة.", "A dimensioned review proof, not a released production file. Do not use a screenshot as a workshop artifact.")} data-testid="workshop-proof">
              {proofLoading ? <Skeleton className="h-64 w-full" aria-label={t("تحميل رسم المراجعة", "Loading review proof")} /> : proofError ? <Alert tone="warning">{proofError}</Alert> : proof?.orderId === selected.order_id ? <div className="flex flex-col gap-4">
                <div className="rounded-xl bg-cream-100 p-4"><p className="mb-2 text-xs font-semibold text-ink-500">{t("النص المعتمد حرفيًا", "Exact approved text")}</p><p className="whitespace-pre-wrap break-words text-xl leading-relaxed text-ink-900" dir="auto" data-testid="workshop-proof-exact-text">{proof.data.exact_text}</p></div>
                <div className="max-w-full overflow-auto rounded-xl border border-ink-100 bg-white" tabIndex={expandedProof ? 0 : undefined} aria-label={t("رسم المراجعة القابل للتكبير", "Zoomable review drawing")}><img key={proof.imageUrl} src={proof.imageUrl} alt={t("رسم النسخة المعتمدة بالمقاسات", "Dimensioned drawing of the approved version")} className={expandedProof ? "max-w-none" : "max-h-[36rem] w-full object-contain"} style={expandedProof ? { width: 1000 } : undefined} onLoad={() => setRenderedProofUrl(proof.imageUrl)} onError={() => { setRenderedProofUrl(null); setProofError(t("تعذر عرض رسم المراجعة. حدّث الطلب قبل الإقرار الفني.", "The review drawing could not be displayed. Refresh the order before technical attestation.")); }} data-testid="workshop-proof-image" /></div>
                <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-ink-600"><span>{t("نسخة التصميم: ", "Design version: ")}<bdi>{proof.data.version_number}</bdi></span><Button type="button" size="sm" variant="secondary" aria-pressed={expandedProof} onClick={() => setExpandedProof(!expandedProof)}>{expandedProof ? t("إعادة حجم العرض", "Fit drawing") : t("تكبير الرسم", "Enlarge drawing")}</Button></div>
                {!proofMatches && <Alert tone="warning">{t("الرسم لا يطابق بصمة سياق المراجعة الحالية، أو أن السياق غير متاح. حدّث الطلب قبل المراجعة.", "The drawing does not match the current review-context hash, or that context is unavailable. Refresh the order before reviewing.")}</Alert>}
              </div> : <p className="text-sm text-ink-600">{t("رسم المراجعة غير متاح. حدّث الطلب لإعادة المحاولة.", "The review drawing is unavailable. Refresh the order to try again.")}</p>}
            </Card>
            <TechnicalReview key={`review-${selected.order_id}-${selected.state}-${selected.release?.context_sha256}-${session.mode}`} order={selected} busy={waiting || proofLoading} lang={lang} technicalMode={session.mode === "technical"} proofReady={proofReady} onReview={(body) => session.mode === "technical" && proofReady ? mutate("review", () => api.reviewWorkshopOrder(session.token, selected.order_id, body), t("تم تسجيل المراجعة الفنية لهذا السياق.", "Technical review recorded for this context."), selected.order_id) : Promise.resolve(false)} />
            {session.mode === "operations" && <TransitionForm key={`transition-${selected.order_id}-${selected.state}-${selected.release?.context_sha256}`} order={selected} busy={waiting} lang={lang} onTransition={(body) => mutate("transition", () => api.transitionWorkshopOrder(session.token, selected.order_id, body), t("تم تحديث مرحلة الطلب.", "Order stage updated."), selected.order_id)} />}
            <Card title={t("حزمة التصنيع", "Production pack")} subtitle={t("تنزيل الحزمة الفعلية المرتبطة بالنسخة المعتمدة، وتشمل ملفات الورشة والأبعاد والمواصفات.", "Download the actual pack bound to the approved version, including workshop artifacts, dimensions and specifications.")}>
              {session.mode === "operations" && selected.release?.eligible && RELEASED_STATES.includes(selected.state) ? <div className="flex flex-wrap gap-2">
                {(["svg", "dxf", "pdf"] as const).map((format) => <Button key={format} type="button" data-testid={`workshop-download-${format}`} onClick={() => void downloadPack(format)} loading={busy === `pack:${format}`} disabled={waiting}>{t("تنزيل ", "Download ")}{format.toUpperCase()}</Button>)}
                <Button type="button" variant="secondary" data-testid="workshop-download-pack" onClick={() => void downloadPack("json")} loading={busy === "pack:json"} disabled={waiting}>{t("الحزمة والسجل (JSON)", "Pack and record (JSON)")}</Button>
              </div> : <p className="text-sm text-ink-600" data-testid="workshop-pack-blocked">{session.mode === "technical" ? t("تنزيل الحزمة متاح لفريق العمليات بعد اعتماد الإصدار.", "The operations team can download the pack after release approval.") : t("تتاح الحزمة بعد المراجعة الفنية والانتقال إلى مرحلة معتمدة، مع استيفاء شروط الإصدار.", "The pack becomes available after technical review and an approved stage, with release requirements met.")}</p>}
            </Card>
            {selected.state === "DELIVERED" && <Card title={t("بيانات التسليم", "Delivery record")}><dl className="grid gap-4 sm:grid-cols-3"><Detail label={t("المستلم", "Receiver")}>{selected.receiver_name || t("غير مسجل", "Not recorded")}</Detail><Detail label={t("رقم الموظف", "Staff number")}><bdi>{selected.staff_number || t("غير مسجل", "Not recorded")}</bdi></Detail><Detail label={t("تاريخ الاستلام الفعلي", "Actual received date")}><bdi>{selected.actual_received_date || t("غير مسجل", "Not recorded")}</bdi></Detail></dl></Card>}
            <Card title={t("سجل المراحل", "Stage history")}><ol className="flex flex-col gap-3">{(selected.history || []).map((entry, index) => <li key={`${entry.at}-${index}`} className="border-s-2 border-gold-300 ps-3"><div className="flex flex-wrap items-center justify-between gap-2"><p className="text-sm font-semibold">{entry.state ? stateLabel(entry.state, lang) : (entry.event === "TECHNICAL_REVIEW" || entry.type === "TECHNICAL_REVIEW") ? t("مراجعة فنية مسجلة", "Technical review recorded") : t("حدث مسجل", "Recorded event")}</p><time dateTime={entry.at} className="text-xs text-ink-500">{dateLabel(entry.at, lang)}</time></div>{entry.note && <p className="mt-1 break-words text-sm text-ink-600">{entry.note}</p>}</li>)}</ol></Card>
          </>}
        </section>
      </div>
    </>}
  </main>;
}
