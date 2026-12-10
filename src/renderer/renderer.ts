(function () {
  let state: CaptureConfig;
  let displays: DisplayInfo[] = [];

  function $(id: string): HTMLElement {
    const el = document.getElementById(id);
    if (!el) throw new Error("Không tìm thấy phần tử: " + id);
    return el;
  }

  function renderDisplays(): void {
    const sel = $("displaySelect") as HTMLSelectElement;
    sel.innerHTML = "";
    displays.forEach((d: DisplayInfo) => {
      const opt = document.createElement("option");
      opt.value = d.id;
      opt.textContent = d.label;
      sel.appendChild(opt);
    });

    if (state.displayId && displays.some((d) => d.id === state.displayId)) {
      sel.value = state.displayId;
    } else if (displays.length > 0) {
      const primary = displays.find((d) => d.isPrimary) || displays[0];
      state.displayId = primary.id;
      sel.value = primary.id;
    }
  }

  function renderPoints(): void {
    const box = $("pointsList");
    box.innerHTML = "";
    if (!state.clickPoints || state.clickPoints.length === 0) {
      box.textContent = "Chưa có điểm click nào.";
      return;
    }
    state.clickPoints.forEach((p: ScreenPoint, idx: number) => {
      const row = document.createElement("div");
      row.className = "point-item";

      const dispTag = p.displayLabel ? `[${p.displayLabel}] ` : "";
      const span = document.createElement("span");
      span.textContent = `Điểm #${idx + 1}: ${dispTag}(X=${p.x}, Y=${p.y})`;

      const delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "danger small";
      delBtn.textContent = "Xoá";
      delBtn.addEventListener("click", () => {
        state.clickPoints.splice(idx, 1);
        renderPoints();
      });

      row.appendChild(span);
      row.appendChild(delBtn);
      box.appendChild(row);
    });
  }

  function syncUiFromState(): void {
    renderDisplays();

    const activeDisp = displays.find((d) => d.id === state.displayId);
    const dispShort = activeDisp ? activeDisp.label.split("—")[0].trim() : "Màn hình chính";

    const cropInfo = $("cropInfo");
    cropInfo.textContent = state.cropRect
      ? `${dispShort} — Khung: ${state.cropRect.width} × ${state.cropRect.height} px tại (${state.cropRect.x}, ${state.cropRect.y})`
      : `${dispShort} — Chụp toàn màn hình`;

    const turnMethod = $("turnMethod") as HTMLSelectElement;
    turnMethod.value = state.turnMethod;
    $("keyOptions").style.display = state.turnMethod === "key" ? "block" : "none";
    $("clickOptions").style.display = state.turnMethod === "click" ? "block" : "none";

    ($("turnKey") as HTMLSelectElement).value = state.turnKey;
    ($("clickDelayMs") as HTMLInputElement).value = String(state.clickDelayMs);
    renderPoints();

    ($("maxPages") as HTMLInputElement).value = String(state.maxPages);
    ($("pdfChunkSize") as HTMLInputElement).value = String(state.pdfChunkSize);
    ($("keepImages") as HTMLInputElement).checked = state.keepImagesAfterMerge;
    ($("ocrEnabled") as HTMLInputElement).checked = state.ocrEnabled;
    ($("minimizeOnStart") as HTMLInputElement).checked = Boolean(state.minimizeOnStart);

    document.querySelectorAll<HTMLInputElement>(".ocrLang").forEach((cb) => {
      cb.checked = state.ocrLanguages.includes(cb.value);
    });

    ($("outputDir") as HTMLInputElement).value = state.outputDir;
    ($("countdownSeconds") as HTMLInputElement).value = String(state.countdownSeconds);
    ($("hotkeyToggle") as HTMLInputElement).value = state.hotkeyToggle;
  }

  function collectUiToState(): CaptureConfig {
    const selectedLangs = Array.from(document.querySelectorAll<HTMLInputElement>(".ocrLang"))
      .filter((cb) => cb.checked)
      .map((cb) => cb.value);

    const sel = $("displaySelect") as HTMLSelectElement;
    state = {
      ...state,
      displayId: sel.value || state.displayId,
      turnMethod: ($("turnMethod") as HTMLSelectElement).value as TurnMethod,
      turnKey: ($("turnKey") as HTMLSelectElement).value as TurnKeyName,
      clickDelayMs: Math.max(20, Number(($("clickDelayMs") as HTMLInputElement).value) || 120),
      maxPages: Math.max(0, Number(($("maxPages") as HTMLInputElement).value) || 0),
      pdfChunkSize: Math.max(1, Number(($("pdfChunkSize") as HTMLInputElement).value) || 50),
      keepImagesAfterMerge: ($("keepImages") as HTMLInputElement).checked,
      ocrEnabled: ($("ocrEnabled") as HTMLInputElement).checked,
      ocrLanguages: selectedLangs.length ? selectedLangs : ["jpn", "vie", "eng"],
      countdownSeconds: Math.max(0, Number(($("countdownSeconds") as HTMLInputElement).value) || 0),
      hotkeyToggle: ($("hotkeyToggle") as HTMLInputElement).value.trim() || "F8",
      minimizeOnStart: ($("minimizeOnStart") as HTMLInputElement).checked
    };
    return state;
  }

  async function init(): Promise<void> {
    const api = window.bookApi;
    displays = await api.getDisplays();
    state = await api.getConfig();
    syncUiFromState();

    api.onDisplaysChanged((nextDisplays: DisplayInfo[]) => {
      displays = nextDisplays;
      syncUiFromState();
      $("statusText").textContent = `Đã phát hiện ${displays.length} màn hình kết nối.`;
    });

    $("btnRefreshDisplays").addEventListener("click", async () => {
      displays = await api.getDisplays();
      syncUiFromState();
      $("statusText").textContent = `Đã làm mới danh sách: tìm thấy ${displays.length} màn hình.`;
    });

    $("displaySelect").addEventListener("change", async () => {
      const nextId = ($("displaySelect") as HTMLSelectElement).value;
      if (nextId !== state.displayId) {
        state.displayId = nextId;
        state.cropRect = null; // Đặt lại khung khi đổi sang màn hình khác kích thước
      }
      await api.setConfig(collectUiToState());
      syncUiFromState();
    });

    $("btnPickCrop").addEventListener("click", async () => {
      const picked = await api.pickCropRect();
      if (picked) {
        state.displayId = picked.displayId;
        state.cropRect = picked.cropRect;
        syncUiFromState();
      }
    });

    $("btnResetCrop").addEventListener("click", async () => {
      state.cropRect = null;
      await api.setConfig(collectUiToState());
      syncUiFromState();
    });

    $("turnMethod").addEventListener("change", () => {
      collectUiToState();
      syncUiFromState();
    });

    $("btnAddPoint").addEventListener("click", async () => {
      const pt = await api.pickClickPoint();
      if (pt) {
        state.clickPoints.push(pt);
        await api.setConfig(collectUiToState());
        syncUiFromState();
      }
    });

    $("btnClearPoints").addEventListener("click", async () => {
      state.clickPoints = [];
      await api.setConfig(collectUiToState());
      syncUiFromState();
    });

    $("btnTestShot").addEventListener("click", async () => {
      $("statusText").textContent = "Đang chụp thử 1 ảnh trên màn hình đã chọn...";
      const res = await api.testCapture(collectUiToState());
      $("statusText").textContent = res.ok
        ? "Chụp thử thành công! Ảnh lưu tại: " + (res.filePath || "")
        : "Chụp thử thất bại: " + (res.error || "Lỗi không xác định");
    });

    $("btnTestTurn").addEventListener("click", async () => {
      $("statusText").textContent = "Đang thử lật 1 trang...";
      const res = await api.testPageTurn(collectUiToState());
      $("statusText").textContent = res.ok
        ? "Đã gửi lệnh thử lật 1 trang thành công."
        : "Không thử lật được: " + (res.error || "Lỗi không xác định");
    });

    $("btnSelectDir").addEventListener("click", async () => {
      const dir = await api.selectOutputDir();
      if (dir) {
        state.outputDir = dir;
        syncUiFromState();
      }
    });

    $("btnOpenDir").addEventListener("click", async () => {
      await api.openOutputDir(state.outputDir);
    });

    $("btnOpenPrompt").addEventListener("click", async () => {
      await api.openPromptGuide();
    });

    $("btnSaveCfg").addEventListener("click", async () => {
      const savedPath = await api.saveConfigFile(collectUiToState());
      if (savedPath) {
        $("statusText").textContent = "Đã lưu cấu hình tại: " + savedPath;
      }
    });

    $("btnLoadCfg").addEventListener("click", async () => {
      const loaded = await api.loadConfigFile();
      if (loaded) {
        state = loaded;
        syncUiFromState();
        $("statusText").textContent = "Đã nạp cấu hình thành công.";
      }
    });

    $("hotkeyToggle").addEventListener("change", async () => {
      await api.setConfig(collectUiToState());
      $("statusText").textContent = "Đã cập nhật phím tắt toàn cục: " + state.hotkeyToggle;
    });

    $("btnStart").addEventListener("click", async () => {
      const filesOut = $("filesOut");
      filesOut.style.display = "none";
      filesOut.textContent = "";
      const started = await api.startCapture(collectUiToState());
      if (!started) {
        $("statusText").textContent = "Một phiên chụp đang chạy hoặc đang khởi động; không tạo phiên trùng.";
      }
    });

    $("btnStop").addEventListener("click", async () => {
      const stopped = await api.stopCapture();
      $("statusText").textContent = stopped
        ? "Đang gửi yêu cầu dừng chụp; các ảnh đã chụp vẫn sẽ được xử lý..."
        : "Đang xử lý OCR/PDF hoặc hiện không có phiên chụp; giai đoạn OCR/PDF không thể hủy giữa chừng.";
    });

    api.onProgress((payload: ProgressPayload) => {
      $("statusText").textContent = payload.message;
      const bar = $("progressBar");
      if (payload.maxPages > 0) {
        const pct = Math.min(100, Math.round((payload.currentPage / payload.maxPages) * 100));
        bar.style.width = `${pct}%`;
      } else if (payload.status === "finished") {
        bar.style.width = "100%";
      } else if (payload.status === "running") {
        const visualPct = Math.min(92, 15 + payload.currentPage * 3);
        bar.style.width = `${visualPct}%`;
      } else {
        bar.style.width = "0%";
      }

      const filesOut = $("filesOut");
      if (payload.generatedFiles && payload.generatedFiles.length > 0) {
        filesOut.style.display = "block";
        filesOut.textContent = "Các tệp đã tạo:\n" + payload.generatedFiles.join("\n");
      }
    });
  }

  window.addEventListener("DOMContentLoaded", () => {
    void init();
  });
})();
