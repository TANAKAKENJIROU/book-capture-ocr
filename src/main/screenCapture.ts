import { desktopCapturer, screen as electronScreen, Display } from "electron";
import { CropRect, DisplayInfo } from "./types";
import { normalizeAndCropPng } from "./imageUtils";

function withTimeout<T>(promise: Promise<T>, ms: number, errMsg: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(errMsg)), ms);
    promise
      .then((val) => {
        clearTimeout(timer);
        resolve(val);
      })
      .catch((err) => {
        clearTimeout(timer);
        reject(err);
      });
  });
}

export function getDisplaysInfo(): DisplayInfo[] {
  const primaryId = String(electronScreen.getPrimaryDisplay().id);
  const all = electronScreen.getAllDisplays();

  return all.map((d: Display, index: number) => {
    const id = String(d.id);
    const isPrimary = id === primaryId;
    const scale = d.scaleFactor || 1;
    const physW = Math.round(d.size.width * scale);
    const physH = Math.round(d.size.height * scale);
    const pct = Math.round(scale * 100);
    const roleText = isPrimary ? "Chính" : "Màn hình rời";
    const namePart = d.label ? ` - ${d.label}` : "";
    return {
      id,
      label: `Màn hình ${index + 1} (${roleText}${namePart}) — ${physW}×${physH} (${pct}%)`,
      isPrimary,
      width: d.size.width,
      height: d.size.height,
      physicalWidth: physW,
      physicalHeight: physH,
      scaleFactor: scale,
      bounds: { ...d.bounds }
    };
  });
}

export function resolveDisplay(displayId: string | null): { display: Display; index: number } {
  const all = electronScreen.getAllDisplays();
  if (displayId) {
    const idx = all.findIndex((d) => String(d.id) === String(displayId));
    if (idx >= 0) {
      return { display: all[idx], index: idx };
    }
  }
  const primary = electronScreen.getPrimaryDisplay();
  const primaryIdx = Math.max(
    0,
    all.findIndex((d) => d.id === primary.id)
  );
  return { display: primary, index: primaryIdx };
}

export async function captureDisplayFrame(
  displayId: string | null,
  cropRect: CropRect | null
): Promise<Buffer> {
  const { display, index } = resolveDisplay(displayId);
  const scale = display.scaleFactor || 1;
  const targetWidth = Math.max(1, Math.round(display.size.width * scale));
  const targetHeight = Math.max(1, Math.round(display.size.height * scale));

  const sources = await withTimeout(
    desktopCapturer.getSources({
      types: ["screen"],
      thumbnailSize: { width: targetWidth, height: targetHeight },
      fetchWindowIcons: false
    }),
    10000,
    "Hết thời gian chờ chụp màn hình (10 giây). Hãy kiểm tra quyền chụp màn hình hoặc thử chọn lại màn hình."
  );

  if (!sources || sources.length === 0) {
    throw new Error("Không tìm thấy nguồn màn hình nào để chụp.");
  }

  const targetIdStr = String(display.id);
  let matched = sources.find((s) => s.display_id && String(s.display_id) === targetIdStr);

  if (!matched) {
    matched = sources[index] ?? sources[0];
  }

  const pngBuf = matched.thumbnail.toPNG();
  if (!pngBuf || pngBuf.length < 100) {
    throw new Error(
      "Ảnh chụp màn hình bị trống. Nếu bạn đang mở sách có bảo vệ DRM hoặc cửa sổ bị che, hãy thử tắt tăng tốc phần cứng trong trình đọc."
    );
  }

  return normalizeAndCropPng(pngBuf, cropRect);
}
