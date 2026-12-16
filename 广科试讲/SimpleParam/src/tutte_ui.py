"""Tutte 参数化实验的简单 PyQt5 界面：索引 SimpleParam/models、运行并显示结果。"""

import sys
from pathlib import Path

import matplotlib

matplotlib.use("Qt5Agg")
from matplotlib.backends.backend_qt5agg import FigureCanvasQTAgg as FigureCanvas
from matplotlib.backends.backend_qt5agg import NavigationToolbar2QT as NavigationToolbar
from matplotlib.figure import Figure
from matplotlib.patches import Circle

from PyQt5.QtCore import Qt
from PyQt5.QtWidgets import (
    QApplication,
    QComboBox,
    QFrame,
    QHBoxLayout,
    QLabel,
    QMainWindow,
    QMessageBox,
    QPushButton,
    QTextEdit,
    QVBoxLayout,
    QWidget,
)

from tutte_parametrization import (
    CHECKER_LIM,
    MODELS_DIR,
    check_embedding,
    checker_uv_rgba,
    find_boundary_loop,
    index_models,
    load_obj,
    render_textured_mesh,
    tutte_embedding,
)

matplotlib.rcParams["font.sans-serif"] = ["Microsoft YaHei", "SimHei", "DejaVu Sans"]
matplotlib.rcParams["axes.unicode_minus"] = False


class TutteWindow(QMainWindow):
    def __init__(self):
        super().__init__()
        self.verts = None
        self.tris = None
        self.uv = None
        self.stats = None
        self.boundary = None
        self.current_obj = None
        self._left_image = None
        self._drag = None
        self._drag_bg = None
        self.ax3d = None
        self.ax2d = None
        self.view_elev = 18.0
        self.view_azim = -70.0

        self.setWindowTitle("Tutte 参数化实验")
        self.resize(1280, 760)
        self._build_ui()
        self._apply_style()
        self.refresh_models()

    # ---------- UI ----------
    def _build_ui(self):
        central = QWidget()
        self.setCentralWidget(central)
        root = QHBoxLayout(central)
        root.setContentsMargins(12, 12, 12, 12)
        root.setSpacing(12)

        panel = QFrame()
        panel.setObjectName("panel")
        panel.setFixedWidth(310)
        side = QVBoxLayout(panel)
        side.setContentsMargins(16, 16, 16, 16)
        side.setSpacing(10)

        title = QLabel("Tutte 参数化实验")
        title.setObjectName("title")
        side.addWidget(title)

        subtitle = QLabel(
            "均匀权重 $k_{ij} \\equiv 1$，边界固定到圆周，\n内部顶点取邻居坐标的算术平均。"
        )
        subtitle.setObjectName("subtitle")
        subtitle.setWordWrap(True)
        side.addWidget(subtitle)

        hint = QLabel("在左侧 3D 模型上按住左键拖动，可旋转视角；\n展开后左侧显示棋盘格纹理。")
        hint.setObjectName("subtitle")
        hint.setWordWrap(True)
        side.addWidget(hint)

        side.addWidget(QLabel("选择模型（SimpleParam/models）"))
        self.model_combo = QComboBox()
        self.model_combo.setObjectName("modelCombo")
        self.model_combo.setMinimumHeight(34)
        self.model_combo.currentIndexChanged.connect(self.on_model_changed)
        side.addWidget(self.model_combo)

        self.btn_refresh = QPushButton("刷新模型列表")
        self.btn_refresh.clicked.connect(self.refresh_models)
        side.addWidget(self.btn_refresh)

        self.btn_run = QPushButton("运行 Tutte 参数化")
        self.btn_run.setObjectName("primaryBtn")
        self.btn_run.clicked.connect(self.run_tutte)
        side.addWidget(self.btn_run)

        side.addWidget(QLabel("计算信息"))
        self.stats_view = QTextEdit()
        self.stats_view.setReadOnly(True)
        self.stats_view.setMinimumHeight(230)
        side.addWidget(self.stats_view, 1)

        root.addWidget(panel)

        right = QWidget()
        right_layout = QVBoxLayout(right)
        right_layout.setContentsMargins(0, 0, 0, 0)
        right_layout.setSpacing(4)

        self.figure = Figure(figsize=(11, 5.6), layout="constrained")
        self.canvas = FigureCanvas(self.figure)
        self.canvas.mpl_connect("button_press_event", self.on_mouse_press)
        self.canvas.mpl_connect("motion_notify_event", self.on_mouse_move)
        self.canvas.mpl_connect("button_release_event", self.on_mouse_release)
        self.toolbar = NavigationToolbar(self.canvas, self)
        right_layout.addWidget(self.toolbar)
        right_layout.addWidget(self.canvas, 1)

        root.addWidget(right, 1)
        self.statusBar().showMessage("就绪")

    def _apply_style(self):
        self.setStyleSheet(
            """
            QMainWindow { background: #f3f4f6; }
            #panel { background: white; border: 1px solid #e5e7eb; border-radius: 8px; }
            #title { font-size: 19px; font-weight: 700; color: #1f2937; }
            #subtitle { color: #6b7280; font-size: 12px; }
            QLabel { color: #374151; font-size: 13px; }
            QComboBox {
                padding: 5px 8px; border: 1px solid #d1d5db; border-radius: 5px;
                background: #f9fafb; color: #1f2937; font-size: 13px;
            }
            QComboBox QAbstractItemView {
                background: white; color: #1f2937;
                selection-background-color: #dbeafe; selection-color: #1e3a8a;
            }
            QPushButton {
                padding: 8px; border: 1px solid #d1d5db; border-radius: 6px;
                background: white; color: #1f2937; font-size: 13px;
            }
            QPushButton:hover { background: #f9fafb; }
            QPushButton#primaryBtn {
                background: #2563eb; border: none; color: white; font-weight: 600;
            }
            QPushButton#primaryBtn:hover { background: #1d4ed8; }
            QPushButton#primaryBtn:disabled { background: #93c5fd; }
            QTextEdit {
                border: 1px solid #e5e7eb; border-radius: 6px;
                background: #f9fafb; font-size: 12px; color: #374151;
            }
            """
        )

    # ---------- Model index ----------
    def refresh_models(self):
        prev_name = self.current_obj.name if self.current_obj else None
        self.models = index_models()

        self.model_combo.blockSignals(True)
        self.model_combo.clear()
        for model in self.models:
            self.model_combo.addItem(model.name, str(model))

        if not self.models:
            self.model_combo.blockSignals(False)
            self.verts = self.tris = self.uv = self.stats = self.boundary = None
            self.current_obj = None
            self._left_image = None
            self.ax3d = None
            self.ax2d = None
            self._drag = None
            self._drag_bg = None
            self.btn_run.setEnabled(False)
            self.stats_view.setPlainText(
                f"未找到 OBJ 模型。\n请将 .obj 文件放入：\n{MODELS_DIR}"
            )
            self.show_placeholder(
                f"模型目录为空：{MODELS_DIR}\n请放入 .obj 文件后点击「刷新模型列表」"
            )
            self.statusBar().showMessage("未找到模型")
            return

        names = [m.name for m in self.models]
        if prev_name in names:
            idx = names.index(prev_name)
        elif "bunnyhead_F3000.obj" in names:
            idx = names.index("bunnyhead_F3000.obj")
        else:
            idx = 0
        self.model_combo.setCurrentIndex(idx)
        self.model_combo.blockSignals(False)

        self.btn_run.setEnabled(True)
        self.statusBar().showMessage(f"已索引 {len(self.models)} 个模型")
        self.load_model(self.models[idx])

    def on_model_changed(self, index):
        if index < 0:
            return
        path = self.model_combo.itemData(index)
        if path:
            self.load_model(Path(path))

    def load_model(self, path):
        try:
            verts, tris = load_obj(path)
            boundary = find_boundary_loop(tris, len(verts))
        except Exception as exc:
            QMessageBox.critical(self, "模型读取失败", str(exc))
            return
        self.verts, self.tris, self.boundary = verts, tris, boundary
        self.uv = None
        self.stats = None
        self.current_obj = Path(path)
        self._left_image = None
        self._drag = None
        self._drag_bg = None
        self.view_elev = 18.0
        self.view_azim = -70.0
        self.stats_view.setPlainText(
            f"模型：{self.current_obj.name}\n"
            f"目录：SimpleParam/models\n"
            f"顶点：{len(verts)}（边界 {len(boundary)}）\n"
            f"三角形：{len(tris)}\n\n"
            "点击「运行 Tutte 参数化」开始计算。"
        )
        self.draw_scene(verts, tris, None)
        self.statusBar().showMessage(f"模型已加载：{self.current_obj.name}")

    # ---------- Actions ----------
    def run_tutte(self):
        if self.verts is None:
            QMessageBox.information(self, "提示", "请先选择 OBJ 模型。")
            return
        try:
            QApplication.setOverrideCursor(Qt.WaitCursor)
            uv, interior, adjacency = tutte_embedding(
                self.verts, self.tris, self.boundary
            )
            self.stats = check_embedding(
                uv, self.tris, interior, self.boundary, adjacency
            )
            self.uv = uv
        except Exception as exc:
            QMessageBox.critical(self, "计算失败", str(exc))
            return
        finally:
            QApplication.restoreOverrideCursor()

        self.update_stats(
            len(interior), len(self.boundary), len(self.tris), self.stats
        )
        self.draw_scene(self.verts, self.tris, self.uv)
        self.statusBar().showMessage(f"Tutte 参数化完成：{self.current_obj.name}")

    def update_stats(self, n_interior, n_boundary, n_tris, stats):
        self.stats_view.setPlainText(
            f"模型：{self.current_obj.name}\n"
            f"顶点：{n_interior + n_boundary}（内部 {n_interior}，边界 {n_boundary}）\n"
            f"三角形：{n_tris}\n\n"
            f"翻转三角形：{stats['flipped']}\n"
            f"最小/最大有向二倍面积：\n"
            f"  {stats['min_twice_area']:.3e} / {stats['max_twice_area']:.3e}\n"
            f"边界半径最大误差：{stats['boundary_radius_error']:.2e}\n"
            f"「邻居平均」最大残差：{stats['max_average_residual']:.2e}"
        )

    # ---------- Drawing ----------
    def show_placeholder(self, message):
        self.figure.clear()
        ax = self.figure.add_subplot(1, 1, 1)
        ax.text(
            0.5,
            0.5,
            message,
            ha="center",
            va="center",
            transform=ax.transAxes,
            color="#6b7280",
            fontsize=12,
        )
        ax.set_axis_off()
        self.ax3d = None
        self.ax2d = None
        self.canvas.draw_idle()

    # ---------- 3D 视角交互 ----------
    def render_left(self, size=800, aa=2):
        return render_textured_mesh(
            self.verts,
            self.tris,
            self.uv,
            size=size,
            elev=self.view_elev,
            azim=self.view_azim,
            aa=aa,
        )

    def update_left_image(self, size=380, aa=1, blit=False):
        if self.verts is None or self.ax3d is None:
            return
        if self.ax3d not in self.figure.axes or not self.ax3d.images:
            return
        img = self.render_left(size=size, aa=aa)
        image = self.ax3d.images[0]
        image.set_data(img)
        image.set_extent((0, 1, 0, 1))
        self._left_image = img
        if blit and self._drag_bg is not None:
            self.canvas.restore_region(self._drag_bg)
            self.ax3d.draw_artist(image)
            self.canvas.blit(self.ax3d.bbox)
        else:
            self.canvas.draw_idle()

    def on_mouse_press(self, event):
        if (
            self.verts is None
            or event.button != 1
            or event.inaxes is not self.ax3d
            or getattr(self.toolbar, "mode", "")
        ):
            return
        self._drag = {
            "x": event.x,
            "y": event.y,
            "elev": self.view_elev,
            "azim": self.view_azim,
        }
        try:
            self._drag_bg = self.canvas.copy_from_bbox(self.ax3d.bbox)
        except Exception:
            self._drag_bg = None
        self.canvas.setCursor(Qt.ClosedHandCursor)

    def on_mouse_move(self, event):
        if self._drag is None or self.ax3d is None:
            return
        dx = event.x - self._drag["x"]
        dy = event.y - self._drag["y"]
        self.view_azim = self._drag["azim"] - dx * 0.45
        self.view_elev = max(
            -85.0, min(85.0, self._drag["elev"] - dy * 0.45)
        )
        self.update_left_image(size=300, aa=1, blit=True)

    def on_mouse_release(self, event):
        if self._drag is None:
            return
        self._drag = None
        self._drag_bg = None
        self.canvas.setCursor(Qt.ArrowCursor)
        if self.verts is not None:
            self.update_left_image(size=800, aa=2)

    def draw_scene(self, verts, tris, uv):
        self.figure.clear()
        self.figure.set_layout_engine("constrained")
        self._drag = None
        self._drag_bg = None

        # 左：3D 三角网格（展开后映射棋盘格，视角保持当前拖动角度）
        ax3d = self.figure.add_subplot(1, 2, 1)
        img = render_textured_mesh(
            verts,
            tris,
            uv,
            size=800,
            elev=self.view_elev,
            azim=self.view_azim,
            aa=2,
        )
        self._left_image = img
        ax3d.imshow(
            img, extent=(0, 1, 0, 1), origin="upper", interpolation="bilinear"
        )
        ax3d.set_xlim(0, 1)
        ax3d.set_ylim(0, 1)
        ax3d.set_aspect("equal")
        ax3d.set_axis_off()
        name = self.current_obj.name if self.current_obj else "OBJ 模型"
        left_title = (
            "棋盘格纹理映射到 3D 网格" if uv is not None else "原始 3D 三角网格（可拖动旋转）"
        )
        ax3d.set_title(f"{left_title}（{name}）", fontsize=11)
        self.ax3d = ax3d

        # 右：Tutte 参数化结果
        ax2d = self.figure.add_subplot(1, 2, 2)
        self.ax2d = ax2d
        if uv is None:
            ax2d.text(
                0.5,
                0.5,
                "点击「运行 Tutte 参数化」查看展平结果",
                ha="center",
                va="center",
                transform=ax2d.transAxes,
                color="#6b7280",
                fontsize=12,
            )
            ax2d.set_axis_off()
        else:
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
                uv[:, 0],
                uv[:, 1],
                tris,
                color="#f8fafc",
                linewidth=0.9,
                alpha=0.9,
                zorder=1,
            )
            ax2d.triplot(
                uv[:, 0],
                uv[:, 1],
                tris,
                color="#0f172a",
                linewidth=0.5,
                alpha=0.95,
                zorder=1.5,
            )
            ax2d.add_patch(
                Circle((0, 0), 1.0, fill=False, color="crimson", linewidth=1.5, zorder=2)
            )
            ax2d.set_aspect("equal")
            ax2d.set_xlim(-1.2, 1.2)
            ax2d.set_ylim(-1.2, 1.2)
            ax2d.set_xlabel("u")
            ax2d.set_ylabel("v")
            ax2d.set_title(
                "Tutte 参数化：黑白棋盘格纹理，内部顶点 = 邻居平均（$k_{ij} \\equiv 1$）",
                fontsize=11,
            )

        self.canvas.draw_idle()


def main():
    app = QApplication(sys.argv)
    window = TutteWindow()
    window.show()
    sys.exit(app.exec_())


if __name__ == "__main__":
    main()
