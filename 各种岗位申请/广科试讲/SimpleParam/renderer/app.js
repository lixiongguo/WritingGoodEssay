import { loadObj, findBoundaryLoop } from "./core/obj.js";
import { tutteEmbedding, checkEmbedding } from "./core/tutte.js";
import { View3D } from "./view3d.js";
import { View2D } from "./view2d.js";

const els = {
  select: document.getElementById("model-select"),
  chkSmooth: document.getElementById("chk-smooth"),
  chkBoundary: document.getElementById("chk-boundary"),
  btnRefresh: document.getElementById("btn-refresh"),
  btnRun: document.getElementById("btn-run"),
  stats: document.getElementById("stats"),
  title3d: document.getElementById("title-3d"),
  status: document.getElementById("statusbar"),
  toast: document.getElementById("toast"),
  view3d: document.getElementById("view3d"),
  view2d: document.getElementById("view2d"),
};

const state = {
  models: [],
  current: null, // { name }
  verts: null,
  tris: null,
  boundary: null,
  uv: null,
  stats: null,
  nInterior: 0,
  busy: false,
};

const view3d = new View3D(els.view3d);
const view2d = new View2D(els.view2d);
view3d.setSmooth(els.chkSmooth.checked);
view3d.setBoundaryVisible(els.chkBoundary.checked);

let suppressChange = false;
let toastTimer = null;

function setStatus(message) {
  els.status.textContent = message;
}

function showError(title, message) {
  els.toast.innerHTML = "";
  const strong = document.createElement("strong");
  strong.textContent = title;
  els.toast.appendChild(strong);
  els.toast.appendChild(document.createTextNode(message));
  els.toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(hideToast, 6000);
}

function hideToast() {
  els.toast.hidden = true;
  clearTimeout(toastTimer);
}

/** 与 Python 的 .3e/.2e 格式对齐（指数补足两位，如 6.870e-08）。 */
function fmtExp(x, digits) {
  const s = Number(x).toExponential(digits);
  return s.replace(/e([+-])(\d)$/, "e$10$2");
}

function statsAfterLoad(name, verts, boundary) {
  return (
    `模型：${name}\n` +
    `目录：SimpleParam/models\n` +
    `顶点：${verts.length}（边界 ${boundary.length}）\n` +
    `三角形：${state.tris.length}\n\n` +
    "点击「运行 Tutte 参数化」开始计算。"
  );
}

function statsAfterRun(name, stats) {
  return (
    `模型：${name}\n` +
    `顶点：${state.nInterior + state.boundary.length}（内部 ${state.nInterior}，边界 ${state.boundary.length}）\n` +
    `三角形：${state.tris.length}\n\n` +
    `翻转三角形：${stats.flipped}\n` +
    `最小/最大有向二倍面积：\n` +
    `  ${fmtExp(stats.min_twice_area, 3)} / ${fmtExp(stats.max_twice_area, 3)}\n` +
    `边界半径最大误差：${fmtExp(stats.boundary_radius_error, 2)}\n` +
    `「邻居平均」最大残差：${fmtExp(stats.max_average_residual, 2)}`
  );
}

async function loadModel(name) {
  let text;
  let parsed;
  let boundary;
  try {
    text = await window.api.readObj(name);
    parsed = loadObj(text);
    boundary = findBoundaryLoop(parsed.tris, parsed.verts.length);
  } catch (err) {
    showError("模型读取失败", err && err.message ? err.message : String(err));
    setStatus("模型读取失败");
    return false;
  }

  state.verts = parsed.verts;
  state.tris = parsed.tris;
  state.boundary = boundary;
  state.uv = null;
  state.stats = null;
  state.nInterior = 0;
  state.current = { name };

  view3d.setMesh(state.verts, state.tris, boundary);
  view3d.setUV(null);
  view3d.resetView();
  view2d.setData(state.tris, null);

  els.title3d.textContent = `原始 3D 三角网格（可拖动旋转）（${name}）`;
  els.stats.textContent = statsAfterLoad(name, state.verts, boundary);
  els.btnRun.disabled = state.busy;
  setStatus(`模型已加载：${name}`);
  return true;
}

async function refreshModels() {
  if (state.busy) return;
  let models;
  try {
    models = await window.api.listModels();
  } catch (err) {
    showError("读取模型列表失败", err && err.message ? err.message : String(err));
    return;
  }
  state.models = models || [];

  els.select.innerHTML = "";
  for (const name of state.models) {
    const opt = document.createElement("option");
    opt.value = name;
    opt.textContent = name;
    els.select.appendChild(opt);
  }

  if (state.models.length === 0) {
    state.current = null;
    state.verts = state.tris = state.boundary = state.uv = state.stats = null;
    view3d.clear();
    view2d.setData(null, null);
    els.btnRun.disabled = true;
    els.select.disabled = true;
    els.title3d.textContent = "原始 3D 三角网格（可拖动旋转）";
    els.stats.textContent =
      "未找到 OBJ 模型。\n请将 .obj 文件放入：\nSimpleParam/models";
    setStatus("未找到模型");
    return;
  }

  const prevName = state.current ? state.current.name : null;
  let chosen;
  if (prevName && state.models.includes(prevName)) {
    chosen = prevName;
  } else if (state.models.includes("bunnyhead_F3000.obj")) {
    chosen = "bunnyhead_F3000.obj";
  } else {
    chosen = state.models[0];
  }

  suppressChange = true;
  els.select.value = chosen;
  suppressChange = false;
  els.select.disabled = false;
  els.btnRun.disabled = true;

  const ok = await loadModel(chosen);
  if (ok) {
    setStatus(`已索引 ${state.models.length} 个模型 · 模型已加载：${chosen}`);
  }
}

async function runTutte() {
  if (!state.verts) {
    showError("提示", "请先选择 OBJ 模型。");
    return;
  }
  if (state.busy) return;
  const name = state.current.name;
  state.busy = true;
  els.btnRun.disabled = true;
  els.select.disabled = true;
  els.btnRun.textContent = "计算中…";
  setStatus(`正在计算 Tutte 参数化：${name} …`);

  // 先让「计算中…」绘制出来，再执行求解
  await new Promise((resolve) =>
    requestAnimationFrame(() => setTimeout(resolve, 0))
  );

  const t0 = performance.now();
  let result;
  let stats;
  try {
    result = tutteEmbedding(state.verts, state.tris, state.boundary);
    stats = checkEmbedding(
      result.uv,
      state.tris,
      result.interior,
      state.boundary,
      result.adjacency
    );
    state.uv = result.uv;
    state.stats = stats;
    state.nInterior = result.interior.length;
  } catch (err) {
    state.busy = false;
    els.select.disabled = false;
    els.btnRun.textContent = "运行 Tutte 参数化";
    els.btnRun.disabled = state.models.length === 0;
    showError("计算失败", err && err.message ? err.message : String(err));
    setStatus("计算失败");
    return;
  }
  const elapsed = performance.now() - t0;

  state.busy = false;
  els.select.disabled = false;
  els.btnRun.textContent = "运行 Tutte 参数化";
  els.btnRun.disabled = state.models.length === 0;

  els.stats.textContent = statsAfterRun(name, stats);
  els.title3d.textContent = `棋盘格纹理映射到 3D 网格（${name}）`;
  view3d.setUV(state.uv);
  view2d.setData(state.tris, state.uv);
  setStatus(`Tutte 参数化完成：${name}（${elapsed.toFixed(1)} ms）`);
}

els.select.addEventListener("change", () => {
  if (suppressChange || state.busy) return;
  hideToast();
  loadModel(els.select.value);
});

els.chkSmooth.addEventListener("change", () => {
  view3d.setSmooth(els.chkSmooth.checked);
});

els.chkBoundary.addEventListener("change", () => {
  view3d.setBoundaryVisible(els.chkBoundary.checked);
});

els.btnRefresh.addEventListener("click", () => {
  hideToast();
  refreshModels();
});

els.btnRun.addEventListener("click", () => {
  hideToast();
  runTutte();
});

els.toast.addEventListener("click", hideToast);

refreshModels();
