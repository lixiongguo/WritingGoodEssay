/** OBJ 读取与边界环提取（与 Python 版 tutte_parametrization.py 语义一致）。 */

/** 读取 OBJ 文本的顶点与三角面片（多边形面按扇形三角化）。 */
export function loadObj(text) {
  const verts = [];
  const tris = [];
  for (const line of text.split(/\r?\n/)) {
    const parts = line.trim().split(/\s+/);
    if (!parts[0] || parts[0] === "") continue;
    if (parts[0] === "v") {
      verts.push([
        parseFloat(parts[1]),
        parseFloat(parts[2]),
        parseFloat(parts[3]),
      ]);
    } else if (parts[0] === "f") {
      let idx = parts
        .slice(1)
        .filter((tok) => tok.length > 0)
        .map((tok) => parseInt(tok.split("/")[0], 10) - 1);
      if (idx.length && Math.min(...idx) < 0) {
        const offset = verts.length;
        idx = idx.map((i) => i + offset);
      }
      for (let k = 1; k < idx.length - 1; k++) {
        tris.push([idx[0], idx[k], idx[k + 1]]);
      }
    }
  }
  return { verts, tris };
}

/**
 * 从面片方向提取边界半边并串成有序边界环；仅支持单边界（圆盘拓扑）。
 */
export function findBoundaryLoop(tris, nVerts) {
  const undirected = new Map();
  const directed = new Map();
  for (const [a, b, c] of tris) {
    for (const [i, j] of [
      [a, b],
      [b, c],
      [c, a],
    ]) {
      const ukey = i < j ? `${i},${j}` : `${j},${i}`;
      undirected.set(ukey, (undirected.get(ukey) || 0) + 1);
      directed.set(`${i},${j}`, [i, j]);
    }
  }

  const nxt = new Map();
  let boundaryEdges = 0;
  for (const [a, b] of directed.values()) {
    const edge = a < b ? `${a},${b}` : `${b},${a}`;
    if (undirected.get(edge) === 1) {
      boundaryEdges++;
      if (nxt.has(a)) {
        throw new Error("边界顶点度数不为 2，模型可能不是流形或带多个边界环");
      }
      nxt.set(a, b);
    }
  }
  if (boundaryEdges === 0) {
    throw new Error(
      "模型没有边界：Tutte 参数化需要先把封闭曲面切开成圆盘拓扑"
    );
  }
  if (boundaryEdges !== nxt.size) {
    throw new Error("边界不是单条闭合环，无法直接做 Tutte 参数化");
  }

  const start = nxt.keys().next().value;
  const loop = [start];
  while (nxt.get(loop[loop.length - 1]) !== start) {
    loop.push(nxt.get(loop[loop.length - 1]));
    if (loop.length > nVerts) {
      throw new Error("边界环追踪失败");
    }
  }
  return loop;
}
