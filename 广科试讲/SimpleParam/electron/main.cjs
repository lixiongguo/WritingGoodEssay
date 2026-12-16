const { app, BrowserWindow, ipcMain, Menu } = require("electron");
const path = require("path");
const fs = require("fs/promises");

const MODELS_DIR = path.join(__dirname, "..", "models");

function createWindow() {
  const win = new BrowserWindow({
    width: 1280,
    height: 760,
    minWidth: 1000,
    minHeight: 640,
    title: "Tutte 参数化实验",
    backgroundColor: "#f3f4f6",
    show: false,
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  win.once("ready-to-show", () => win.show());
  win.loadFile(path.join(__dirname, "..", "renderer", "index.html"));
}

ipcMain.handle("models:list", async () => {
  try {
    const entries = await fs.readdir(MODELS_DIR, { withFileTypes: true });
    return entries
      .filter((e) => e.isFile() && e.name.toLowerCase().endsWith(".obj"))
      .map((e) => e.name)
      .sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase()));
  } catch {
    return [];
  }
});

ipcMain.handle("models:read", async (_event, name) => {
  if (
    typeof name !== "string" ||
    !name ||
    name.includes("/") ||
    name.includes("\\") ||
    name.includes("..") ||
    path.basename(name) !== name
  ) {
    throw new Error("非法模型文件名");
  }
  const full = path.join(MODELS_DIR, name);
  if (path.dirname(full) !== MODELS_DIR) {
    throw new Error("非法模型路径");
  }
  return fs.readFile(full, "utf8");
});

app.whenReady().then(() => {
  Menu.setApplicationMenu(null);
  createWindow();
  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
