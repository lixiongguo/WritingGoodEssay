"""Tutte 参数化实验（均匀权重 k_ij = 1，边界固定在圆周上）

从 SimpleParam/models 索引 OBJ 模型（圆盘拓扑，单条边界环），把边界顶点按
弧长顺序固定到单位圆周，内部顶点满足 Tutte 条件（坐标为邻居坐标的算术平均），
解稀疏线性方程组得到平面参数化，并检查三角形是否翻转。
"""

import argparse
from collections import defaultdict
from pathlib import Path

import numpy as np
import scipy.sparse as sp
import scipy.sparse.linalg as spla

HERE = Path(__file__).resolve().parent
BASE_DIR = HERE.parents[1]  # 广科试讲
MODELS_DIR = BASE_DIR / "SimpleParam" / "models"


def index_models(models_dir=MODELS_DIR):
    """索引模型目录下的所有 OBJ 文件（按文件名排序）。"""
    models_dir = Path(models_dir)
    if not models_dir.is_dir():
        return []
    return sorted(models_dir.glob("*.obj"), key=lambda p: p.name.lower())


def default_output_path(obj_path):
    return BASE_DIR / f"{Path(obj_path).stem}_tutte参数化结果.png"


def load_obj(path):
    """读取 OBJ 的顶点与三角面片（多边形面按扇形三角化）。"""
    verts, tris = [], []
    with open(path, "r", encoding="utf-8", errors="ignore") as f:
        for line in f:
            p = line.split()
            if not p:
                continue
            if p[0] == "v":
                verts.append([float(x) for x in p[1:4]])
            elif p[0] == "f":
                idx = [int(tok.split("/")[0]) - 1 for tok in p[1:]]
                if idx and min(idx) < 0:
                    idx = [i + len(verts) for i in idx]
                for k in range(1, len(idx) - 1):
                    tris.append((idx[0], idx[k], idx[k + 1]))
    return np.asarray(verts, dtype=float), np.asarray(tris, dtype=int)


def find_boundary_loop(tris, n_verts):
    """从面片方向提取边界半边并串成有序边界环；仅支持单边界（圆盘拓扑）。"""
    undirected = defaultdict(int)
    directed = defaultdict(int)
    for a, b, c in tris:
        for i, j in ((a, b), (b, c), (c, a)):
            undirected[(min(i, j), max(i, j))] += 1
            directed[(i, j)] += 1

    nxt = {}
    boundary_edges = 0
    for (a, b) in directed:
        edge = (min(a, b), max(a, b))
        if undirected[edge] == 1:
            boundary_edges += 1
            if a in nxt:
                raise ValueError("边界顶点度数不为 2，模型可能不是流形或带多个边界环")
            nxt[a] = b
    if boundary_edges == 0:
        raise ValueError("模型没有边界：Tutte 参数化需要先把封闭曲面切开成圆盘拓扑")
    if boundary_edges != len(nxt):
        raise ValueError("边界不是单条闭合环，无法直接做 Tutte 参数化")

    start = next(iter(nxt))
    loop = [start]
    while nxt[loop[-1]] != start:
        loop.append(nxt[loop[-1]])
        if len(loop) > n_verts:
            raise ValueError("边界环追踪失败")
    return np.asarray(loop, dtype=int)


def tutte_embedding(verts, tris, boundary):
    """均匀权重 Tutte 参数化：解 L_II U_I = -L_IB U_B。"""
    n_verts = len(verts)
    adjacency = [set() for _ in range(n_verts)]
    for a, b, c in tris:
        for i, j in ((a, b), (b, c), (c, a)):
            adjacency[i].add(j)
            adjacency[j].add(i)

    # 边界按弧长顺序均匀固定在单位圆周
    pts = verts[boundary]
    seg = np.linalg.norm(np.roll(pts, -1, axis=0) - pts, axis=1)
    cum = np.concatenate([[0.0], np.cumsum(seg[:-1])])
    angles = 2.0 * np.pi * cum / seg.sum()
    ub = np.column_stack([np.cos(angles), np.sin(angles)])

    is_boundary = np.zeros(n_verts, dtype=bool)
    is_boundary[boundary] = True
    interior = np.flatnonzero(~is_boundary)
    local = -np.ones(n_verts, dtype=int)
    local[interior] = np.arange(len(interior))
    boundary_pos = {int(v): k for k, v in enumerate(boundary)}

    rows, cols, data = [], [], []
    rhs = np.zeros((len(interior), 2))
    for v in interior:
        rows.append(local[v])
        cols.append(local[v])
        data.append(len(adjacency[v]))
        for u in adjacency[v]:
            if is_boundary[u]:
                rhs[local[v]] += ub[boundary_pos[int(u)]]
            else:
                rows.append(local[v])
                cols.append(local[u])
                data.append(-1.0)

    A = sp.csr_matrix((data, (rows, cols)), shape=(len(interior), len(interior)))
    uv = np.zeros((n_verts, 2))
    uv[boundary] = ub
    uv[interior] = spla.spsolve(A.tocsc(), rhs)
    return uv, interior, adjacency


def check_embedding(uv, tris, interior, boundary, adjacency):
    """检查无翻转、边界闭环、内部顶点平均残差。"""
    p0, p1, p2 = uv[tris[:, 0]], uv[tris[:, 1]], uv[tris[:, 2]]
    area2 = (p1[:, 0] - p0[:, 0]) * (p2[:, 1] - p0[:, 1]) - (p1[:, 1] - p0[:, 1]) * (
        p2[:, 0] - p0[:, 0]
    )
    flipped = int(np.sum(area2 <= 0))
    residual = max(
        np.linalg.norm(uv[v] - uv[list(adjacency[v])].mean(axis=0)) for v in interior
    )
    radii = np.linalg.norm(uv[boundary], axis=1)
    return {
        "triangles": len(tris),
        "flipped": flipped,
        "min_twice_area": float(area2.min()),
        "max_twice_area": float(area2.max()),
        "max_average_residual": float(residual),
        "boundary_radius_error": float(np.max(np.abs(radii - 1.0))),
    }


CHECKER_CELLS = 16
CHECKER_LIM = 1.05
CHECKER_RES = 1000
CHECKER_ALPHA = 0.55


def _checker_white(u, v, cells, lim):
    iu = np.floor((u + lim) / (2.0 * lim) * cells).astype(int)
    iv = np.floor((v + lim) / (2.0 * lim) * cells).astype(int)
    return ((iu + iv) % 2) == 0


def checker_uv_rgba(uv, tris, cells=CHECKER_CELLS, lim=CHECKER_LIM, res=CHECKER_RES):
    """在 UV 平面生成黑白棋盘格纹理会图：网格外透明，网格内黑白相间。"""
    from matplotlib.tri import Triangulation

    g = np.linspace(-lim, lim, res)
    x, y = np.meshgrid(g, g)
    finder = Triangulation(uv[:, 0], uv[:, 1], tris).get_trifinder()
    inside = finder(x, y) >= 0

    white = _checker_white(x, y, cells, lim)
    rgba = np.zeros((res, res, 4))
    rgba[..., :3] = np.where(white[..., None], 1.0, 0.05)
    rgba[..., 3] = inside.astype(float) * CHECKER_ALPHA
    return rgba


def render_textured_mesh(
    verts,
    tris,
    uv=None,
    size=900,
    elev=18.0,
    azim=-70.0,
    cells=CHECKER_CELLS,
    lim=CHECKER_LIM,
    aa=2,
):
    """把 UV 棋盘格纹理按三角面片光栅化到 3D 网格表面上（正交投影 + z-buffer）。

    uv 为 None 时只渲染灰度网格；返回 (size, size, 3) 的 RGB 图像。
    """
    S = size * aa
    bg = np.array([0.898, 0.914, 0.929])  # #e5e7eb
    center = (verts.max(axis=0) + verts.min(axis=0)) / 2.0
    P = verts - center

    el, az = np.radians(elev), np.radians(azim)
    d = np.array(
        [np.cos(el) * np.cos(az), np.cos(el) * np.sin(az), np.sin(el)]
    )  # 中心指向相机
    right = np.cross(np.array([0.0, 0.0, 1.0]), d)
    right /= np.linalg.norm(right)
    up = np.cross(d, right)

    sx, sy, depth = P @ right, P @ up, P @ d
    # 固定缩放：用与视角无关的包围球半径，旋转时模型大小保持不变
    radius = float(np.linalg.norm(P, axis=1).max())
    scale = 0.88 / max(radius, 1e-12)
    px = ((sx * scale * 0.5 + 0.5) * S) - 0.5
    py = (0.5 - sy * scale * 0.5) * S - 0.5

    # 面片法向与简单光照
    tri_v = verts[tris]
    normals = np.cross(tri_v[:, 1] - tri_v[:, 0], tri_v[:, 2] - tri_v[:, 0])
    normals /= np.maximum(np.linalg.norm(normals, axis=1, keepdims=True), 1e-12)
    light = d + 0.45 * right + 0.40 * up
    light /= np.linalg.norm(light)
    shade = 0.42 + 0.58 * np.abs(normals @ light)

    pxs, pys, zs = px[tris], py[tris], depth[tris]
    uvs = None if uv is None else uv[tris]

    xmin = np.maximum(np.floor(pxs.min(axis=1)).astype(np.int64), 0)
    xmax = np.minimum(np.ceil(pxs.max(axis=1)).astype(np.int64), S - 1)
    ymin = np.maximum(np.floor(pys.min(axis=1)).astype(np.int64), 0)
    ymax = np.minimum(np.ceil(pys.max(axis=1)).astype(np.int64), S - 1)
    denom = (pys[:, 1] - pys[:, 2]) * (pxs[:, 0] - pxs[:, 2]) + (
        pxs[:, 2] - pxs[:, 1]
    ) * (pys[:, 0] - pys[:, 2])
    valid = (xmin <= xmax) & (ymin <= ymax) & (np.abs(denom) > 1e-12)
    tri_ids = np.flatnonzero(valid)

    cand_x, cand_y, cand_z, cand_u, cand_v, cand_s = [], [], [], [], [], []
    if len(tri_ids):
        bw = xmax - xmin + 1
        bh = ymax - ymin + 1
        box_area = bw * bh
        order = tri_ids[np.argsort(box_area[tri_ids])]

        # 按包围盒大小分块，控制单次批量大小
        budget = 1_000_000
        chunks = []
        i = 0
        while i < len(order):
            j = i + 1
            while j < len(order) and (j - i + 1) * box_area[order[j]] <= budget:
                j += 1
            chunks.append(order[i:j])
            i = j

        for ids in chunks:
            k_count = len(ids)
            W = int(bw[ids].max())
            H = int(bh[ids].max())
            ox = np.arange(W, dtype=float)[None, :]
            oy = np.arange(H, dtype=float)[None, :]
            X = xmin[ids, None] + ox
            Y = ymin[ids, None] + oy
            in_box = (X[:, None, :] <= xmax[ids, None, None]) & (
                Y[:, :, None] <= ymax[ids, None, None]
            )
            Xb = X[:, None, :]
            Yb = Y[:, :, None]

            x0, x1, x2 = (pxs[ids, j][:, None, None] for j in range(3))
            y0, y1, y2 = (pys[ids, j][:, None, None] for j in range(3))
            dn = denom[ids][:, None, None]
            l0 = ((y1 - y2) * (Xb - x2) + (x2 - x1) * (Yb - y2)) / dn
            l1 = ((y2 - y0) * (Xb - x2) + (x0 - x2) * (Yb - y2)) / dn
            inside = in_box & (l0 >= -1e-6) & (l1 >= -1e-6) & (l0 + l1 <= 1.0 + 1e-6)
            if not inside.any():
                continue

            ki, oyi, oxi = np.nonzero(inside)
            tid = ids[ki]
            l0i = l0[inside]
            l1i = l1[inside]
            l2i = 1.0 - l0i - l1i
            cand_x.append(xmin[tid] + oxi)
            cand_y.append(ymin[tid] + oyi)
            cand_z.append(
                l0i * zs[tid, 0] + l1i * zs[tid, 1] + l2i * zs[tid, 2]
            )
            cand_s.append(shade[tid])
            if uvs is not None:
                tuv = uvs[tid]
                cand_u.append(
                    l0i * tuv[:, 0, 0] + l1i * tuv[:, 1, 0] + l2i * tuv[:, 2, 0]
                )
                cand_v.append(
                    l0i * tuv[:, 0, 1] + l1i * tuv[:, 1, 1] + l2i * tuv[:, 2, 1]
                )

    img = np.empty((S, S, 3), dtype=float)
    img[:] = bg
    if cand_x:
        xs = np.concatenate(cand_x)
        ys = np.concatenate(cand_y)
        zz = np.concatenate(cand_z)
        ss = np.concatenate(cand_s)
        zord = np.argsort(zz, kind="stable")
        xs, ys, ss = xs[zord], ys[zord], ss[zord]
        if uvs is not None:
            uu = np.concatenate(cand_u)[zord]
            vv = np.concatenate(cand_v)[zord]
            gray = np.where(_checker_white(uu, vv, cells, lim), 0.97, 0.05) * ss
        else:
            gray = 0.45 + 0.55 * ss
        flat = ys * S + xs
        _, rev = np.unique(flat[::-1], return_index=True)
        keep = len(flat) - 1 - rev
        img.reshape(-1, 3)[flat[keep]] = gray[keep, None]

    return img.reshape(size, aa, size, aa, 3).mean(axis=(1, 3)).clip(0.0, 1.0)


def plot_result(verts, tris, uv, out_path, show=False, title_name=None):
    import matplotlib

    if not show:
        matplotlib.use("Agg")
    import matplotlib.pyplot as plt

    plt.rcParams["font.sans-serif"] = ["Microsoft YaHei", "SimHei", "DejaVu Sans"]
    plt.rcParams["axes.unicode_minus"] = False

    fig = plt.figure(figsize=(12.5, 5.8), constrained_layout=True)
    name = title_name or "OBJ 模型"

    # 左：棋盘格纹理映射到 3D 三角网格
    ax3d = fig.add_subplot(1, 2, 1)
    ax3d.imshow(render_textured_mesh(verts, tris, uv), interpolation="bilinear")
    ax3d.set_axis_off()
    ax3d.set_title(f"棋盘格纹理映射到 3D 三角网格（{name}）", fontsize=12)

    # 右：Tutte 参数化结果（UV 平面黑白棋盘格纹理）
    ax2d = fig.add_subplot(1, 2, 2)
    ax2d.set_facecolor("#e5e7eb")
    ax2d.imshow(
        checker_uv_rgba(uv, tris),
        extent=(-CHECKER_LIM, CHECKER_LIM, -CHECKER_LIM, CHECKER_LIM),
        origin="lower",
        interpolation="nearest",
        zorder=0,
    )
    # 展平三角网格用白色底描边 + 深色细线双描，保证黑白格上都清晰可见
    ax2d.triplot(
        uv[:, 0], uv[:, 1], tris, color="#f8fafc", linewidth=0.85, alpha=0.9, zorder=1
    )
    ax2d.triplot(
        uv[:, 0], uv[:, 1], tris, color="#0f172a", linewidth=0.45, alpha=0.95, zorder=1.5
    )
    circle = plt.Circle((0, 0), 1.0, fill=False, color="crimson", linewidth=1.5, zorder=2)
    ax2d.add_patch(circle)
    ax2d.set_aspect("equal")
    ax2d.set_xlim(-1.2, 1.2)
    ax2d.set_ylim(-1.2, 1.2)
    ax2d.set_xlabel("u")
    ax2d.set_ylabel("v")
    ax2d.set_title(
        "Tutte 参数化：黑白棋盘格纹理，内部顶点 = 邻居平均（$k_{ij} \\equiv 1$）",
        fontsize=12,
    )

    fig.savefig(out_path, dpi=200)
    print(f"图像已保存：{out_path}")
    if show:
        plt.show()
    plt.close(fig)


def resolve_model_path(model_arg):
    """把名称（可省略 .obj）解析为 SimpleParam/models 下的路径；也接受直接路径。"""
    if model_arg is None:
        models = index_models()
        if not models:
            raise FileNotFoundError(f"模型目录为空或不存在：{MODELS_DIR}")
        return models[0]
    p = Path(model_arg)
    if p.exists():
        return p
    name = p.name if p.suffix.lower() == ".obj" else f"{p.name}.obj"
    candidate = MODELS_DIR / name
    if candidate.exists():
        return candidate
    raise FileNotFoundError(f"找不到模型：{model_arg}（模型目录：{MODELS_DIR}）")


def main():
    parser = argparse.ArgumentParser(description="Tutte 参数化实验（均匀权重）")
    parser.add_argument(
        "--model",
        help=f"SimpleParam/models 中的模型名（可用：{', '.join(p.name for p in index_models())}）",
    )
    parser.add_argument("--obj", type=Path, help="自定义 OBJ 模型路径")
    parser.add_argument("--out", type=Path, help="输出图像路径（默认保存到试讲目录）")
    parser.add_argument("--show", action="store_true", help="显示图像窗口")
    args = parser.parse_args()

    try:
        obj_path = args.obj if args.obj is not None else resolve_model_path(args.model)
        if not obj_path.exists():
            raise FileNotFoundError(f"找不到模型文件：{obj_path}")
    except FileNotFoundError as exc:
        parser.error(str(exc))

    verts, tris = load_obj(obj_path)
    boundary = find_boundary_loop(tris, len(verts))
    uv, interior, adjacency = tutte_embedding(verts, tris, boundary)
    stats = check_embedding(uv, tris, interior, boundary, adjacency)

    print(f"模型：{obj_path.name}")
    print(f"顶点数：{len(verts)}（内部 {len(interior)}，边界 {len(boundary)}）")
    print(f"三角形数：{stats['triangles']}")
    print(f"翻转三角形数：{stats['flipped']}")
    print(
        f"有向二倍面积范围：[{stats['min_twice_area']:.6e}, {stats['max_twice_area']:.6e}]"
    )
    print(f"边界半径最大误差：{stats['boundary_radius_error']:.2e}")
    print(f"内部顶点「邻居平均」最大残差：{stats['max_average_residual']:.2e}")

    out_path = args.out or default_output_path(obj_path)
    plot_result(verts, tris, uv, out_path, args.show, title_name=obj_path.name)


if __name__ == "__main__":
    main()
