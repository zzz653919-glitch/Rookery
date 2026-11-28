/**
 * Smart Product Scene Generator: an AI product photographer.
 *
 * Two stages:
 *  1. Product intelligence — a vision model (OpenAI first, when its key is set) looks at the uploaded photo and
 *     returns a structured analysis: what the product is, colours, materials, audience, season, and the scene
 *     it suggests (human model or not, presentation, environment, background, props, lighting, camera).
 *     One analysis = one AI text request of the plan.
 *  2. Image generation — the photo and the scene go to the image model (the AI Product Studio queue). Each
 *     image is one AI image of the plan; a failed one is not counted.
 *
 * Scene Memory: every project keeps the photo, the analysis, the scene settings, the prompt used and the
 * generated images. Reopened projects continue from there; a new photo of the same product is analysed with the
 * earlier analysis as context; an earlier project's scene can be reused for the same kind of product.
 */
import { Router } from "express";
import { z } from "zod";
import { all, get, run } from "../../db/index.js";
import { AppError, badRequest, notConfigured, notFound } from "../../lib/errors.js";
import { newId, nowIso, safeJson } from "../../lib/util.js";
import { param, parseBody } from "../../lib/validate.js";
import { currentUser, requireAuth, requireVerified } from "../../middleware/auth.js";
import { serviceLimiter } from "../../middleware/rateLimit.js";
import { getOwnedUpload, readUpload } from "../../services/storage.js";
import { features } from "../../config.js";
import { completeJson, LANGUAGE_NAME } from "../../services/llm.js";
import { assertWithinLimit, recordAiRequest } from "../../services/plans.js";
import { createGeneration, getGeneration } from "../studio/service.js";

export const scenesRouter = Router();
scenesRouter.use(requireAuth);

// ---------------------------------------------------------------- choices
export const PRESENTATIONS = ["worn", "held", "displayed", "placed", "flat_lay"] as const;
export const MODELS = ["none", "adult_woman", "adult_man", "child", "hands"] as const;
export const SEASONS = ["winter", "spring", "summer", "autumn", "all", "neutral"] as const;
export const AUDIENCES = ["women", "men", "unisex", "kids", "baby", "pets", "general"] as const;
const LOCAL_KEYS = ["productName", "category", "style", "intendedUse", "environment", "modelDescription", "lighting", "camera", "reasoning", "notVisible"] as const;
const RATIOS = { "1:1": "square", "2:3": "portrait", "3:2": "landscape" } as const;
const COUNTS = [1, 2, 4] as const;

type Presentation = (typeof PRESENTATIONS)[number];
type ModelKind = (typeof MODELS)[number];
type Season = (typeof SEASONS)[number];

export type Analysis = {
  productName: string; category: string; subcategory: string; productType: string;
  colors: string[]; shape: string; materials: string[]; texture: string; style: string;
  visibleDetails: string[]; intendedUse: string; audience: (typeof AUDIENCES)[number];
  season: Exclude<Season, "neutral"> | "uncertain"; seasonConfidence: "high" | "medium" | "low";
  notVisible: string; photoHasPerson: boolean;
  scene: SceneConfig; reasoning: string;
  /** The same summary in the user's language, only for showing (the English fields drive the image prompt). */
  local: Partial<Record<(typeof LOCAL_KEYS)[number], string>>;
};

export type SceneConfig = {
  presentation: Presentation; model: ModelKind; modelDescription: string; pose: string;
  season: Season; environment: string; background: string; accessories: string[];
  lighting: string; camera: string; composition: string; mood: string;
};

export type Config = SceneConfig & { auto: boolean; custom: string; quality: "low" | "medium" | "high"; ratio: keyof typeof RATIOS };

const str = (v: unknown, max = 200) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");
const list = (v: unknown, n = 8, max = 80) => (Array.isArray(v) ? v.map((x) => str(x, max)).filter(Boolean).slice(0, n) : []);
function oneOf<T extends string>(v: unknown, options: readonly T[], fallback: T): T {
  const s = typeof v === "string" ? v.trim().toLowerCase().replace(/[\s-]+/g, "_") : "";
  return (options as readonly string[]).includes(s) ? (s as T) : fallback;
}

/** Makes the model's answer safe and complete (enums checked, texts trimmed, sensible defaults). */
export function cleanAnalysis(raw: Record<string, unknown>): Analysis {
  const sc = (raw.scene ?? {}) as Record<string, unknown>;
  const audience = oneOf(raw.audience, AUDIENCES, "general");
  const season = oneOf(raw.season, [...SEASONS.filter((x) => x !== "neutral"), "uncertain"] as const, "uncertain");
  const confidence = oneOf(raw.seasonConfidence, ["high", "medium", "low"] as const, "low");
  let model = oneOf(sc.model, MODELS, "none");
  // A child model only for children's products; adults never for baby products.
  if (model === "child" && audience !== "kids" && audience !== "baby") model = "none";
  let presentation = oneOf(sc.presentation, PRESENTATIONS, "displayed");
  if ((presentation === "worn" || presentation === "held") && model === "none") presentation = "displayed";
  return {
    productName: str(raw.productName, 120) || "Product",
    category: str(raw.category, 60) || "Other",
    subcategory: str(raw.subcategory, 60),
    productType: str(raw.productType, 80),
    colors: list(raw.colors, 6, 40),
    shape: str(raw.shape, 120),
    materials: list(raw.materials, 6, 40),
    texture: str(raw.texture, 120),
    style: str(raw.style, 120),
    visibleDetails: list(raw.visibleDetails, 8, 120),
    intendedUse: str(raw.intendedUse, 160),
    audience,
    season,
    seasonConfidence: confidence,
    notVisible: str(raw.notVisible, 240),
    photoHasPerson: raw.photoHasPerson === true,
    reasoning: str(raw.reasoning, 400),
    local: Object.fromEntries(LOCAL_KEYS.map((k) => [k, str(((raw.local ?? {}) as Record<string, unknown>)[k], k === "reasoning" || k === "notVisible" ? 400 : 200)]).filter(([, v]) => v)),
    scene: {
      presentation, model,
      modelDescription: model === "none" ? "" : str(sc.modelDescription, 200),
      pose: model === "none" ? "" : str(sc.pose, 160),
      // An uncertain season is not invented: the scene stays neutral until the user picks one.
      season: season === "uncertain" || confidence === "low" ? "neutral" : season,
      environment: str(sc.environment, 200),
      background: str(sc.background, 160),
      accessories: list(sc.accessories, 6, 60),
      lighting: str(sc.lighting, 120),
      camera: str(sc.camera, 120),
      composition: str(sc.composition, 160),
      mood: str(sc.mood, 80),
    },
  };
}

const ANALYSIS_SYSTEM = `You are a senior commercial product photographer and art director for an e-commerce studio.
Look at the product photo and describe the PRODUCT being sold (not the person or the background in the photo).
Be factual: only describe what you can see. Do not invent brand names, materials or features you cannot see.
Then decide the best advertising scene for this specific product:
- Decide yourself whether a human model helps. Clothing, shoes, bags, jewellery and watches usually look best worn or held; perfume, electronics, furniture, food, cosmetics, tools and home goods usually look best without a person (placed in a fitting environment or premium studio set). Never add a person just because.
- If the product is for children ("audience": "kids"), a child model ("child") may be used, always fully and modestly dressed in a natural catalogue pose; otherwise models are adults. Never use a child model for adult products.
- Choose the season from the product itself (winter boots → winter, sandals → summer). If you are not sure, use "uncertain" and a low confidence; do not guess.
- Props and accessories must complement the product and never hide it. Keep them few.
- The product must stay the main, clearly visible subject.
Return JSON only, in English:
{"productName": "short generic name, e.g. Kids dinosaur print T-shirt", "category": "e.g. Clothing", "subcategory": "e.g. T-shirts", "productType": "",
 "colors": [""], "shape": "", "materials": ["only if visible or obvious"], "texture": "", "style": "",
 "visibleDetails": ["prints, logos, text, buttons, seams… exactly as seen"], "intendedUse": "",
 "audience": "women|men|unisex|kids|baby|pets|general", "season": "winter|spring|summer|autumn|all|uncertain", "seasonConfidence": "high|medium|low",
 "notVisible": "parts of the product the photo does not show (e.g. the back)", "photoHasPerson": true|false,
 "scene": {"presentation": "worn|held|displayed|placed|flat_lay", "model": "none|adult_woman|adult_man|child|hands",
   "modelDescription": "type of model and styling, or empty", "pose": "", "environment": "where the photo is taken", "background": "",
   "accessories": ["props / complementary items"], "lighting": "", "camera": "camera angle and lens", "composition": "", "mood": ""},
 "reasoning": "one or two sentences: why this scene suits the product"}`;

/** Stage 1: the vision model analyses the product photo. `previous`: an earlier analysis of the same product. */
export async function analyzeProduct(userId: string, uploadId: string, previous?: Analysis | null): Promise<Analysis> {
  if (!features.llm) throw notConfigured("llm", "AI image analysis is not connected on this server. An administrator must set OPENAI_API_KEY.");
  await assertWithinLimit(userId, "ai");
  const up = await getOwnedUpload(userId, uploadId);
  const lang = (await get<{ language: string }>("SELECT language FROM user_settings WHERE user_id = ?", userId))?.language ?? "en";
  const local = lang === "en" ? "" : `\nAlso add "local": {${LOCAL_KEYS.map((k) => `"${k}": ""`).join(", ")}} — the same values written in ${LANGUAGE_NAME[lang] ?? "English"} for the seller to read.`;
  const raw = await completeJson<Record<string, unknown>>({
    system: ANALYSIS_SYSTEM + local,
    prefer: "openai",
    messages: [{
      role: "user",
      content: previous
        ? `This is another photo of the same product analysed before. Earlier analysis: ${JSON.stringify({ ...previous, scene: undefined, local: undefined })}. Update it with what this photo shows (keep what is still true) and suggest the scene.`
        : "Analyse this product photo and suggest the best advertising scene.",
      images: [{ mime: up.mime, data: await readUpload(up) }],
    }],
    maxTokens: 2500,
  });
  const a = cleanAnalysis(raw);
  await recordAiRequest(userId, "scene_analysis");
  return a;
}

const MODEL_TEXT: Record<ModelKind, string> = {
  none: "No person in the image.",
  adult_woman: "An adult female model",
  adult_man: "An adult male model",
  child: "A child model of a suitable age for the product, fully and modestly dressed, natural and happy catalogue pose (family-friendly commercial photo)",
  hands: "Only a person's hands (no face), naturally holding or using the product",
};
const PRESENTATION_TEXT: Record<Presentation, string> = {
  worn: "The model is wearing the product, which is the main subject.",
  held: "The model is holding or carrying the product so it is fully visible.",
  displayed: "The product is displayed on its own as a premium product shot.",
  placed: "The product is placed naturally in a real environment where it is used.",
  flat_lay: "A styled flat lay from above, the product in the centre.",
};
const SEASON_TEXT: Record<Season, string> = {
  winter: "Winter atmosphere (cold, cosy; snow only where it fits).",
  spring: "Fresh spring atmosphere (soft light, fresh greenery, blossoms where fitting).",
  summer: "Bright summer atmosphere (sunlight, warm and airy).",
  autumn: "Warm autumn atmosphere (golden light, autumn colours).",
  all: "Season-neutral setting.",
  neutral: "Season-neutral setting (no seasonal elements).",
};

/** Stage 2 prompt: the scene for the image model, with strict product-identity rules. */
export function buildScenePrompt(a: Analysis, c: Config, variant = 0) {
  const product = [a.productName, a.productType && `(${a.productType})`].filter(Boolean).join(" ");
  const details = [
    a.colors.length ? `colours: ${a.colors.join(", ")}` : "",
    a.materials.length ? `materials: ${a.materials.join(", ")}` : "",
    a.shape ? `shape: ${a.shape}` : "",
    a.visibleDetails.length ? `details: ${a.visibleDetails.join("; ")}` : "",
  ].filter(Boolean).join("; ");
  const person = c.model === "none" ? MODEL_TEXT.none : `${MODEL_TEXT[c.model]}${c.modelDescription ? `: ${c.modelDescription}` : ""}.${c.pose ? ` Pose: ${c.pose}.` : ""} Create a new, fictional person — never copy any person who appears in the reference photo; use the reference only for the product. Realistic proportions and natural skin.`;
  return [
    `Professional commercial advertising photograph of the product in the reference image: ${product}${details ? ` — ${details}` : ""}.`,
    "THE PRODUCT MUST STAY EXACTLY THE SAME as in the reference image: the same shape, proportions, colours, print and pattern, logos, text, labels, stitching and every visible detail. Do not redesign, simplify, recolour or replace it with a similar item, and do not add features, pockets, buttons or text it does not have.",
    a.notVisible ? `The reference does not show: ${a.notVisible}. Keep those parts simple and consistent with the visible design; do not invent decorations.` : "",
    PRESENTATION_TEXT[c.presentation],
    person,
    SEASON_TEXT[c.season],
    c.environment ? `Setting: ${c.environment}.` : "",
    c.background ? `Background: ${c.background}.` : "",
    c.accessories.length ? `Props and styling (few, complementary, never covering the product): ${c.accessories.join(", ")}.` : "No extra props.",
    c.lighting ? `Lighting: ${c.lighting}.` : "Soft, natural commercial lighting.",
    c.camera ? `Camera: ${c.camera}.` : "",
    c.composition ? `Composition: ${c.composition}.` : "",
    c.mood ? `Mood: ${c.mood}.` : "",
    c.custom ? `Seller's instructions: ${c.custom}.` : "",
    "The product is the main subject: in sharp focus, fully visible, well lit. Realistic materials, light and shadows; high-end e-commerce photo quality. No text, captions, watermarks or borders added to the image. Logos and labels must not be distorted.",
    variant > 0 ? `Variation ${variant + 1}: a different pose or composition, the same scene and product.` : "",
  ].filter(Boolean).join("\n");
}

function defaultConfig(a: Analysis | null): Config {
  const scene: SceneConfig = a?.scene ?? { presentation: "displayed", model: "none", modelDescription: "", pose: "", season: "neutral", environment: "", background: "", accessories: [], lighting: "", camera: "", composition: "", mood: "" };
  return { ...scene, auto: true, custom: "", quality: "medium", ratio: "1:1" };
}

const configSchema = z.object({
  auto: z.boolean(),
  presentation: z.enum(PRESENTATIONS),
  model: z.enum(MODELS),
  modelDescription: z.string().trim().max(200).default(""),
  pose: z.string().trim().max(160).default(""),
  season: z.enum(SEASONS),
  environment: z.string().trim().max(200).default(""),
  background: z.string().trim().max(160).default(""),
  accessories: z.array(z.string().trim().min(1).max(60)).max(6).default([]),
  lighting: z.string().trim().max(120).default(""),
  camera: z.string().trim().max(120).default(""),
  composition: z.string().trim().max(160).default(""),
  mood: z.string().trim().max(80).default(""),
  custom: z.string().trim().max(400).default(""),
  quality: z.enum(["low", "medium", "high"]).default("medium"),
  ratio: z.enum(Object.keys(RATIOS) as [keyof typeof RATIOS, ...(keyof typeof RATIOS)[]]).default("1:1"),
});

/** Auto mode follows the AI's scene (the user's quality, ratio and own instructions are kept). */
function effective(a: Analysis | null, c: Config): Config {
  return c.auto && a ? { ...c, ...a.scene, auto: true } : c;
}

// ---------------------------------------------------------------- storage
type ProjectRow = { id: string; user_id: string; name: string; upload_id: string; product_key: string; analysis_json: string | null; config_json: string; settings_json: string; created_at: string; updated_at: string };
type ItemRow = { id: string; project_id: string; user_id: string; generation_id: string; config_json: string; prompt: string; created_at: string };

/** "kids dinosaur print t-shirt|clothing" — used to find earlier projects of the same kind of product. */
const productKey = (a: Analysis) => `${a.productName.toLowerCase().replace(/[^\p{L}\p{N} ]+/gu, " ").replace(/\s+/g, " ").trim()}|${a.category.toLowerCase()}`;
function similarity(a: string, b: string) {
  const [na, ca] = a.split("|"), [nb, cb] = b.split("|");
  if (!na || !nb || ca !== cb) return 0;
  const A = new Set(na.split(" ")), B = new Set(nb.split(" "));
  const inter = [...A].filter((x) => B.has(x)).length;
  return inter / new Set([...A, ...B]).size;
}

async function ownedProject(userId: string, id: string) {
  const p = await get<ProjectRow>("SELECT * FROM scene_projects WHERE id = ? AND user_id = ?", id, userId);
  if (!p) throw notFound("Project not found");
  return p;
}

async function serializeItem(userId: string, i: ItemRow) {
  let gen: { status: string; resultUrl: string | null; resultUploadId: string | null; error: string | null } = { status: "failed", resultUrl: null, resultUploadId: null, error: "The image was deleted" };
  try {
    const g = await getGeneration(userId, i.generation_id);
    gen = { status: g.status, resultUrl: g.resultUrl, resultUploadId: g.resultUploadId, error: g.error };
  } catch { /* removed from the history */ }
  return { id: i.id, generationId: i.generation_id, config: safeJson<Config | null>(i.config_json, null), prompt: i.prompt, createdAt: i.created_at, ...gen };
}

/** An earlier project of the same kind of product, whose scene can be reused. */
async function findSimilar(userId: string, p: ProjectRow) {
  if (!p.product_key) return null;
  const rows = await all<ProjectRow>("SELECT * FROM scene_projects WHERE user_id = ? AND id != ? AND product_key != '' ORDER BY updated_at DESC LIMIT 50", userId, p.id);
  let best: ProjectRow | null = null, score = 0;
  for (const r of rows) { const s = similarity(p.product_key, r.product_key); if (s > score) { score = s; best = r; } }
  if (!best || score < 0.5) return null;
  return { id: best.id, name: best.name, originalUrl: `/api/files/${best.upload_id}`, config: safeJson<Config>(best.config_json, defaultConfig(null)) };
}

async function serializeProject(userId: string, p: ProjectRow, full = true) {
  const analysis = safeJson<Analysis | null>(p.analysis_json ?? "null", null);
  const config = { ...defaultConfig(analysis), ...safeJson<Partial<Config>>(p.config_json, {}) };
  const settings = safeJson<Record<string, unknown>>(p.settings_json, {});
  const items = full ? await all<ItemRow>("SELECT * FROM scene_items WHERE project_id = ? AND user_id = ? ORDER BY created_at, rowid", p.id, userId) : [];
  const count = full ? items.length : ((await get<{ n: number }>("SELECT COUNT(*) AS n FROM scene_items WHERE project_id = ?", p.id))?.n ?? 0);
  return {
    id: p.id, name: p.name, uploadId: p.upload_id, originalUrl: `/api/files/${p.upload_id}`,
    analysis, config, effectiveConfig: effective(analysis, config),
    analysisError: typeof settings.analysisError === "string" ? settings.analysisError : null,
    photos: Array.isArray(settings.photos) ? (settings.photos as string[]).map((id) => ({ uploadId: id, url: `/api/files/${id}` })) : [],
    cardGroups: Array.isArray(settings.cardGroups) ? settings.cardGroups : [],
    imageCount: count, createdAt: p.created_at, updatedAt: p.updated_at,
    items: full ? await Promise.all(items.map((i) => serializeItem(userId, i))) : undefined,
    similar: full ? await findSimilar(userId, p) : undefined,
  };
}

/** Runs the analysis and stores it; on failure the project keeps the error so the user can try again. */
async function runAnalysis(userId: string, p: ProjectRow, uploadId: string, previous: Analysis | null) {
  const settings = safeJson<Record<string, unknown>>(p.settings_json, {});
  try {
    const a = await analyzeProduct(userId, uploadId, previous);
    const old = safeJson<Partial<Config>>(p.config_json, {});
    // Auto mode takes the new scene; manual settings the user made are kept.
    const config: Config = old.auto === false ? { ...defaultConfig(a), ...old } as Config : { ...defaultConfig(a), custom: old.custom ?? "", quality: old.quality ?? "medium", ratio: old.ratio ?? "1:1" };
    delete settings.analysisError;
    // The project is named in the user's language (the English name drives the prompt and the product match).
    const name = p.analysis_json ? p.name : (a.local.productName || a.productName);
    await run("UPDATE scene_projects SET name = ?, analysis_json = ?, config_json = ?, product_key = ?, settings_json = ?, updated_at = ? WHERE id = ?",
      name, JSON.stringify(a), JSON.stringify(config), productKey(a), JSON.stringify(settings), nowIso(), p.id);
    if (name !== p.name) await run("UPDATE projects SET title = ? WHERE user_id = ? AND type = 'scene_project' AND ref_id = ?", `Scene — ${name}`, userId, p.id);
  } catch (err) {
    // Not configured / plan limit: the caller shows it. Other failures are stored for a retry.
    if (err instanceof AppError && (err.code === "LIMIT_REACHED" || err.code === "SERVICE_NOT_CONFIGURED")) throw err;
    settings.analysisError = err instanceof Error ? err.message : "The AI could not analyse the photo.";
    await run("UPDATE scene_projects SET settings_json = ?, updated_at = ? WHERE id = ?", JSON.stringify(settings), nowIso(), p.id);
  }
}

// ---------------------------------------------------------------- API
scenesRouter.get("/options", (_req, res) => {
  res.json({
    imageAi: features.imageGeneration, visionAi: features.llm,
    presentations: PRESENTATIONS, models: MODELS, seasons: SEASONS, counts: COUNTS, ratios: Object.keys(RATIOS), qualities: ["low", "medium", "high"],
  });
});

scenesRouter.get("/projects", async (req, res) => {
  const user = currentUser(req);
  const rows = await all<ProjectRow>("SELECT * FROM scene_projects WHERE user_id = ? ORDER BY updated_at DESC LIMIT 100", user.id);
  res.json({ items: await Promise.all(rows.map((p) => serializeProject(user.id, p, false))) });
});

/** Step 1 + 2: a new project from an uploaded photo; the AI analyses it right away. */
scenesRouter.post("/projects", requireVerified, serviceLimiter, async (req, res) => {
  const user = currentUser(req);
  const b = parseBody(req, z.object({ uploadId: z.uuid() }));
  const up = await getOwnedUpload(user.id, b.uploadId);
  if (up.kind !== "product") throw badRequest("Choose an uploaded product image.");
  if (!features.llm) throw notConfigured("llm", "AI image analysis is not connected on this server. An administrator must set OPENAI_API_KEY.");
  await assertWithinLimit(user.id, "ai"); // checked before anything is stored
  const id = newId(), now = nowIso();
  const name = (up.original_name ?? "").replace(/\.[a-z0-9]+$/i, "").replace(/[-_]+/g, " ").trim().slice(0, 120) || "Product";
  await run("INSERT INTO scene_projects (id,user_id,name,upload_id,config_json,settings_json,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?)",
    id, user.id, name, up.id, "{}", JSON.stringify({ photos: [up.id] }), now, now);
  await run("INSERT OR IGNORE INTO projects (id,user_id,type,ref_id,title,created_at,updated_at) VALUES (?,?,?,?,?,?,?)", newId(), user.id, "scene_project", id, `Scene — ${name}`, now, now);
  try {
    await runAnalysis(user.id, await ownedProject(user.id, id), up.id, null);
  } catch (err) {
    // the plan limit was reached between the check and the call: nothing useful was made
    await run("DELETE FROM scene_projects WHERE id = ?", id);
    await run("DELETE FROM projects WHERE user_id = ? AND type = 'scene_project' AND ref_id = ?", user.id, id);
    throw err;
  }
  res.status(201).json({ project: await serializeProject(user.id, await ownedProject(user.id, id)) });
});

scenesRouter.get("/projects/:id", async (req, res) => {
  const user = currentUser(req);
  res.json({ project: await serializeProject(user.id, await ownedProject(user.id, param(req, "id"))) });
});

/** Analyse again (after an error, or to get a fresh suggestion). */
scenesRouter.post("/projects/:id/analyze", requireVerified, serviceLimiter, async (req, res) => {
  const user = currentUser(req);
  const p = await ownedProject(user.id, param(req, "id"));
  await runAnalysis(user.id, p, p.upload_id, null);
  res.json({ project: await serializeProject(user.id, await ownedProject(user.id, p.id)) });
});

/** Another photo of the same product: analysed with the earlier analysis as context; new images use it. */
scenesRouter.post("/projects/:id/photo", requireVerified, serviceLimiter, async (req, res) => {
  const user = currentUser(req);
  const p = await ownedProject(user.id, param(req, "id"));
  const b = parseBody(req, z.object({ uploadId: z.uuid() }));
  const up = await getOwnedUpload(user.id, b.uploadId);
  if (up.kind !== "product") throw badRequest("Choose an uploaded product image.");
  const settings = safeJson<Record<string, unknown>>(p.settings_json, {});
  const photos = [...new Set([...(Array.isArray(settings.photos) ? settings.photos as string[] : [p.upload_id]), up.id])].slice(-10);
  await run("UPDATE scene_projects SET upload_id = ?, settings_json = ? WHERE id = ?", up.id, JSON.stringify({ ...settings, photos }), p.id);
  await runAnalysis(user.id, await ownedProject(user.id, p.id), up.id, safeJson<Analysis | null>(p.analysis_json ?? "null", null));
  res.json({ project: await serializeProject(user.id, await ownedProject(user.id, p.id)) });
});

scenesRouter.patch("/projects/:id", async (req, res) => {
  const user = currentUser(req);
  const p = await ownedProject(user.id, param(req, "id"));
  const b = parseBody(req, z.object({
    name: z.string().trim().min(1).max(120).optional(),
    config: configSchema.optional(),
    cardGroups: z.array(z.uuid()).max(50).optional(),
    /** Use the main photo again from the earlier photos of this project. */
    uploadId: z.uuid().optional(),
  }));
  const settings = safeJson<Record<string, unknown>>(p.settings_json, {});
  if (b.cardGroups) settings.cardGroups = [...new Set(b.cardGroups)];
  let upload = p.upload_id;
  if (b.uploadId) {
    if (!(Array.isArray(settings.photos) && (settings.photos as string[]).includes(b.uploadId))) throw badRequest("This photo is not part of the project.");
    upload = (await getOwnedUpload(user.id, b.uploadId)).id;
  }
  await run("UPDATE scene_projects SET name = ?, config_json = ?, settings_json = ?, upload_id = ?, updated_at = ? WHERE id = ?",
    b.name ?? p.name, b.config ? JSON.stringify(b.config) : p.config_json, JSON.stringify(settings), upload, nowIso(), p.id);
  if (b.name) await run("UPDATE projects SET title = ? WHERE user_id = ? AND type = 'scene_project' AND ref_id = ?", `Scene — ${b.name}`, user.id, p.id);
  res.json({ project: await serializeProject(user.id, await ownedProject(user.id, p.id)) });
});

/** Reuse the scene settings of an earlier project (same kind of product). */
scenesRouter.post("/projects/:id/apply-from", async (req, res) => {
  const user = currentUser(req);
  const p = await ownedProject(user.id, param(req, "id"));
  const b = parseBody(req, z.object({ projectId: z.uuid() }));
  const src = await ownedProject(user.id, b.projectId);
  const c = { ...defaultConfig(null), ...safeJson<Partial<Config>>(src.config_json, {}) };
  const srcAnalysis = safeJson<Analysis | null>(src.analysis_json ?? "null", null);
  // The earlier scene is copied as manual settings, so it is not replaced by this product's own suggestion.
  const copied: Config = { ...effective(srcAnalysis, c), auto: false };
  await run("UPDATE scene_projects SET config_json = ?, updated_at = ? WHERE id = ?", JSON.stringify(copied), nowIso(), p.id);
  res.json({ project: await serializeProject(user.id, await ownedProject(user.id, p.id)) });
});

scenesRouter.delete("/projects/:id", async (req, res) => {
  const user = currentUser(req);
  const p = await ownedProject(user.id, param(req, "id"));
  await run("DELETE FROM scene_items WHERE project_id = ? AND user_id = ?", p.id, user.id);
  await run("DELETE FROM scene_projects WHERE id = ?", p.id);
  await run("DELETE FROM projects WHERE user_id = ? AND type = 'scene_project' AND ref_id = ?", user.id, p.id);
  res.json({ ok: true });
});

async function startScene(userId: string, p: ProjectRow, a: Analysis, c: Config, variant: number) {
  const prompt = buildScenePrompt(a, c, variant);
  const g = await createGeneration(userId, {
    uploadId: p.upload_id, productName: a.productName, category: "Other", style: "auto", background: "auto",
    settings: { size: RATIOS[c.ratio], quality: c.quality, lighting: "soft", instructions: `Smart scene · ${c.presentation} · ${c.season}`, customPrompt: prompt },
  });
  const row: ItemRow = { id: newId(), project_id: p.id, user_id: userId, generation_id: g.id as string, config_json: JSON.stringify(c), prompt, created_at: nowIso() };
  await run("INSERT INTO scene_items (id,project_id,user_id,generation_id,config_json,prompt,created_at) VALUES (?,?,?,?,?,?,?)",
    row.id, row.project_id, row.user_id, row.generation_id, row.config_json, row.prompt, row.created_at);
  return row;
}

function analysisOf(p: ProjectRow) {
  const a = safeJson<Analysis | null>(p.analysis_json ?? "null", null);
  if (!a) throw badRequest("The product has not been analysed yet. Press Analyse again.");
  return a;
}

/** Step 4: generate 1, 2 or 4 photos with the scene (the settings sent are saved first). */
scenesRouter.post("/projects/:id/generate", requireVerified, serviceLimiter, async (req, res) => {
  const user = currentUser(req);
  const p = await ownedProject(user.id, param(req, "id"));
  const b = parseBody(req, z.object({
    count: z.number().int().refine((n) => (COUNTS as readonly number[]).includes(n), "Choose 1, 2 or 4 photos").default(1),
    config: configSchema.optional(),
  }));
  const a = analysisOf(p);
  if (b.config) await run("UPDATE scene_projects SET config_json = ? WHERE id = ?", JSON.stringify(b.config), p.id);
  const c = effective(a, { ...defaultConfig(a), ...(b.config ?? safeJson<Partial<Config>>(p.config_json, {})) });
  const base = (await get<{ n: number }>("SELECT COUNT(*) AS n FROM scene_items WHERE project_id = ?", p.id))?.n ?? 0;
  const created: ItemRow[] = [];
  let limitMessage: string | null = null, limitResetsAt: string | null = null;
  for (let i = 0; i < b.count; i++) {
    try {
      created.push(await startScene(user.id, p, a, c, base + i));
    } catch (err) {
      if (err instanceof Error && "status" in err && (err as { status: number }).status === 429 && created.length) {
        limitMessage = err.message;
        const d = (err as { details?: { resetsAt?: unknown } }).details;
        limitResetsAt = typeof d?.resetsAt === "string" ? d.resetsAt : null;
        break;
      }
      throw err;
    }
  }
  await run("UPDATE scene_projects SET updated_at = ? WHERE id = ?", nowIso(), p.id);
  res.status(202).json({ items: await Promise.all(created.map((i) => serializeItem(user.id, i))), limitMessage, limitResetsAt });
});

async function ownedItem(userId: string, id: string) {
  const i = await get<ItemRow>("SELECT * FROM scene_items WHERE id = ? AND user_id = ?", id, userId);
  if (!i) throw notFound("Image not found");
  return i;
}

/** The same scene again: "regenerate" replaces the picture, "variation" adds a new one. */
async function again(userId: string, itemId: string, replace: boolean) {
  const i = await ownedItem(userId, itemId);
  const p = await ownedProject(userId, i.project_id);
  const a = analysisOf(p);
  const c = { ...defaultConfig(a), ...safeJson<Partial<Config>>(i.config_json, {}) };
  const n = (await get<{ n: number }>("SELECT COUNT(*) AS n FROM scene_items WHERE project_id = ?", p.id))?.n ?? 0;
  const row = await startScene(userId, p, a, c, n);
  await run("UPDATE scene_projects SET updated_at = ? WHERE id = ?", nowIso(), p.id);
  if (!replace) return serializeItem(userId, row);
  await run("UPDATE scene_items SET generation_id = ?, prompt = ? WHERE id = ?", row.generation_id, row.prompt, i.id);
  await run("DELETE FROM scene_items WHERE id = ?", row.id);
  return serializeItem(userId, await ownedItem(userId, i.id));
}
scenesRouter.post("/items/:id/regenerate", requireVerified, serviceLimiter, async (req, res) => {
  res.status(202).json({ item: await again(currentUser(req).id, param(req, "id"), true) });
});
scenesRouter.post("/items/:id/variation", requireVerified, serviceLimiter, async (req, res) => {
  res.status(202).json({ item: await again(currentUser(req).id, param(req, "id"), false) });
});

scenesRouter.delete("/items/:id", async (req, res) => {
  const user = currentUser(req);
  const i = await ownedItem(user.id, param(req, "id"));
  await run("DELETE FROM scene_items WHERE id = ?", i.id);
  res.json({ ok: true });
});

/** For My Projects. */
export async function sceneProjectSummary(userId: string, id: string) {
  const p = await ownedProject(userId, id);
  const rows = await all<ItemRow>("SELECT * FROM scene_items WHERE project_id = ? AND user_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 12", p.id, userId);
  let thumb: string | null = null;
  for (const r of rows) { const it = await serializeItem(userId, r); if (it.resultUrl) { thumb = it.resultUrl; break; } }
  const n = (await get<{ n: number }>("SELECT COUNT(*) AS n FROM scene_items WHERE project_id = ?", p.id))?.n ?? 0;
  return { name: p.name, thumbnailUrl: thumb ?? `/api/files/${p.upload_id}`, imageCount: n };
}
