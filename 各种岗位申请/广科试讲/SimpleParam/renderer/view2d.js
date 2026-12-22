import { CHECKER_CELLS, CHECKER_LIM, CHECKER_ALPHA } from "./core/tutte.js";

const BG = "#e8e8e8";
const WHITE = "#f7f7f7";
const DARK = "#0d0d0d";

export class View2D {
  constructor(canvas) {
    this.canvas = canvas;
    this.wrap = canvas.parentElement;
    this.ctx = canvas.getContext("2d");
    this.tris = null;
    this.uv = null;
    this.resizeObserver = new ResizeObserver(() => this.draw());
    this.resizeObserver.observe(this.wrap);
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
  }

  setData(tris, uv) {
    this.tris = tris;
    this.uv = uv;
    this.draw();
  }

  draw() {
    const w = this.wrap.clientWidth;
    const h = this.wrap.clientHeight;
    if (w === 0 || h === 0) return;
    const dpr = this.dpr;
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    const ctx = this.ctx;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = BG;
    ctx.fillRect(0, 0, w, h);

    if (!this.uv || !this.tris) {
      ctx.fillStyle = "#6b7280";
      ctx.font = '13px "Segoe UI", "Microsoft YaHei", sans-serif';
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("点击「运行 Tutte 参数化」查看展平结果", w / 2, h / 2);
      return;
    }

    const m = { l: 42, r: 16, t: 12, b: 36 };
    const availW = w - m.l - m.r;
    const availH = h - m.t - m.b;
    const side = Math.max(10, Math.min(availW, availH));
    const x0 = m.l + (availW - side) / 2;
    const y0 = m.t + (availH - side) / 2;
    const lim = CHECKER_LIM;
    const span = 2 * lim;

    const toX = (u) => x0 + ((u + lim) / span) * side;
    const toY = (v) => y0 + ((lim - v) / span) * side;

    const triPath = new Path2D();
    for (const [a, b, c] of this.tris) {
      const pa = this.uv[a];
      const pb = this.uv[b];
      const pc = this.uv[c];
      triPath.moveTo(toX(pa[0]), toY(pa[1]));
      triPath.lineTo(toX(pb[0]), toY(pb[1]));
      triPath.lineTo(toX(pc[0]), toY(pc[1]));
      triPath.closePath();
    }

    // 棋盘格纹理：仅在展平网格内部，半透明叠在底色上
    ctx.save();
    ctx.clip(triPath);
    ctx.globalAlpha = CHECKER_ALPHA;
    const cell = side / CHECKER_CELLS;
    for (let i = 0; i < CHECKER_CELLS; i++) {
      for (let j = 0; j < CHECKER_CELLS; j++) {
        const white = (i + j) % 2 === 0;
        ctx.fillStyle = white ? WHITE : DARK;
        const jTop = CHECKER_CELLS - 1 - j;
        ctx.fillRect(x0 + i * cell, y0 + jTop * cell, cell + 0.5, cell + 0.5);
      }
    }
    ctx.restore();

    // 展平三角网格：白色底描边 + 深色细线双描
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    ctx.strokeStyle = "#f8fafc";
    ctx.lineWidth = 1.3;
    ctx.globalAlpha = 0.9;
    ctx.stroke(triPath);
    ctx.strokeStyle = "#0f172a";
    ctx.lineWidth = 0.65;
    ctx.globalAlpha = 0.95;
    ctx.stroke(triPath);
    ctx.globalAlpha = 1;

    // 单位圆（边界）
    ctx.beginPath();
    ctx.arc(toX(0), toY(0), side / span, 0, Math.PI * 2);
    ctx.strokeStyle = "#dc143c";
    ctx.lineWidth = 2;
    ctx.stroke();

    // 坐标轴与刻度
    const axisLeft = x0;
    const axisBottom = y0 + side;
    ctx.strokeStyle = "#4b5563";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(axisLeft, y0);
    ctx.lineTo(axisLeft, axisBottom);
    ctx.lineTo(x0 + side, axisBottom);
    ctx.stroke();

    ctx.fillStyle = "#4b5563";
    ctx.font = '11px "Segoe UI", "Microsoft YaHei", sans-serif';
    const ticks = [-1, -0.5, 0, 0.5, 1];
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    for (const t of ticks) {
      const x = toX(t);
      ctx.beginPath();
      ctx.moveTo(x, axisBottom);
      ctx.lineTo(x, axisBottom + 4);
      ctx.stroke();
      ctx.fillText(String(t), x, axisBottom + 6);
    }
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    for (const t of ticks) {
      const y = toY(t);
      ctx.beginPath();
      ctx.moveTo(axisLeft - 4, y);
      ctx.lineTo(axisLeft, y);
      ctx.stroke();
      ctx.fillText(String(t), axisLeft - 7, y);
    }

    ctx.fillStyle = "#374151";
    ctx.font = 'italic 13px "Cambria Math", "Times New Roman", serif';
    ctx.textAlign = "right";
    ctx.textBaseline = "bottom";
    ctx.fillText("u", x0 + side, axisBottom + 37);
    ctx.textAlign = "center";
    ctx.textBaseline = "bottom";
    ctx.fillText("v", axisLeft, y0 - 1);
  }
}
