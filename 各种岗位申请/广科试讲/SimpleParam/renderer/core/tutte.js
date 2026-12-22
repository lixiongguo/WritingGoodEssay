/**
 * Tutte 参数化（均匀权重 k_ij = 1，边界固定在圆周上）。
 * 与 Python 版 tutte_parametrization.py 的数值定义一致：
 *   L_II U_I = -L_IB U_B，用 Jacobi 预处理共轭梯度求解对称正定方程组。
 */

export const CHECKER_CELLS = 16;
export const CHECKER_LIM = 1.05;
export const CHECKER_RES = 1000;
export const CHECKER_ALPHA = 0.55;

function solveCG(deg, nbrs, rhs, tol = 1e-12, maxIter = 0) {
  const n = deg.length;
  const x = new Float64Array(n);
  const r = Float64Array.from(rhs);
  let bnorm = 0;
  for (let i = 0; i < n; i++) bnorm += r[i] * r[i];
  bnorm = Math.sqrt(bnorm);
  if (bnorm === 0) return x;
  if (maxIter <= 0) maxIter = Math.max(2000, 20 * n);

  const z = new Float64Array(n);
  const p = new Float64Array(n);
  const Ap = new Float64Array(n);
  let rz = 0;
  for (let i = 0; i < n; i++) {
    z[i] = r[i] / deg[i];
    p[i] = z[i];
    rz += r[i] * z[i];
  }
  for (let iter = 0; iter < maxIter; iter++) {
    for (let i = 0; i < n; i++) {
      let sum = deg[i] * p[i];
      const row = nbrs[i];
      for (let k = 0; k < row.length; k++) sum -= p[row[k]];
      Ap[i] = sum;
    }
    let pAp = 0;
    for (let i = 0; i < n; i++) pAp += p[i] * Ap[i];
    if (pAp <= 0) break;
    const alpha = rz / pAp;
    let rnorm2 = 0;
    for (let i = 0; i < n; i++) {
      x[i] += alpha * p[i];
      r[i] -= alpha * Ap[i];
      rnorm2 += r[i] * r[i];
    }
    if (Math.sqrt(rnorm2) <= tol * bnorm) break;
    let rzNew = 0;
    for (let i = 0; i < n; i++) {
      z[i] = r[i] / deg[i];
      rzNew += r[i] * z[i];
    }
    const beta = rzNew / rz;
    for (let i = 0; i < n; i++) p[i] = z[i] + beta * p[i];
    rz = rzNew;
  }
  return x;
}

/** 均匀权重 Tutte 参数化：解 L_II U_I = -L_IB U_B。 */
export function tutteEmbedding(verts, tris, boundary) {
  const nVerts = verts.length;
  const adjacency = Array.from({ length: nVerts }, () => new Set());
  for (const [a, b, c] of tris) {
    adjacency[a].add(b);
    adjacency[b].add(a);
    adjacency[b].add(c);
    adjacency[c].add(b);
    adjacency[c].add(a);
    adjacency[a].add(c);
  }

  // 边界按弧长顺序均匀固定在单位圆周
  const m = boundary.length;
  const seg = new Float64Array(m);
  let total = 0;
  for (let k = 0; k < m; k++) {
    const p = verts[boundary[k]];
    const q = verts[boundary[(k + 1) % m]];
    const dx = q[0] - p[0];
    const dy = q[1] - p[1];
    const dz = q[2] - p[2];
    seg[k] = Math.sqrt(dx * dx + dy * dy + dz * dz);
    total += seg[k];
  }
  const ub = new Array(m);
  let cum = 0;
  for (let k = 0; k < m; k++) {
    if (k > 0) cum += seg[k - 1];
    const angle = (2.0 * Math.PI * cum) / total;
    ub[k] = [Math.cos(angle), Math.sin(angle)];
  }

  const isBoundary = new Uint8Array(nVerts);
  for (const v of boundary) isBoundary[v] = 1;
  const interior = [];
  for (let v = 0; v < nVerts; v++) if (!isBoundary[v]) interior.push(v);

  const local = new Int32Array(nVerts).fill(-1);
  for (let k = 0; k < interior.length; k++) local[interior[k]] = k;
  const boundaryPos = new Int32Array(nVerts).fill(-1);
  for (let k = 0; k < m; k++) boundaryPos[boundary[k]] = k;

  const nInt = interior.length;
  const deg = new Float64Array(nInt);
  const nbrs = new Array(nInt);
  const rhsU = new Float64Array(nInt);
  const rhsV = new Float64Array(nInt);
  for (let k = 0; k < nInt; k++) {
    const v = interior[k];
    const row = [];
    let bu = 0;
    let bv = 0;
    for (const u of adjacency[v]) {
      if (isBoundary[u]) {
        const bp = ub[boundaryPos[u]];
        bu += bp[0];
        bv += bp[1];
      } else {
        row.push(local[u]);
      }
    }
    deg[k] = adjacency[v].size;
    nbrs[k] = row;
    rhsU[k] = bu;
    rhsV[k] = bv;
  }

  const u = solveCG(deg, nbrs, rhsU);
  const v = solveCG(deg, nbrs, rhsV);

  const uv = new Array(nVerts);
  for (let k = 0; k < m; k++) uv[boundary[k]] = ub[k];
  for (let k = 0; k < nInt; k++) uv[interior[k]] = [u[k], v[k]];
  return { uv, interior, adjacency };
}

/** 检查无翻转、边界闭环、内部顶点平均残差。 */
export function checkEmbedding(uv, tris, interior, boundary, adjacency) {
  let flipped = 0;
  let minArea = Infinity;
  let maxArea = -Infinity;
  for (const [a, b, c] of tris) {
    const p0 = uv[a];
    const p1 = uv[b];
    const p2 = uv[c];
    const area2 =
      (p1[0] - p0[0]) * (p2[1] - p0[1]) -
      (p1[1] - p0[1]) * (p2[0] - p0[0]);
    if (area2 <= 0) flipped++;
    if (area2 < minArea) minArea = area2;
    if (area2 > maxArea) maxArea = area2;
  }

  let residual = 0;
  for (const v of interior) {
    let mu = 0;
    let mv = 0;
    const row = adjacency[v];
    for (const u of row) {
      mu += uv[u][0];
      mv += uv[u][1];
    }
    mu /= row.size;
    mv /= row.size;
    const du = uv[v][0] - mu;
    const dv = uv[v][1] - mv;
    const err = Math.sqrt(du * du + dv * dv);
    if (err > residual) residual = err;
  }

  let radiusError = 0;
  for (const v of boundary) {
    const r = Math.sqrt(uv[v][0] * uv[v][0] + uv[v][1] * uv[v][1]);
    const err = Math.abs(r - 1.0);
    if (err > radiusError) radiusError = err;
  }

  return {
    triangles: tris.length,
    flipped,
    min_twice_area: minArea,
    max_twice_area: maxArea,
    max_average_residual: residual,
    boundary_radius_error: radiusError,
  };
}
