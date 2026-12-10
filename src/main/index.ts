import * as fs from "fs";
import * as path from "path";
import {
  app,
  BrowserWindow,
  ipcMain,
  dialog,
  globalShortcut,
  Menu,
  shell,
  screen as electronScreen
} from "electron";
import {
  CaptureConfig,
  DEFAULT_CONFIG,
  ProgressPayload,
  PickCropResult,
  ScreenPoint
} from "./types";
import { CaptureEngine } from "./captureEngine";
import { performPageTurn, disposeInputHelpers } from "./turnPage";
import { resolvePromptGuidePath } from "./pdfAndOcr";
import { getDisplaysInfo, captureDisplayFrame } from "./screenCapture";

let mainWindow: BrowserWindow | null = null;
let overlayWindows: BrowserWindow[] = [];
let currentConfig: CaptureConfig = { ...DEFAULT_CONFIG };
let registeredHotkey: string | null = null;
let engineStartPending = false;
let cancelPendingStart = false;
const engine = new CaptureEngine();

function closeAllOverlays(): void {
  for (const w of overlayWindows) {
    if (w && !w.isDestroyed()) {
      w.close();
    }
  }
  overlayWindows = [];
}

function sendProgress(payload: ProgressPayload): void {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send("capture:progress", payload);
  }
}

function notifyDisplaysChanged(): void {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send("screen:displaysChanged", getDisplaysInfo());
  }
}

function registerGlobalToggleHotkey(accelerator: string): void {
  if (registeredHotkey) {
    try {
      globalShortcut.unregister(registeredHotkey);
    } catch {
      // ignore
    }
    registeredHotkey = null;
  }
  const trimmed = (accelerator || "").trim();
  if (!trimmed) return;
  try {
    const ok = globalShortcut.register(trimmed, () => {
      if (engine.running) {
        if (!engine.processingOutputs) {
          engine.stop();
          sendProgress({
            status: "stopping",
            message: "Đang dừng giai đoạn chụp; các ảnh đã chụp vẫn sẽ được xử lý...",
            currentPage: 0,
            maxPages: currentConfig.maxPages,
            countdownRemaining: 0,
            generatedFiles: []
          });
        }
      } else if (engineStartPending) {
        cancelPendingStart = true;
        sendProgress({
          status: "stopping",
          message: "Đang hủy yêu cầu bắt đầu trước khi chụp...",
          currentPage: 0,
          maxPages: currentConfig.maxPages,
          countdownRemaining: 0,
          generatedFiles: []
        });
      } else {
        void startEngineRun(currentConfig);
      }
    });
    if (ok) {
      registeredHotkey = trimmed;
    }
  } catch {
    // ignore invalid accelerator while typing
  }
}

async function startEngineRun(cfg: CaptureConfig): Promise<boolean> {
  // Chặn double-click/F8 liên tiếp trong khoảng thời gian đang thu nhỏ cửa sổ.
  if (engine.running || engineStartPending) return false;
  engineStartPending = true;
  cancelPendingStart = false;

  // Khi gửi phím, phải nhường focus cho trình đọc sách. Nếu không, phím Right/PageDown
  // có thể bị gửi vào chính cửa sổ Electron sau khi người dùng nhấn nút Bắt đầu.
  const shouldMinimize = Boolean(cfg.minimizeOnStart || cfg.turnMethod === "key");
  try {
    if (shouldMinimize && mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.minimize();
      await new Promise((resolve) => setTimeout(resolve, 450));
    }
    if (cancelPendingStart) {
      sendProgress({
        status: "idle",
        message: "Đã hủy trước khi bắt đầu chụp.",
        currentPage: 0,
        maxPages: cfg.maxPages,
        countdownRemaining: 0,
        generatedFiles: []
      });
      return false;
    }
    await engine.run(cfg, sendProgress);
    return true;
  } finally {
    engineStartPending = false;
    cancelPendingStart = false;
    if (shouldMinimize && mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.restore();
      mainWindow.focus();
    }
  }
}

function buildVietnameseMenu(): void {
  const template: Electron.MenuItemConstructorOptions[] = [
    {
      label: "Tệp",
      submenu: [
        {
          label: "Mở thư mục lưu kết quả",
          click: () => {
            if (currentConfig.outputDir && fs.existsSync(currentConfig.outputDir)) {
              void shell.openPath(currentConfig.outputDir);
            }
          }
        },
        {
          label: "Mở hướng dẫn Prompt biên tập CSV",
          click: () => {
            const p = resolvePromptGuidePath();
            if (p) void shell.openPath(p);
          }
        },
        { type: "separator" },
        { label: "Thoát", role: "quit" }
      ]
    },
    {
      label: "Chỉnh sửa",
      submenu: [
        { label: "Hoàn tác", role: "undo" },
        { label: "Làm lại", role: "redo" },
        { type: "separator" },
        { label: "Cắt", role: "cut" },
        { label: "Sao chép", role: "copy" },
        { label: "Dán", role: "paste" },
        { label: "Chọn tất cả", role: "selectAll" }
      ]
    },
    {
      label: "Xem",
      submenu: [
        { label: "Tải lại giao diện", role: "reload" },
        { label: "Mở công cụ kiểm tra (DevTools)", role: "toggleDevTools" },
        { type: "separator" },
        { label: "Kích thước gốc", role: "resetZoom" },
        { label: "Phóng to", role: "zoomIn" },
        { label: "Thu nhỏ", role: "zoomOut" }
      ]
    },
    {
      label: "Trợ giúp",
      submenu: [
        {
          label: "Giới thiệu phần mềm",
          click: () => {
            if (!mainWindow) return;
            void dialog.showMessageBox(mainWindow, {
              type: "info",
              title: "Giới thiệu",
              message: "Chụp Sách Tự Động & OCR (Phiên bản 1.1.0-alpha.1)",
              detail:
                "Hỗ trợ đa màn hình (màn hình chính & màn hình rời), tự động lật trang, chờ khung hình ổn định, OCR Nhật/Việt/Anh, gộp & chia PDF và xuất prompt biên tập CSV."
            });
          }
        }
      ]
    }
  ];

  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function createMainWindow(): void {
  if (!currentConfig.outputDir) {
    currentConfig.outputDir = path.join(app.getPath("documents"), "BookCaptureOutput");
    fs.mkdirSync(currentConfig.outputDir, { recursive: true });
  }
  if (!currentConfig.displayId) {
    currentConfig.displayId = String(electronScreen.getPrimaryDisplay().id);
  }

  const iconPng = path.join(app.getAppPath(), "assets", "icons", "camera.png");
  const iconIco = path.join(app.getAppPath(), "assets", "icons", "camera.ico");
  const iconPath = fs.existsSync(iconPng) ? iconPng : fs.existsSync(iconIco) ? iconIco : undefined;

  mainWindow = new BrowserWindow({
    width: 1060,
    height: 820,
    minWidth: 880,
    minHeight: 680,
    title: "Chụp Sách Tự Động & OCR",
    ...(iconPath ? { icon: iconPath } : {}),
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  buildVietnameseMenu();

  const htmlPath = path.join(__dirname, "..", "renderer", "index.html");
  void mainWindow.loadFile(htmlPath);
  registerGlobalToggleHotkey(currentConfig.hotkeyToggle);

  electronScreen.on("display-added", notifyDisplaysChanged);
  electronScreen.on("display-removed", notifyDisplaysChanged);
  electronScreen.on("display-metrics-changed", notifyDisplaysChanged);

  mainWindow.on("closed", () => {
    mainWindow = null;
  });
}

// Mở lớp phủ chọn khung ĐỒNG THỜI trên TẤT CẢ màn hình đang kết nối
function openCropOverlaysAllDisplays(): Promise<PickCropResult | null> {
  return new Promise((resolve) => {
    closeAllOverlays();
    const displays = getDisplaysInfo();
    let settled = false;

    const finish = (result: PickCropResult | null): void => {
      if (settled) return;
      settled = true;
      ipcMain.removeAllListeners("overlay:cropDone");
      closeAllOverlays();
      resolve(result);
    };

    ipcMain.on(
      "overlay:cropDone",
      (
        _event,
        payload: { displayId: string; x: number; y: number; width: number; height: number } | null
      ) => {
        if (!payload) {
          finish(null);
          return;
        }
        const disp = displays.find((d) => d.id === payload.displayId);
        if (!disp) {
          finish(null);
          return;
        }
        const scale = disp.scaleFactor || 1;
        finish({
          displayId: disp.id,
          cropRect: {
            x: Math.round(payload.x * scale),
            y: Math.round(payload.y * scale),
            width: Math.round(payload.width * scale),
            height: Math.round(payload.height * scale),
            sourceWidth: disp.physicalWidth,
            sourceHeight: disp.physicalHeight
          }
        });
      }
    );

    for (const disp of displays) {
      const win = new BrowserWindow({
        x: disp.bounds.x,
        y: disp.bounds.y,
        width: disp.bounds.width,
        height: disp.bounds.height,
        frame: false,
        transparent: true,
        alwaysOnTop: true,
        skipTaskbar: true,
        resizable: false,
        movable: false,
        fullscreenable: false,
        webPreferences: {
          nodeIntegration: true,
          contextIsolation: false
        }
      });

      // Đảm bảo phủ đúng màn hình phụ khi Windows có nhiều DPI khác nhau
      win.setBounds(disp.bounds);

      const safeLabel = disp.label.replace(/</g, "&lt;").replace(/>/g, "&gt;");
      const safeId = JSON.stringify(disp.id);
      const html = `<!DOCTYPE html>
<html lang="vi">
<head>
<meta charset="UTF-8" />
<style>
  html, body { margin: 0; padding: 0; width: 100%; height: 100%; overflow: hidden; background: rgba(15, 23, 42, 0.28); cursor: crosshair; user-select: none; }
  #hint { position: fixed; top: 18px; left: 50%; transform: translateX(-50%); background: #0f172a; color: #f8fafc; padding: 10px 18px; border-radius: 10px; font-family: "Segoe UI", sans-serif; font-size: 13px; border: 1px solid #38bdf8; box-shadow: 0 4px 16px rgba(0,0,0,0.45); white-space: nowrap; }
  #box { position: fixed; border: 2px solid #38bdf8; background: rgba(56, 189, 248, 0.18); display: none; }
</style>
</head>
<body>
  <div id="hint">${safeLabel} — Kéo chuột chọn khung trang sách (ESC để huỷ)</div>
  <div id="box"></div>
  <script>
    const { ipcRenderer } = require("electron");
    const displayId = ${safeId};
    const box = document.getElementById("box");
    const hint = document.getElementById("hint");
    let startX = 0, startY = 0, dragging = false;

    window.addEventListener("keydown", (e) => {
      if (e.key === "Escape") ipcRenderer.send("overlay:cropDone", null);
    });
    window.addEventListener("mousedown", (e) => {
      if (e.button !== 0) return;
      dragging = true;
      startX = e.clientX;
      startY = e.clientY;
      box.style.left = startX + "px";
      box.style.top = startY + "px";
      box.style.width = "0px";
      box.style.height = "0px";
      box.style.display = "block";
    });
    window.addEventListener("mousemove", (e) => {
      if (!dragging) return;
      const x = Math.min(startX, e.clientX);
      const y = Math.min(startY, e.clientY);
      const w = Math.abs(e.clientX - startX);
      const h = Math.abs(e.clientY - startY);
      box.style.left = x + "px";
      box.style.top = y + "px";
      box.style.width = w + "px";
      box.style.height = h + "px";
      hint.textContent = "Đang chọn vùng: " + Math.round(w) + " × " + Math.round(h) + " (nhả chuột để xác nhận, ESC để huỷ)";
    });
    window.addEventListener("mouseup", (e) => {
      if (!dragging) return;
      dragging = false;
      const x = Math.round(Math.min(startX, e.clientX));
      const y = Math.round(Math.min(startY, e.clientY));
      const width = Math.round(Math.abs(e.clientX - startX));
      const height = Math.round(Math.abs(e.clientY - startY));
      ipcRenderer.send("overlay:cropDone", width > 5 && height > 5 ? { displayId, x, y, width, height } : null);
    });
  </script>
</body>
</html>`;

      void win.loadURL("data:text/html;charset=utf-8," + encodeURIComponent(html));
      overlayWindows.push(win);
    }
  });
}

// Mở lớp phủ chọn điểm click ĐỒNG THỜI trên TẤT CẢ màn hình đang kết nối
function openPointPickerAllDisplays(): Promise<ScreenPoint | null> {
  return new Promise((resolve) => {
    closeAllOverlays();
    const displays = getDisplaysInfo();
    let settled = false;

    const finish = (pt: ScreenPoint | null): void => {
      if (settled) return;
      settled = true;
      ipcMain.removeAllListeners("overlay:pointDone");
      closeAllOverlays();
      resolve(pt);
    };

    ipcMain.on(
      "overlay:pointDone",
      (_event, payload: { displayId: string; x: number; y: number } | null) => {
        if (!payload) {
          finish(null);
          return;
        }
        const disp = displays.find((d) => d.id === payload.displayId);
        if (!disp) {
          finish(null);
          return;
        }
        // Quy đổi từ toạ độ DIP trên màn hình tương ứng sang toạ độ vật lý Windows chuẩn đa màn hình
        const globalDip = {
          x: Math.round(disp.bounds.x + payload.x),
          y: Math.round(disp.bounds.y + payload.y)
        };
        const phys = electronScreen.dipToScreenPoint(globalDip);
        const shortLabel = disp.label.split("—")[0].trim();
        finish({
          x: Math.round(phys.x),
          y: Math.round(phys.y),
          displayId: disp.id,
          displayLabel: shortLabel
        });
      }
    );

    for (const disp of displays) {
      const win = new BrowserWindow({
        x: disp.bounds.x,
        y: disp.bounds.y,
        width: disp.bounds.width,
        height: disp.bounds.height,
        frame: false,
        transparent: true,
        alwaysOnTop: true,
        skipTaskbar: true,
        resizable: false,
        movable: false,
        fullscreenable: false,
        webPreferences: {
          nodeIntegration: true,
          contextIsolation: false
        }
      });

      win.setBounds(disp.bounds);

      const safeLabel = disp.label.replace(/</g, "&lt;").replace(/>/g, "&gt;");
      const safeId = JSON.stringify(disp.id);
      const html = `<!DOCTYPE html>
<html lang="vi">
<head>
<meta charset="UTF-8" />
<style>
  html, body { margin: 0; padding: 0; width: 100%; height: 100%; overflow: hidden; background: rgba(15, 23, 42, 0.22); cursor: crosshair; user-select: none; }
  #hint { position: fixed; top: 18px; left: 50%; transform: translateX(-50%); background: #0f172a; color: #f8fafc; padding: 10px 18px; border-radius: 10px; font-family: "Segoe UI", sans-serif; font-size: 13px; border: 1px solid #22c55e; box-shadow: 0 4px 16px rgba(0,0,0,0.45); white-space: nowrap; }
</style>
</head>
<body>
  <div id="hint">${safeLabel} — Click chuột trái vào nút "Trang sau" (ESC để huỷ)</div>
  <script>
    const { ipcRenderer } = require("electron");
    const displayId = ${safeId};
    window.addEventListener("keydown", (e) => {
      if (e.key === "Escape") ipcRenderer.send("overlay:pointDone", null);
    });
    window.addEventListener("mousedown", (e) => {
      if (e.button === 0) {
        ipcRenderer.send("overlay:pointDone", { displayId, x: e.clientX, y: e.clientY });
      }
    });
  </script>
</body>
</html>`;

      void win.loadURL("data:text/html;charset=utf-8," + encodeURIComponent(html));
      overlayWindows.push(win);
    }
  });
}

ipcMain.handle("config:get", () => currentConfig);

ipcMain.handle("config:set", (_event, cfg: CaptureConfig) => {
  currentConfig = { ...currentConfig, ...cfg };
  registerGlobalToggleHotkey(currentConfig.hotkeyToggle);
  return currentConfig;
});

ipcMain.handle("config:saveFile", async (_event, cfg: CaptureConfig) => {
  currentConfig = { ...currentConfig, ...cfg };
  if (!mainWindow) return null;
  const res = await dialog.showSaveDialog(mainWindow, {
    title: "Lưu cấu hình chụp sách",
    defaultPath: path.join(currentConfig.outputDir || app.getPath("documents"), "cau-hinh-chup-sach.json"),
    filters: [{ name: "Tệp cấu hình JSON", extensions: ["json"] }]
  });
  if (res.canceled || !res.filePath) return null;
  fs.writeFileSync(res.filePath, JSON.stringify(currentConfig, null, 2), "utf-8");
  return res.filePath;
});

ipcMain.handle("config:loadFile", async () => {
  if (!mainWindow) return null;
  const res = await dialog.showOpenDialog(mainWindow, {
    title: "Mở tệp cấu hình",
    filters: [{ name: "Tệp cấu hình JSON", extensions: ["json"] }],
    properties: ["openFile"]
  });
  if (res.canceled || !res.filePaths[0]) return null;
  const raw = fs.readFileSync(res.filePaths[0], "utf-8");
  const parsed = JSON.parse(raw) as Partial<CaptureConfig>;
  currentConfig = { ...DEFAULT_CONFIG, ...parsed };
  registerGlobalToggleHotkey(currentConfig.hotkeyToggle);
  return currentConfig;
});

ipcMain.handle("screen:getDisplays", () => getDisplaysInfo());

ipcMain.handle("dialog:selectOutputDir", async () => {
  if (!mainWindow) return null;
  const res = await dialog.showOpenDialog(mainWindow, {
    title: "Chọn thư mục lưu ảnh, PDF và OCR",
    properties: ["openDirectory", "createDirectory"]
  });
  if (res.canceled || !res.filePaths[0]) return null;
  currentConfig.outputDir = res.filePaths[0];
  return currentConfig.outputDir;
});

ipcMain.handle("shell:openOutputDir", async (_event, dir?: string) => {
  const target = dir || currentConfig.outputDir;
  if (target && fs.existsSync(target)) {
    await shell.openPath(target);
    return true;
  }
  return false;
});

ipcMain.handle("shell:openPromptGuide", async () => {
  const p = resolvePromptGuidePath();
  if (p) {
    await shell.openPath(p);
    return true;
  }
  return false;
});

ipcMain.handle("screen:pickCropRect", async () => {
  if (mainWindow) mainWindow.minimize();
  await new Promise((r) => setTimeout(r, 250));
  const picked = await openCropOverlaysAllDisplays();
  if (mainWindow) {
    mainWindow.restore();
    mainWindow.focus();
  }
  if (picked) {
    currentConfig.displayId = picked.displayId;
    currentConfig.cropRect = picked.cropRect;
  }
  return picked;
});

ipcMain.handle("screen:pickClickPoint", async () => {
  if (mainWindow) mainWindow.minimize();
  await new Promise((r) => setTimeout(r, 250));
  const pt = await openPointPickerAllDisplays();
  if (mainWindow) {
    mainWindow.restore();
    mainWindow.focus();
  }
  return pt;
});

ipcMain.handle("capture:testShot", async (_event, cfg: CaptureConfig) => {
  currentConfig = { ...currentConfig, ...cfg };
  try {
    const outDir = currentConfig.outputDir || path.join(app.getPath("documents"), "BookCaptureOutput");
    fs.mkdirSync(outDir, { recursive: true });
    const shouldMinimize = Boolean(cfg.minimizeOnStart || cfg.turnMethod === "key");
    if (shouldMinimize && mainWindow) mainWindow.minimize();
    await new Promise((r) => setTimeout(r, 450));
    const png = await captureDisplayFrame(currentConfig.displayId, currentConfig.cropRect);
    const testPath = path.join(outDir, "_anh_chup_thu.png");
    fs.writeFileSync(testPath, png);
    if (shouldMinimize && mainWindow) {
      mainWindow.restore();
      mainWindow.focus();
    }
    return { ok: true, filePath: testPath };
  } catch (err: unknown) {
    if ((cfg.minimizeOnStart || cfg.turnMethod === "key") && mainWindow) {
      mainWindow.restore();
      mainWindow.focus();
    }
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
});

ipcMain.handle("capture:testTurn", async (_event, cfg: CaptureConfig) => {
  currentConfig = { ...currentConfig, ...cfg };
  try {
    const shouldMinimize = Boolean(cfg.minimizeOnStart || cfg.turnMethod === "key");
    if (shouldMinimize && mainWindow) mainWindow.minimize();
    await new Promise((r) => setTimeout(r, 450));
    await performPageTurn(currentConfig);
    await new Promise((r) => setTimeout(r, 250));
    if (shouldMinimize && mainWindow) {
      mainWindow.restore();
      mainWindow.focus();
    }
    return { ok: true };
  } catch (err: unknown) {
    if ((cfg.minimizeOnStart || cfg.turnMethod === "key") && mainWindow) {
      mainWindow.restore();
      mainWindow.focus();
    }
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
});

ipcMain.handle("capture:start", async (_event, cfg: CaptureConfig) => {
  currentConfig = { ...currentConfig, ...cfg };
  registerGlobalToggleHotkey(currentConfig.hotkeyToggle);
  return startEngineRun(currentConfig);
});

ipcMain.handle("capture:stop", () => {
  if (engineStartPending && !engine.running) {
    cancelPendingStart = true;
    return true;
  }
  if (engine.processingOutputs) return false;
  if (!engine.running) return false;
  engine.stop();
  return true;
});

app.whenReady().then(() => {
  createMainWindow();
});

app.on("will-quit", () => {
  globalShortcut.unregisterAll();
  disposeInputHelpers();
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    app.quit();
  }
});
