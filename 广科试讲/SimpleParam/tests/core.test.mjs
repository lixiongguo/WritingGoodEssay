import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadObj, findBoundaryLoop } from "../renderer/core/obj.js";
import { tutteEmbedding, checkEmbedding } from "../renderer/core/tutte.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const MODELS_DIR = path.join(HERE, "..", "models");

const EXPECTED = {
  "bunnyhead_F3000.obj": { verts: 1550, tris: 3000, interior: 1452, boundary: 98 },
  "cathead_F248.obj": { verts: 131, tris: 248, interior: 119, boundary: 12 },
  "Nefertiti_face.obj": { verts: 299, tris: 562, interior: 265, boundary: 34 },
};

for (const [name, exp] of Object.entries(EXPECTED)) {
  const text = fs.readFileSync(path.join(MODELS_DIR, name), "utf8");
  const { verts, tris } = loadObj(text);
  assert.equal(verts.length, exp.verts, `${name} 顶点数`);
  assert.equal(tris.length, exp.tris, `${name} 三角形数`);

  const boundary = findBoundaryLoop(tris, verts.length);
  assert.equal(boundary.length, exp.boundary, `${name} 边界顶点数`);

  const { uv, interior, adjacency } = tutteEmbedding(verts, tris, boundary);
  assert.equal(interior.length, exp.interior, `${name} 内部顶点数`);

  const stats = checkEmbedding(uv, tris, interior, boundary, adjacency);
  assert.equal(stats.flipped, 0, `${name} 不应有翻转三角形`);
  assert.ok(stats.min_twice_area > 0, `${name} 最小二倍面积应为正`);
  assert.ok(
    stats.boundary_radius_error < 1e-12,
    `${name} 边界半径误差过大: ${stats.boundary_radius_error}`
  );
  assert.ok(
    stats.max_average_residual < 1e-9,
    `${name} 邻居平均残差过大: ${stats.max_average_residual}`
  );

  console.log(
    `PASS ${name}: V=${verts.length} F=${tris.length} interior=${interior.length} boundary=${boundary.length} ` +
      `flipped=${stats.flipped} area=[${stats.min_twice_area.toExponential(3)}, ${stats.max_twice_area.toExponential(3)}] ` +
      `residual=${stats.max_average_residual.toExponential(2)}`
  );
}

console.log("全部核心算法测试通过");
