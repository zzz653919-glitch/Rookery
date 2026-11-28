/**
 * Smart Product Scene Generator (AI Product Studio tab): an AI product photographer.
 *  1. Upload a product photo. 2. The AI analyses it (what it is, season, audience) and proposes a scene.
 *  3. Keep Auto mode or change any decision. 4. Generate. 5. Download, regenerate, add variations, edit the
 *  scene, or send the chosen photos to the product card generator.
 * Projects remember the analysis, scene settings and images (Scene Memory) and are kept in My Projects.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, ArrowLeft, Brain, Check, Copy, Download, Eye, ImagePlus, LayoutGrid, Loader2, Pencil, Plus, RefreshCw, Sparkles, Trash2, UploadCloud, Wand2 } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { ErrorAlert, IntegrationNotice, LimitRenew } from "../components/shared";
import { Alert, Badge, Button, Card, ConfirmDialog, EmptyState, Field, Input, Select, Tabs, Toggle, cx, useToast } from "../components/ui";
import { del, errorMessage, get, patch, post, upload } from "../lib/api";
import { timeAgo } from "../lib/format";
import { useI18n } from "../lib/i18n";
import { imageResetsAt, renewsText } from "../lib/limit";
import type { Usage } from "../lib/types";
import { CreateCard } from "../cards/CreateCard";
import { SlideViewer } from "../cards/SlideViewer";
import { useCards } from "../cards/common";

type Presentation = "worn" | "held" | "displayed" | "placed" | "flat_lay";
type ModelKind = "none" | "adult_woman" | "adult_man" | "child" | "hands";
type Season = "winter" | "spring" | "summer" | "autumn" | "all" | "neutral";
export type SceneConfig = {
  auto: boolean; presentation: Presentation; model: ModelKind; modelDescription: string; pose: string; season: Season;
  environment: string; background: string; accessories: string[]; lighting: string; camera: string; composition: string; mood: string;
  custom: string; quality: "low" | "medium" | "high"; ratio: "1:1" | "2:3" | "3:2";
};
type Analysis = {
  productName: string; category: string; subcategory: string; productType: string; colors: string[]; materials: string[]; style: string;
  visibleDetails: string[]; intendedUse: string; audience: string; season: string; seasonConfidence: "high" | "medium" | "low";
  notVisible: string; reasoning: string; scene: Omit<SceneConfig, "auto" | "custom" | "quality" | "ratio">; local: Record<string, string>;
};
type Item = { id: string; generationId: string; config: SceneConfig | null; status: string; resultUrl: string | null; resultUploadId: string | null; error: string | null; createdAt: string };
type Project = {
  id: string; name: string; uploadId: string; originalUrl: string; analysis: Analysis | null; analysisError: string | null;
  config: SceneConfig; effectiveConfig: SceneConfig; photos: { uploadId: string; url: string }[]; cardGroups: string[];
  imageCount: number; createdAt: string; updatedAt: string; items?: Item[];
  similar?: { id: string; name: string; originalUrl: string } | null;
};
type Options = { imageAi: boolean; visionAi: boolean; counts: number[] };

const PRESENTATION: Record<Presentation, string> = { worn: "Worn by a model", held: "Held or carried", displayed: "Product shot (no person)", placed: "In a real setting", flat_lay: "Flat lay" };
const MODEL: Record<ModelKind, string> = { none: "No model", adult_woman: "Adult woman", adult_man: "Adult man", child: "Child (children's products)", hands: "Hands only" };
const SEASON: Record<Season, string> = { winter: "Winter", spring: "Spring", summer: "Summer", autumn: "Autumn", all: "All-season", neutral: "Neutral (no season)" };
const AUDIENCE: Record<string, string> = { women: "Women", men: "Men", unisex: "Unisex", kids: "Kids", baby: "Baby", pets: "Pets", general: "Everyone" };
const SURE: Record<string, string> = { high: "sure", medium: "fairly sure", low: "not sure" };
const RATIO_LABEL: Record<string, string> = { "1:1": "Square 1:1", "2:3": "Portrait 2:3", "3:2": "Landscape 3:2" };
const QUALITY_LABEL: Record<string, string> = { low: "Fast (low)", medium: "Standard", high: "High quality" };
const pending = (i: Item) => i.status !== "succeeded" && i.status !== "failed";
const opts = <K extends string>(m: Record<K, string>, t: (k: string) => string) => (Object.keys(m) as K[]).map((k) => ({ value: k, label: t(m[k]) }));

function useOptions() {
  return useQuery({ queryKey: ["scene-options"], queryFn: () => get<Options>("/scenes/options"), staleTime: 300_000 });
}

/** Upload a photo (also used for "another photo of the same product"). */
function useUploadPhoto() {
  return async (file: File) => {
    const fd = new FormData(); fd.append("file", file);
    return (await upload<{ upload: { id: string } }>("/studio/uploads", fd)).upload.id;
  };
}

function NewProject({ onCreated }: { onCreated: (id: string) => void }) {
  const { t } = useI18n();
  const ref = useRef<HTMLInputElement>(null);
  const send = useUploadPhoto();
  const [stage, setStage] = useState<"idle" | "upload" | "analyse">("idle");
  const [error, setError] = useState<unknown>(null);
  const [drag, setDrag] = useState(false);
  const pick = async (file?: File) => {
    if (!file) return;
    if (!/^image\/(png|jpeg|webp)$/.test(file.type)) { setError(new Error(t("Use a PNG, JPG or WEBP image."))); return; }
    if (file.size > 10 * 1024 * 1024) { setError(new Error(t("The image is larger than 10 MB."))); return; }
    setStage("upload"); setError(null);
    try {
      const id = await send(file);
      setStage("analyse");
      const r = await post<{ project: Project }>("/scenes/projects", { uploadId: id });
      onCreated(r.project.id);
    } catch (e) { setError(e); } finally { setStage("idle"); if (ref.current) ref.current.value = ""; }
  };
  const busy = stage !== "idle";
  return (
    <Card className="space-y-3 p-5">
      <h3 className="font-semibold">{t("1. Upload the product photo")}</h3>
      <input ref={ref} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={(e) => void pick(e.target.files?.[0])} data-testid="scene-input" />
      <div role="button" tabIndex={0} aria-disabled={busy} onClick={() => !busy && ref.current?.click()} onKeyDown={(e) => !busy && (e.key === "Enter" || e.key === " ") && ref.current?.click()}
        onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)} onDrop={(e) => { e.preventDefault(); setDrag(false); if (!busy) void pick(e.dataTransfer.files?.[0]); }}
        className={cx("flex min-h-52 cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed p-6 text-center transition", drag ? "border-brand-500 bg-brand-50 dark:bg-brand-500/10" : "border-slate-300 hover:border-brand-400 dark:border-slate-700")}>
        {busy ? <Loader2 className="h-8 w-8 animate-spin text-brand-600" /> : <UploadCloud className="h-9 w-9 text-brand-500" />}
        <p className="font-medium" data-testid="scene-stage">{stage === "upload" ? t("Uploading securely…") : stage === "analyse" ? t("The AI is studying your product…") : t("Drag & drop a product photo")}</p>
        <p className="max-w-md text-xs muted">{stage === "analyse" ? t("It works out what the product is, its season and the best scene. This takes up to half a minute.") : t("Any product: clothing, shoes, bags, perfume, electronics, furniture, food… A clear photo of the whole product works best.")}</p>
      </div>
      {error != null && <ErrorAlert error={error} />}
    </Card>
  );
}

function Intro() {
  const { t } = useI18n();
  const steps = ["Upload the product", "AI analysis", "Scene preview", "Generate", "Results and cards"];
  return (
    <Card className="space-y-3 p-5">
      <h2 className="flex items-center gap-2 text-lg font-bold"><Sparkles className="h-5 w-5 text-brand-600" />{t("Smart Product Scene Generator")}</h2>
      <p className="text-sm muted">{t("Upload any product photo: the AI works out what it is and decides how to photograph it — with or without a model, the season, the setting, props, light and camera — and makes professional advertising photos.")}</p>
      <ol className="flex flex-wrap gap-2 text-xs">
        {steps.map((x, k) => <li key={x} className="flex items-center gap-1.5 rounded-full bg-slate-100 px-2.5 py-1 dark:bg-slate-800"><b className="text-brand-600">{k + 1}</b>{t(x)}</li>)}
      </ol>
      <p className="flex gap-1.5 text-xs muted"><ImagePlus className="mt-0.5 h-3.5 w-3.5 shrink-0" />{t("The AI keeps the product's design, but parts the photo does not show cannot be reproduced exactly: check the results against the real product.")}</p>
    </Card>
  );
}

/** Step 2: what the AI found out about the product. */
function AnalysisCard({ p, onPhoto, onAnalyse, busy, onMain }: { p: Project; onPhoto: (f: File) => void; onAnalyse: () => void; busy: boolean; onMain: (uploadId: string) => void }) {
  const { t } = useI18n();
  const ref = useRef<HTMLInputElement>(null);
  const a = p.analysis;
  const L = (k: string, en: string) => a?.local?.[k] || en;
  const row = (label: string, value: React.ReactNode) => value ? <div className="flex gap-2 text-sm"><span className="w-32 shrink-0 muted">{label}</span><span className="min-w-0 flex-1 font-medium">{value}</span></div> : null;
  return (
    <Card className="space-y-3 p-4">
      <div className="flex items-center gap-2"><Brain className="h-5 w-5 text-brand-600" /><h3 className="flex-1 font-semibold">{t("2. AI analysis")}</h3>
        <Button size="sm" variant="ghost" icon={<RefreshCw className="h-3.5 w-3.5" />} loading={busy} onClick={onAnalyse} data-testid="scene-reanalyse">{t("Analyse again")}</Button></div>
      <div className="flex flex-wrap gap-2">
        {(p.photos.length ? p.photos : [{ uploadId: p.uploadId, url: p.originalUrl }]).map((ph) => (
          <button key={ph.uploadId} type="button" onClick={() => onMain(ph.uploadId)} title={t("Use this photo")}
            className={cx("h-16 w-16 overflow-hidden rounded-lg border-2 bg-slate-50 dark:bg-slate-800", ph.uploadId === p.uploadId ? "border-brand-500" : "border-transparent opacity-70 hover:opacity-100")}>
            <img src={ph.url} alt="" className="h-full w-full object-contain" />
          </button>
        ))}
        <input ref={ref} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) onPhoto(f); e.target.value = ""; }} data-testid="scene-photo-input" />
        <button type="button" onClick={() => ref.current?.click()} disabled={busy} title={t("Add another photo of this product")}
          className="grid h-16 w-16 place-items-center rounded-lg border-2 border-dashed border-slate-300 text-slate-400 hover:border-brand-400 hover:text-brand-600 dark:border-slate-700"><Plus className="h-5 w-5" /></button>
      </div>
      <p className="text-[11px] muted">{t("Another photo of the same product (e.g. the back) is analysed together with what the AI already knows.")}</p>
      {p.analysisError && <Alert tone="error" title={t("The AI could not analyse the photo")}>{t(p.analysisError)}</Alert>}
      {busy && <p className="flex items-center gap-2 text-sm muted"><Loader2 className="h-4 w-4 animate-spin" />{t("The AI is studying your product…")}</p>}
      {a && (
        <div className="space-y-1.5" data-testid="scene-analysis">
          <p className="text-base font-bold" data-testid="scene-product">{L("productName", a.productName)}</p>
          {row(t("Category"), [L("category", a.category), a.local?.category ? "" : a.subcategory].filter(Boolean).join(" · "))}
          {row(t("For"), t(AUDIENCE[a.audience] ?? a.audience))}
          {row(t("Season"), <>{t(SEASON[(a.season === "uncertain" ? "neutral" : a.season) as Season] ?? a.season)} <span className="text-xs muted">({t(SURE[a.seasonConfidence])})</span></>)}
          {row(t("Colours"), a.colors.length ? <span className="flex flex-wrap gap-1">{a.colors.map((c) => <Badge key={c}>{c}</Badge>)}</span> : null)}
          {row(t("Materials"), a.materials.join(", "))}
          {row(t("Style"), L("style", a.style))}
          {row(t("Intended use"), L("intendedUse", a.intendedUse))}
          {row(t("Recommended setting"), L("environment", a.scene.environment))}
          {row(t("Recommended model"), a.scene.model === "none" ? t("No model") : `${t(MODEL[a.scene.model])}${a.local?.modelDescription || a.scene.modelDescription ? ` — ${L("modelDescription", a.scene.modelDescription)}` : ""}`)}
          {row(t("Photography"), [L("lighting", a.scene.lighting), L("camera", a.scene.camera)].filter(Boolean).join(" · "))}
          {a.reasoning && <p className="rounded-lg bg-brand-50 p-2 text-xs text-brand-900 dark:bg-brand-500/10 dark:text-brand-100"><Sparkles className="mr-1 inline h-3.5 w-3.5" />{L("reasoning", a.reasoning)}</p>}
          {a.notVisible && <p className="flex gap-1.5 text-xs text-amber-700 dark:text-amber-300"><AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />{t("Not visible in the photo")}: {L("notVisible", a.notVisible)}</p>}
        </div>
      )}
    </Card>
  );
}

/** Step 3: the scene — Auto mode (the AI decides) or every decision editable. */
function SceneEditor({ draft, setDraft, ai }: { draft: SceneConfig; setDraft: (c: SceneConfig) => void; ai: SceneConfig }) {
  const { t } = useI18n();
  const set = <K extends keyof SceneConfig>(k: K, v: SceneConfig[K]) => setDraft({ ...draft, [k]: v });
  const shown = draft.auto ? ai : draft;
  const text = (k: "environment" | "background" | "modelDescription" | "pose" | "lighting" | "camera" | "mood", label: string, ph?: string) => (
    <Field label={t(label)}><Input value={shown[k]} disabled={draft.auto} placeholder={ph ? t(ph) : undefined} maxLength={200} onChange={(e) => set(k, e.target.value)} data-field={k} /></Field>
  );
  return (
    <div className="space-y-3" data-testid="scene-editor">
      <Toggle checked={draft.auto} onChange={(v) => setDraft(v ? { ...draft, auto: true } : { ...ai, auto: false, custom: draft.custom, quality: draft.quality, ratio: draft.ratio })}
        label={t("Auto mode")} description={draft.auto ? t("The AI decides the whole scene. Turn off to change any decision.") : t("You set the scene. Turn on to let the AI decide again.")} />
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field label={t("Presentation")}><Select value={shown.presentation} disabled={draft.auto} onChange={(e) => set("presentation", e.target.value as Presentation)} options={opts(PRESENTATION, t)} data-testid="scene-presentation" /></Field>
        <Field label={t("Model")}><Select value={shown.model} disabled={draft.auto} onChange={(e) => set("model", e.target.value as ModelKind)} options={opts(MODEL, t)} data-testid="scene-model" /></Field>
        {shown.model !== "none" && text("modelDescription", "Model description", "e.g. young woman, casual style")}
        {shown.model !== "none" && text("pose", "Pose")}
        <Field label={t("Season")}><Select value={shown.season} disabled={draft.auto} onChange={(e) => set("season", e.target.value as Season)} options={opts(SEASON, t)} data-testid="scene-season" /></Field>
        {text("environment", "Setting", "e.g. snowy park, modern kitchen")}
        {text("background", "Background")}
        <Field label={t("Accessories and props")}>
          <Input value={shown.accessories.join(", ")} disabled={draft.auto} placeholder={t("comma separated")} onChange={(e) => set("accessories", e.target.value.split(",").map((x) => x.trimStart()).filter((x, i, arr) => x || i === arr.length - 1).slice(0, 6))} data-field="accessories" />
        </Field>
        {text("lighting", "Lighting")}
        {text("camera", "Camera angle")}
      </div>
      <Field label={t("Your instructions (optional)")}>
        <textarea className="input min-h-[64px]" value={draft.custom} maxLength={400} placeholder={t("e.g. add autumn leaves, the model smiles")} onChange={(e) => set("custom", e.target.value)} data-testid="scene-custom" />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label={t("Quality")}><Select value={draft.quality} onChange={(e) => set("quality", e.target.value as SceneConfig["quality"])} options={opts(QUALITY_LABEL as Record<SceneConfig["quality"], string>, t)} /></Field>
        <Field label={t("Aspect ratio")}><Select value={draft.ratio} onChange={(e) => set("ratio", e.target.value as SceneConfig["ratio"])} options={opts(RATIO_LABEL as Record<SceneConfig["ratio"], string>, t)} /></Field>
      </div>
    </div>
  );
}

const clean = (c: SceneConfig): SceneConfig => ({ ...c, accessories: c.accessories.map((x) => x.trim()).filter(Boolean) });

export default function ScenesTab() {
  const { t } = useI18n();
  const toast = useToast();
  const qc = useQueryClient();
  const nav = useNavigate();
  const [params, setParams] = useSearchParams();
  const projectId = params.get("project");
  const mode = params.get("mode") === "cards" ? "cards" : "photos";
  const go = (p: Record<string, string>) => setParams({ tab: "scene", ...p });
  const sendPhoto = useUploadPhoto();

  const options = useOptions();
  const projects = useQuery({ queryKey: ["scene-projects"], queryFn: () => get<{ items: Project[] }>("/scenes/projects").then((r) => r.items), enabled: !projectId });
  const project = useQuery({
    queryKey: ["scene-project", projectId], enabled: Boolean(projectId),
    queryFn: () => get<{ project: Project }>(`/scenes/projects/${projectId}`).then((r) => r.project),
    refetchInterval: (q) => ((q.state.data?.items ?? []).some(pending) ? 2500 : false),
  });
  const sub = useQuery({ queryKey: ["subscription"], queryFn: () => get<{ usage: Usage }>("/subscription"), staleTime: 10_000 });
  const cards = useCards();
  const p = project.data;

  // the scene being edited (starts from the saved one; saved automatically)
  const [draft, setDraftState] = useState<SceneConfig | null>(null);
  const [dirty, setDirty] = useState(false);
  useEffect(() => { setDraftState(null); setDirty(false); }, [projectId]);
  useEffect(() => { if (p && !draft) setDraftState(p.config); }, [p, draft]);
  const setDraft = (c: SceneConfig) => { setDraftState(c); setDirty(true); };
  useEffect(() => {
    if (!dirty || !draft || !p) return;
    const h = setTimeout(() => { void patch(`/scenes/projects/${p.id}`, { config: clean(draft) }).then(() => setDirty(false)).catch(() => {}); }, 900);
    return () => clearTimeout(h);
  }, [dirty, draft, p]);

  const [count, setCount] = useState(1);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [viewing, setViewing] = useState<number | null>(null);
  const [toDelete, setToDelete] = useState<Item | null>(null);
  const [delProject, setDelProject] = useState(false);
  const editorRef = useRef<HTMLDivElement>(null);

  const requests = sub.data?.usage.metrics.requests;
  const left = requests ? Math.max(0, requests.limit - requests.used) : null;
  const renews = imageResetsAt(requests);
  const items = p?.items ?? [];
  const running = items.some(pending);
  const done = items.filter((i) => !pending(i)).length;

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["scene-project", projectId] });
    qc.invalidateQueries({ queryKey: ["scene-projects"] });
    qc.invalidateQueries({ queryKey: ["subscription"] });
    qc.invalidateQueries({ queryKey: ["projects"] });
  };
  const setProject = (np: Project) => { qc.setQueryData(["scene-project", np.id], np); setDraftState(np.config); setDirty(false); refresh(); };
  const generate = useMutation({
    mutationFn: () => post<{ items: Item[]; limitMessage: string | null; limitResetsAt: string | null }>(`/scenes/projects/${projectId}/generate`, { count, config: draft ? clean(draft) : undefined }),
    onSuccess: (r) => {
      setDirty(false); refresh();
      if (r.limitMessage) toast("error", `${t("Only {n} photos were started: the plan limit is used up.", { n: r.items.length })}${r.limitResetsAt ? ` ${renewsText(r.limitResetsAt, sub.data?.usage.timezone)}` : ""}`);
      else toast("success", t("{n} photos are being generated.", { n: r.items.length }));
    },
  });
  const again = useMutation({
    mutationFn: ({ id, kind }: { id: string; kind: "regenerate" | "variation" }) => post(`/scenes/items/${id}/${kind}`),
    onSuccess: () => refresh(),
    onError: (e) => toast("error", errorMessage(e)),
  });
  const remove = useMutation({
    mutationFn: (id: string) => del(`/scenes/items/${id}`),
    onSuccess: (_r, id) => { setToDelete(null); setSelected((x) => { const n = new Set(x); n.delete(id); return n; }); refresh(); },
    onError: (e) => toast("error", errorMessage(e)),
  });
  const analyse = useMutation({
    mutationFn: async (photo?: File) => {
      if (photo) return (await post<{ project: Project }>(`/scenes/projects/${projectId}/photo`, { uploadId: await sendPhoto(photo) })).project;
      return (await post<{ project: Project }>(`/scenes/projects/${projectId}/analyze`)).project;
    },
    onSuccess: setProject,
    onError: (e) => toast("error", errorMessage(e)),
  });
  const mainPhoto = useMutation({
    mutationFn: (uploadId: string) => patch<{ project: Project }>(`/scenes/projects/${projectId}`, { uploadId }).then((r) => r.project),
    onSuccess: setProject,
    onError: (e) => toast("error", errorMessage(e)),
  });
  const reuse = useMutation({
    mutationFn: (sourceId: string) => post<{ project: Project }>(`/scenes/projects/${projectId}/apply-from`, { projectId: sourceId }).then((r) => r.project),
    onSuccess: (np) => { setProject(np); toast("success", t("The earlier scene settings are applied.")); },
    onError: (e) => toast("error", errorMessage(e)),
  });
  const removeProject = useMutation({
    mutationFn: () => del(`/scenes/projects/${projectId}`),
    onSuccess: () => { setDelProject(false); qc.invalidateQueries({ queryKey: ["scene-projects"] }); qc.invalidateQueries({ queryKey: ["projects"] }); go({}); },
    onError: (e) => toast("error", errorMessage(e)),
  });

  const gallery = useMemo(() => (p ? [
    { id: "original", label: t("Original photo"), src: p.originalUrl, uploadId: p.uploadId, item: null as Item | null },
    ...items.map((i, k) => ({ id: i.id, label: `${t("Photo")} ${k + 1}`, src: i.resultUrl, uploadId: i.resultUploadId, item: i })),
  ] : []), [p, items, t]);
  const ready = gallery.filter((g) => g.src && g.uploadId);
  const chosen = ready.filter((g) => selected.has(g.id));
  const toggle = (id: string) => setSelected((x) => { const n = new Set(x); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const projectCards = (cards.data ?? []).filter((c) => (p?.cardGroups ?? []).includes(c.groupId));

  const o = options.data;
  if (o && !o.imageAi) return <IntegrationNotice service="imageGeneration" />;

  // ---------------------------------------------------------------- no project: upload + previous projects
  if (!projectId) {
    return (
      <div className="space-y-5" data-testid="scenes">
        <Intro />
        <NewProject onCreated={(id) => { qc.invalidateQueries({ queryKey: ["scene-projects"] }); qc.invalidateQueries({ queryKey: ["subscription"] }); go({ project: id }); }} />
        {(projects.data?.length ?? 0) > 0 && (
          <Card className="space-y-3 p-5">
            <h3 className="font-semibold">{t("Previous smart scene projects")}</h3>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
              {projects.data!.map((x) => (
                <button key={x.id} type="button" onClick={() => go({ project: x.id })} className="overflow-hidden rounded-xl border border-slate-200 text-left transition hover:-translate-y-0.5 hover:shadow-md dark:border-slate-700" data-project={x.id}>
                  <img src={x.originalUrl} alt="" className="aspect-square w-full bg-slate-50 object-contain dark:bg-slate-800" loading="lazy" />
                  <div className="p-2"><p className="truncate text-sm font-semibold">{x.analysis?.local?.productName || x.name}</p><p className="text-[11px] muted">{t("{n} images", { n: x.imageCount })} · {timeAgo(x.updatedAt)}</p></div>
                </button>
              ))}
            </div>
          </Card>
        )}
      </div>
    );
  }

  if (project.isLoading) return <div className="grid place-items-center py-16"><Loader2 className="h-6 w-6 animate-spin text-brand-600" /></div>;
  if (project.error || !p || !draft) return <Card className="p-6"><EmptyState icon={<Sparkles className="h-6 w-6" />} title={t("Project not found")} action={<Button onClick={() => go({})}>{t("Smart scene projects")}</Button>} /></Card>;

  const header = (
    <div className="flex flex-wrap items-center gap-2">
      <Button variant="ghost" size="sm" icon={<ArrowLeft className="h-4 w-4" />} onClick={() => go({})}>{t("Smart scene projects")}</Button>
      <h2 className="min-w-0 flex-1 truncate text-lg font-bold">{p.analysis?.local?.productName || p.name}</h2>
      <Tabs value={mode} onChange={(v) => go({ project: p.id, ...(v === "cards" ? { mode: "cards" } : {}) })} tabs={[
        { value: "photos", label: t("Product photos") }, { value: "cards", label: t("Product cards") },
      ]} />
      <Button size="sm" variant="ghost" icon={<Trash2 className="h-4 w-4" />} onClick={() => setDelProject(true)}>{t("Delete")}</Button>
    </div>
  );
  const confirmDelete = (
    <ConfirmDialog open={delProject} title={t("Delete this project?")} text={t("The project and its generated images will be removed from here. Product cards made from it are kept.")} confirmLabel={t("Delete")}
      loading={removeProject.isPending} onClose={() => setDelProject(false)} onConfirm={() => removeProject.mutate()} />
  );

  // ---------------------------------------------------------------- product cards from the chosen photos
  if (mode === "cards") {
    return (
      <div className="space-y-5" data-testid="scenes">
        {header}
        {chosen.length === 0 ? (
          <Card className="space-y-3 p-6 text-center" data-testid="scene-cards-empty">
            <LayoutGrid className="mx-auto h-8 w-8 text-brand-500" />
            <p className="font-semibold">{t("Choose the images for the cards first")}</p>
            <p className="text-sm muted">{t("Tick the best photos in Product photos, then press Create product cards.")}</p>
            <div><Button onClick={() => go({ project: p.id })}>{t("Go to Product photos")}</Button></div>
          </Card>
        ) : (
          <CreateCard key={chosen.map((c) => c.id).join(",")} preset={{ photos: chosen.map((c) => ({ src: c.src!, uploadId: c.uploadId! })), name: p.analysis?.local?.productName || p.name }}
            backLabel={t("Back to photos")} onCancel={() => go({ project: p.id })}
            onDone={async (groupId) => {
              try { await patch(`/scenes/projects/${p.id}`, { cardGroups: [...p.cardGroups, groupId] }); } catch { /* the cards are saved anyway */ }
              refresh();
              qc.invalidateQueries({ queryKey: ["cards"] });
              nav(`/studio?tab=cards&group=${groupId}`);
            }} />
        )}
        {confirmDelete}
      </div>
    );
  }

  const blocked = Boolean(renews);
  return (
    <div className="space-y-5" data-testid="scenes">
      {header}
      {p.similar && (
        <Alert tone="info" title={t("You have a scene for a similar product")} action={<Button size="sm" variant="secondary" icon={<Copy className="h-4 w-4" />} loading={reuse.isPending} onClick={() => reuse.mutate(p.similar!.id)} data-testid="scene-reuse">{t("Use its scene")}</Button>}>
          <span className="inline-flex items-center gap-2"><img src={p.similar.originalUrl} alt="" className="h-8 w-8 rounded object-contain" />{p.similar.name}</span>
        </Alert>
      )}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[400px_minmax(0,1fr)]">
        <div className="space-y-5">
          <AnalysisCard p={p} busy={analyse.isPending} onAnalyse={() => analyse.mutate(undefined)} onPhoto={(f) => analyse.mutate(f)} onMain={(id) => id !== p.uploadId && mainPhoto.mutate(id)} />
          <div ref={editorRef}>
            <Card className="space-y-4 p-4">
              <h3 className="flex items-center gap-2 font-semibold"><Wand2 className="h-5 w-5 text-brand-600" />{t("3. Scene")}</h3>
              <SceneEditor draft={draft} setDraft={setDraft} ai={p.analysis ? { ...draft, ...p.analysis.scene, auto: true } : p.effectiveConfig} />
              <div>
                <p className="mb-1.5 text-sm font-semibold">{t("Number of photos")}</p>
                <div className="flex gap-1.5" data-testid="scene-count">
                  {(o?.counts ?? [1, 2, 4]).map((n) => (
                    <button key={n} type="button" onClick={() => setCount(n)} aria-pressed={count === n}
                      className={cx("flex-1 rounded-lg border py-1.5 text-sm font-bold transition", count === n ? "border-brand-500 bg-brand-600 text-white" : "border-slate-200 hover:border-brand-300 dark:border-slate-700")}>{n}</button>
                  ))}
                </div>
              </div>
              <div className="rounded-xl bg-slate-50 p-2.5 text-xs dark:bg-slate-800/60">
                {t("{n} photos = {n} AI images from your plan.", { n: count })} {left !== null && <b>{t("Left now: {n}", { n: blocked ? 0 : left })}</b>}
                {renews && <LimitRenew resetsAt={renews} timezone={sub.data?.usage.timezone} className="mt-1 block font-semibold text-amber-700 dark:text-amber-300" />}
              </div>
              <Button size="lg" className="w-full" icon={<Sparkles className="h-5 w-5" />} loading={generate.isPending} disabled={running || blocked || !p.analysis} onClick={() => generate.mutate()} data-testid="scene-generate">
                {running ? t("Generating… {done}/{total}", { done, total: items.length }) : t("Generate Smart Product Photos")}
              </Button>
              {!p.analysis && <p className="text-center text-xs muted">{t("The product must be analysed first.")}</p>}
              {generate.error != null && <ErrorAlert error={generate.error} />}
            </Card>
          </div>
        </div>

        {/* Step 5: results */}
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-semibold">{t("5. Results")}</h3>
            <span className="text-xs muted">{t("{n} selected", { n: chosen.length })}</span>
            <button type="button" className="text-xs font-semibold text-brand-600" onClick={() => setSelected(new Set(ready.map((g) => g.id)))}>{t("Select all")}</button>
            <div className="flex-1" />
            <Button icon={<LayoutGrid className="h-4 w-4" />} disabled={chosen.length === 0} onClick={() => go({ project: p.id, mode: "cards" })} data-testid="scene-to-cards">{t("Create product cards")}</Button>
          </div>
          {running && (
            <div className="space-y-1" data-testid="scene-progress">
              <div className="h-2 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800"><div className="h-full rounded-full bg-brand-600 transition-all" style={{ width: `${items.length ? Math.round((done / items.length) * 100) : 0}%` }} /></div>
              <p className="text-xs muted">{t("The AI photographer is working: {done}/{total}. You can leave this page — the photos are saved.", { done, total: items.length })}</p>
            </div>
          )}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3" data-testid="scene-gallery">
            {gallery.map((g) => {
              const it = g.item;
              const isReady = Boolean(g.src && g.uploadId);
              const idx = ready.findIndex((x) => x.id === g.id);
              return (
                <div key={g.id} data-item={g.id} className={cx("card overflow-hidden transition", selected.has(g.id) && "ring-2 ring-brand-500")}>
                  <div className="relative aspect-square bg-slate-100 dark:bg-slate-800">
                    {isReady ? (
                      <button type="button" className="block h-full w-full" onClick={() => setViewing(idx)} title={t("Preview")}><img src={g.src!} alt={g.label} className="h-full w-full object-contain" loading="lazy" /></button>
                    ) : it && pending(it) ? (
                      <div className="grid h-full place-items-center text-center text-xs muted"><div><Loader2 className="mx-auto mb-1 h-6 w-6 animate-spin text-brand-600" />{t("Generating…")}</div></div>
                    ) : (
                      <div className="grid h-full place-items-center p-3 text-center text-xs text-rose-600"><div><AlertTriangle className="mx-auto mb-1 h-5 w-5" />{it?.error ? t(it.error) : t("Failed")}</div></div>
                    )}
                    {isReady && (
                      <button type="button" onClick={() => toggle(g.id)} aria-pressed={selected.has(g.id)} aria-label={t("Select")} data-testid="scene-select"
                        className={cx("absolute left-2 top-2 grid h-7 w-7 place-items-center rounded-lg border shadow", selected.has(g.id) ? "border-brand-600 bg-brand-600 text-white" : "border-white bg-white/90 text-slate-500")}>
                        {selected.has(g.id) && <Check className="h-4 w-4" />}
                      </button>
                    )}
                    {g.id === "original" && <span className="absolute right-2 top-2 rounded-md bg-slate-900/80 px-1.5 py-0.5 text-[10px] font-bold text-white">{t("Original")}</span>}
                    {it?.config && <span className="absolute bottom-2 left-2 rounded-md bg-white/90 px-1.5 py-0.5 text-[10px] font-semibold text-slate-700">{t(SEASON[it.config.season])} · {t(MODEL[it.config.model])}</span>}
                  </div>
                  <p className="truncate px-2 pt-2 text-xs font-semibold" title={g.label}>{g.label}</p>
                  <div className="flex items-center justify-end gap-0.5 px-1.5 pb-1.5">
                    {isReady && <button type="button" onClick={() => setViewing(idx)} title={t("Preview")} aria-label={t("Preview")} className="rounded-lg p-1.5 muted hover:bg-[var(--v-th)]"><Eye className="h-4 w-4" /></button>}
                    {it && !pending(it) && <button type="button" onClick={() => again.mutate({ id: it.id, kind: "regenerate" })} disabled={again.isPending || blocked} title={t("Regenerate")} aria-label={t("Regenerate")} className="rounded-lg p-1.5 muted hover:bg-[var(--v-th)]" data-testid="scene-regenerate"><RefreshCw className="h-4 w-4" /></button>}
                    {it && <button type="button" onClick={() => again.mutate({ id: it.id, kind: "variation" })} disabled={again.isPending || blocked} title={t("Another variation")} aria-label={t("Another variation")} className="rounded-lg p-1.5 muted hover:bg-[var(--v-th)]" data-testid="scene-variation"><Plus className="h-4 w-4" /></button>}
                    {it?.config && <button type="button" title={t("Edit scene")} aria-label={t("Edit scene")} className="rounded-lg p-1.5 muted hover:bg-[var(--v-th)]" data-testid="scene-edit"
                      onClick={() => { setDraft({ ...it.config!, auto: false }); editorRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }); toast("success", t("The scene of this photo is loaded: change it and generate again.")); }}><Pencil className="h-4 w-4" /></button>}
                    {isReady && <a href={`${g.src}?download=1`} title={t("Download")} aria-label={t("Download")} className="rounded-lg p-1.5 muted hover:bg-[var(--v-th)]"><Download className="h-4 w-4" /></a>}
                    {it && <button type="button" onClick={() => setToDelete(it)} title={t("Delete")} aria-label={t("Delete")} className="rounded-lg p-1.5 muted hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-500/10" data-testid="scene-delete"><Trash2 className="h-4 w-4" /></button>}
                  </div>
                </div>
              );
            })}
          </div>
          {items.length === 0 && <Alert tone="info">{t("Check the AI's scene on the left (or change it) and press Generate Smart Product Photos. The photos appear here and are saved in My Projects.")}</Alert>}

          {projectCards.length > 0 && (
            <div className="space-y-2" data-testid="scene-cards">
              <h3 className="font-semibold">{t("Product cards made from these images")}</h3>
              <div className="grid grid-cols-3 gap-3 sm:grid-cols-4 xl:grid-cols-6">
                {projectCards.map((c) => (
                  <button key={c.id} type="button" onClick={() => nav(`/studio?tab=cards&group=${c.groupId}`)} className="overflow-hidden rounded-lg border border-slate-200 text-left hover:shadow-md dark:border-slate-700" title={c.name}>
                    {c.thumb ? <img src={c.thumb} alt={c.name} className="aspect-[3/4] w-full object-contain" loading="lazy" /> : <div className="grid aspect-[3/4] place-items-center"><LayoutGrid className="h-5 w-5 muted" /></div>}
                    <p className="truncate p-1.5 text-[11px] font-semibold">{c.name}</p>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {viewing !== null && ready.length > 0 && (
        <SlideViewer start={viewing} onClose={() => setViewing(null)}
          slides={ready.map((g) => ({ key: g.id, title: g.label, render: (w) => <img src={g.src!} alt={g.label} style={{ width: w }} className="max-h-[70vh] bg-white object-contain" />, thumb: () => <img src={g.src!} alt="" className="aspect-square w-full object-cover" /> }))}
          footer={(k) => (
            <>
              <Button variant="secondary" icon={selected.has(ready[k].id) ? <Check className="h-4 w-4" /> : undefined} onClick={() => toggle(ready[k].id)}>{selected.has(ready[k].id) ? t("Selected") : t("Select")}</Button>
              <a href={`${ready[k].src}?download=1`} className="inline-flex items-center gap-1.5 rounded-xl bg-white px-3 py-2 text-sm font-semibold text-slate-900"><Download className="h-4 w-4" />{t("Download")}</a>
            </>
          )} />
      )}
      <ConfirmDialog open={Boolean(toDelete)} title={t("Delete image?")} text={t("This generated image will be removed from the project.")} confirmLabel={t("Delete")}
        loading={remove.isPending} onClose={() => setToDelete(null)} onConfirm={() => toDelete && remove.mutate(toDelete.id)} />
      {confirmDelete}
    </div>
  );
}
