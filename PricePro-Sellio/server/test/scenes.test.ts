import "./env.js";
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { config, features } from "../src/config.js";
import { setLlmFetchForTests } from "../src/services/llm.js";
import { buildScenePrompt, cleanAnalysis } from "../src/modules/scenes/routes.js";
import { closeServer, fileForm, makePng, newUser, type Client } from "./helpers.js";

const openai = (obj: unknown) => new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(obj) } }] }), { status: 200, headers: { "content-type": "application/json" } });
const c = config as { OPENAI_API_KEY?: string };
after(() => { c.OPENAI_API_KEY = undefined; features.llm = false; setLlmFetchForTests(null); closeServer(); });

const TSHIRT = {
  productName: "Kids dinosaur print T-shirt", category: "Clothing", subcategory: "T-shirts", productType: "short-sleeve T-shirt",
  colors: ["mint", "navy"], shape: "regular fit", materials: ["cotton jersey"], texture: "soft knit", style: "playful casual",
  visibleDetails: ["navy line-art dinosaurs and ROAR! text all over", "navy crew-neck trim"], intendedUse: "everyday wear",
  audience: "kids", season: "summer", seasonConfidence: "high", notVisible: "the back is only partly visible", photoHasPerson: true,
  scene: { presentation: "worn", model: "child", modelDescription: "a cheerful child", pose: "walking, hands in pockets", environment: "sunny park", background: "soft green bokeh",
    accessories: ["black shorts", "white sneakers"], lighting: "bright natural daylight", camera: "eye level, 50 mm", composition: "full body, centred", mood: "joyful" },
  reasoning: "A summer T-shirt for children looks best worn outdoors in sunlight.",
};

test("analysis is cleaned: enums checked, uncertain season stays neutral, no child model for adult products", () => {
  const a = cleanAnalysis({ ...TSHIRT, season: "Summer", scene: { ...TSHIRT.scene, model: "adult man" } });
  assert.equal(a.season, "summer");
  assert.equal(a.scene.model, "adult_man");
  assert.equal(a.scene.season, "summer");
  const u = cleanAnalysis({ productName: "Mug", season: "uncertain", seasonConfidence: "low", scene: { presentation: "worn", model: "none" } });
  assert.equal(u.scene.season, "neutral", "the season is not invented");
  assert.equal(u.scene.presentation, "displayed", "nothing is worn without a model");
  assert.deepEqual(cleanAnalysis({ ...TSHIRT, local: { productName: "Bolalar futbolkasi", bad: "x" } }).local, { productName: "Bolalar futbolkasi" });
  const adult = cleanAnalysis({ productName: "Perfume", audience: "women", scene: { model: "child", presentation: "held" } });
  assert.equal(adult.scene.model, "none");
  const p = buildScenePrompt(cleanAnalysis(TSHIRT), { ...cleanAnalysis(TSHIRT).scene, auto: true, custom: "add a kite", quality: "medium", ratio: "2:3" }, 1);
  assert.match(p, /THE PRODUCT MUST STAY EXACTLY THE SAME/);
  assert.match(p, /ROAR! text/);
  assert.match(p, /never copy any person who appears in the reference photo/);
  assert.match(p, /Bright summer atmosphere/);
  assert.match(p, /add a kite/);
  assert.match(p, /Variation 2/);
});

async function upload(client: Client, name = "futbolka.png") {
  const r = await client.req("POST", "/api/studio/uploads", undefined, { form: fileForm("file", makePng(400, 400), name, "image/png") });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  return r.data.upload.id as string;
}
async function settle(client: Client, id: string) {
  for (let i = 0; i < 80; i++) {
    const p = (await client.get(`/api/scenes/projects/${id}`)).data.project;
    if (p.items.every((x: { status: string }) => ["succeeded", "failed"].includes(x.status))) return p;
    await new Promise((ok) => setTimeout(ok, 50));
  }
  throw new Error("generations did not finish");
}

test("API: smart scene — analyse with OpenAI vision, scene memory, generate, variations, reuse, My Projects, limits", async () => {
  const { setImageProviderForTests } = await import("../src/modules/studio/provider.js");
  const prompts: string[] = [];
  setImageProviderForTests({ name: "test", model: "m", edit: async (r: { prompt: string }) => { prompts.push(r.prompt); return makePng(300, 300); } } as never);
  const sent: { url: string; body: Record<string, unknown> }[] = [];
  let answer: unknown = TSHIRT;
  setLlmFetchForTests((async (url: string, init: { body: string }) => { sent.push({ url, body: JSON.parse(init.body) }); return openai(answer); }) as never);
  try {
    const { client } = await newUser();
    // not configured: a clear error, nothing stored
    features.llm = false;
    const nc = await client.post("/api/scenes/projects", { uploadId: await upload(client) });
    assert.equal(nc.status, 503);
    assert.equal((await client.get("/api/scenes/projects")).data.items.length, 0);
    c.OPENAI_API_KEY = "o-key"; features.llm = true;

    // Step 1–2: upload → the AI analyses the photo (OpenAI with the image)
    const up = await upload(client);
    const cr = await client.post("/api/scenes/projects", { uploadId: up });
    assert.equal(cr.status, 201, JSON.stringify(cr.data));
    const p = cr.data.project;
    assert.match(sent[0].url, /chat\/completions/, "OpenAI is used for the analysis");
    const msg = (sent[0].body.messages as { content: unknown }[])[1].content as { type: string; image_url?: { url: string } }[];
    assert.ok(msg.some((x) => x.type === "image_url" && x.image_url!.url.startsWith("data:image/png;base64,")), "the photo is sent");
    assert.equal(p.name, "Kids dinosaur print T-shirt");
    assert.equal(p.analysis.audience, "kids");
    assert.equal(p.analysis.season, "summer");
    assert.equal(p.config.auto, true);
    assert.equal(p.effectiveConfig.model, "child");
    assert.equal((await client.get("/api/subscription")).data.usage.metrics.ai.used, 1, "one AI text request");

    // Step 3: edit the scene (manual), Step 4: generate 2 photos
    const manual = { ...p.config, auto: false, season: "spring", environment: "flower garden", accessories: ["kite"], custom: "smiling", ratio: "2:3", quality: "low" };
    const g = await client.post(`/api/scenes/projects/${p.id}/generate`, { count: 2, config: manual });
    assert.equal(g.status, 202, JSON.stringify(g.data));
    assert.equal(g.data.items.length, 2);
    let s = await settle(client, p.id);
    assert.ok(s.items.every((x: { status: string; resultUrl: string }) => x.status === "succeeded" && x.resultUrl));
    assert.match(prompts[0], /flower garden/);
    assert.match(prompts[0], /spring/i);
    assert.match(prompts[1], /Variation/);
    assert.equal(s.config.environment, "flower garden", "Scene Memory: the settings are saved");
    assert.equal(s.items[0].config.season, "spring");
    assert.equal((await client.get("/api/subscription")).data.usage.metrics.requests.used, 2, "each photo is one AI image");

    // regenerate (replaces) and variation (adds)
    const rg = await client.post(`/api/scenes/items/${s.items[0].id}/regenerate`);
    assert.equal(rg.status, 202, JSON.stringify(rg.data));
    assert.notEqual(rg.data.item.generationId, s.items[0].generationId);
    const vr = await client.post(`/api/scenes/items/${s.items[1].id}/variation`);
    assert.equal(vr.status, 202);
    s = await settle(client, p.id);
    assert.equal(s.items.length, 3);
    assert.equal(s.items[0].id, rg.data.item.id, "a regenerated image keeps its place");

    // reopen: analysis and scene restored
    const re = (await client.get(`/api/scenes/projects/${p.id}`)).data.project;
    assert.equal(re.analysis.productName, "Kids dinosaur print T-shirt");
    assert.equal(re.config.auto, false);
    assert.deepEqual(re.config.accessories, ["kite"]);

    // another photo of the same product: analysed with the earlier analysis as context; manual scene kept
    answer = { ...TSHIRT, visibleDetails: [...TSHIRT.visibleDetails, "back print visible"] };
    const ph = await client.post(`/api/scenes/projects/${p.id}/photo`, { uploadId: await upload(client, "back.png") });
    assert.equal(ph.status, 200, JSON.stringify(ph.data));
    assert.match(JSON.stringify(sent.at(-1)!.body), /another photo of the same product/);
    assert.equal(ph.data.project.photos.length, 2);
    assert.equal(ph.data.project.config.environment, "flower garden");
    assert.ok(ph.data.project.analysis.visibleDetails.includes("back print visible"));

    // a new project of the same kind of product offers the earlier scene; unrelated ones do not
    answer = TSHIRT;
    const second = (await client.post("/api/scenes/projects", { uploadId: await upload(client) })).data.project;
    assert.equal(second.similar?.id, p.id);
    const ap = await client.post(`/api/scenes/projects/${second.id}/apply-from`, { projectId: p.id });
    assert.equal(ap.data.project.config.environment, "flower garden");
    answer = { ...TSHIRT, productName: "Ceramic coffee mug", category: "Kitchen", audience: "general", scene: { presentation: "placed", model: "none", environment: "kitchen table" } };
    const mug = (await client.post("/api/scenes/projects", { uploadId: await upload(client, "mug.png") })).data.project;
    assert.equal(mug.similar, null, "an unrelated product does not get the T-shirt scene");
    assert.equal(mug.effectiveConfig.model, "none");

    // the AI answer cannot be used: the project keeps the error and can be analysed again
    setLlmFetchForTests((async () => new Response(JSON.stringify({ error: { message: "bad image" } }), { status: 400 })) as never);
    const bad = await client.post("/api/scenes/projects", { uploadId: await upload(client) });
    assert.equal(bad.status, 201);
    assert.match(bad.data.project.analysisError, /bad image/);
    assert.equal((await client.post(`/api/scenes/projects/${bad.data.project.id}/generate`, { count: 1 })).status, 400);
    setLlmFetchForTests((async () => openai(TSHIRT)) as never);
    const again = await client.post(`/api/scenes/projects/${bad.data.project.id}/analyze`);
    assert.equal(again.data.project.analysisError, null);
    assert.equal(again.data.project.analysis.productName, "Kids dinosaur print T-shirt");

    // card groups, My Projects, privacy
    const groupId = "11111111-2222-4333-8444-555555555555";
    assert.deepEqual((await client.patch(`/api/scenes/projects/${p.id}`, { cardGroups: [groupId] })).data.project.cardGroups, [groupId]);
    const projects = (await client.get("/api/projects?type=scene_project")).data;
    assert.equal(projects.items.length, 4);
    assert.ok(projects.items.some((x: { refId: string; subtitle: string }) => x.refId === p.id && /3 images/.test(x.subtitle)));
    const other = await newUser();
    assert.equal((await other.client.get(`/api/scenes/projects/${p.id}`)).status, 404);
    assert.equal((await other.client.post(`/api/scenes/items/${s.items[0].id}/regenerate`)).status, 404);

    // plan limit (free: 5 AI images): 4 used (2 + regenerate + variation), 4 asked → 1 starts, the rest is reported
    const lim = await client.post(`/api/scenes/projects/${p.id}/generate`, { count: 4 });
    assert.equal(lim.status, 202, JSON.stringify(lim.data));
    assert.equal(lim.data.items.length, 1);
    assert.ok(lim.data.limitMessage && Date.parse(lim.data.limitResetsAt) > Date.now());
    await settle(client, p.id);
    assert.equal((await client.post(`/api/scenes/projects/${p.id}/generate`, { count: 1 })).status, 429);

    // delete
    assert.equal((await client.del(`/api/scenes/items/${s.items[2].id}`)).status, 200);
    assert.equal((await client.del(`/api/scenes/projects/${p.id}`)).status, 200);
    assert.equal((await client.get(`/api/scenes/projects/${p.id}`)).status, 404);
    assert.equal((await client.get("/api/projects?type=scene_project")).data.items.length, 3);
  } finally {
    setImageProviderForTests(null);
  }
});
