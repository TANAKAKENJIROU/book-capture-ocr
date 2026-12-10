import * as fs from "fs";
import * as path from "path";
import { app } from "electron";
import { PDFDocument } from "pdf-lib";
import { createWorker, PSM } from "tesseract.js";
import sharp from "sharp";

function findOfflineTessdataDir(languages: string[]): string | null {
  const candidates = [
    path.join(process.resourcesPath || "", "tessdata"),
    path.join(app.getAppPath(), "assets", "tessdata")
  ];
  for (const dir of candidates) {
    if (!fs.existsSync(dir)) continue;
    const hasAll = languages.every(
      (lang) =>
        fs.existsSync(path.join(dir, `${lang}.traineddata`)) ||
        fs.existsSync(path.join(dir, `${lang}.traineddata.gz`))
    );
    if (hasAll) return dir;
  }
  return null;
}

export function resolvePromptGuidePath(): string | null {
  const candidates = [
    path.join(process.resourcesPath || "", "prompts", "quiz_csv_prompt.md"),
    path.join(app.getAppPath(), "assets", "prompts", "quiz_csv_prompt.md")
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  return null;
}

export async function buildPdfAndOcrOutputs(options: {
  imagePaths: string[];
  outputDir: string;
  bookBasename: string;
  chunkSize: number;
  keepImages: boolean;
  ocrEnabled: boolean;
  ocrLanguages: string[];
  onLog: (msg: string) => void;
}): Promise<string[]> {
  const {
    imagePaths,
    outputDir,
    bookBasename,
    chunkSize,
    keepImages,
    ocrEnabled,
    ocrLanguages,
    onLog
  } = options;

  if (imagePaths.length === 0) {
    throw new Error("Không có ảnh trang nào để xử lý.");
  }

  const effectiveChunk = chunkSize > 0 ? chunkSize : imagePaths.length;
  const createdFiles: string[] = [];
  const txtPath = path.join(outputDir, `${bookBasename}_ocr.txt`);

  let worker: Awaited<ReturnType<typeof createWorker>> | null = null;

  try {
    // Giai đoạn OCR chỉ bắt đầu sau khi CaptureEngine đã chụp xong toàn bộ sách.
    // Tạo/ghi đè một file TXT duy nhất; từng trang sẽ được nối vào file ngay khi OCR xong.
    if (ocrEnabled) {
      fs.writeFileSync(txtPath, "", "utf-8");
      createdFiles.push(txtPath);
      onLog(`Đã tạo file văn bản duy nhất: ${path.basename(txtPath)}. Bắt đầu OCR và ghi nối tiếp từng trang...`);

      const langsArr = ocrLanguages.length > 0 ? ocrLanguages : ["jpn", "vie", "eng"];
      const langs = langsArr.join("+");
      const offlineDir = findOfflineTessdataDir(langsArr);
      const cacheDir = path.join(app.getPath("userData"), "tessdata-cache");
      fs.mkdirSync(cacheDir, { recursive: true });

      onLog(
        offlineDir
          ? `Đang khởi tạo OCR offline (${langs})...`
          : `Đang khởi tạo OCR (${langs}) — lần đầu có thể mất ít giây tải dữ liệu ngôn ngữ...`
      );

      worker = await createWorker(langs, 1, {
        ...(offlineDir ? { langPath: offlineDir } : {}),
        cachePath: cacheDir
      });
      await worker.setParameters({
        tessedit_pageseg_mode: PSM.AUTO
      });
    }

    // Đây là giai đoạn xử lý sau chụp: OCR lần lượt từng ảnh và tạo PDF theo từng nhóm.
    // Việc chia PDF không chia nhỏ file TXT; toàn bộ trang luôn ghi vào cùng txtPath.
    for (let start = 0; start < imagePaths.length; start += effectiveChunk) {
      const batch = imagePaths.slice(start, start + effectiveChunk);
      const partIndex = Math.floor(start / effectiveChunk) + 1;
      const totalParts = Math.ceil(imagePaths.length / effectiveChunk);
      const partSuffix =
        totalParts > 1
          ? `_phan${String(partIndex).padStart(2, "0")}_tren_${String(totalParts).padStart(2, "0")}`
          : "";
      const pdfFilePath = path.join(outputDir, `${bookBasename}${partSuffix}.pdf`);

      const pdfDoc = await PDFDocument.create();

      for (let i = 0; i < batch.length; i++) {
        const imgPath = batch[i];
        const globalPageNum = start + i + 1;
        const imgBytes = fs.readFileSync(imgPath);

        let embeddedSearchablePage = false;

        if (worker) {
          onLog(`Giai đoạn 2/2 — đang OCR trang ${globalPageNum}/${imagePaths.length}...`);
          const result = await worker.recognize(imgBytes, {}, { pdf: true });
          const pageText = (result.data.text || "").trim();

          // Ghi ngay sau mỗi trang OCR thành công, không giữ toàn bộ sách trong RAM.
          // Header trang giúp giữ đúng thứ tự và nhận biết trang kể cả khi trang không có chữ.
          const pageBlock = `--- TRANG ${String(globalPageNum).padStart(4, "0")} ---\n${pageText}\n\n`;
          fs.appendFileSync(txtPath, pageBlock, "utf-8");
          onLog(`Đã OCR và ghi nối tiếp trang ${globalPageNum}/${imagePaths.length} vào ${path.basename(txtPath)}.`);

          if (result.data.pdf && result.data.pdf.length > 0) {
            try {
              const singlePagePdf = await PDFDocument.load(new Uint8Array(result.data.pdf));
              const copiedPages = await pdfDoc.copyPages(
                singlePagePdf,
                singlePagePdf.getPageIndices()
              );
              for (const cp of copiedPages) {
                pdfDoc.addPage(cp);
              }
              embeddedSearchablePage = true;
            } catch {
              embeddedSearchablePage = false;
            }
          }
        }

        if (!embeddedSearchablePage) {
          const meta = await sharp(imgBytes).metadata();
          const width = meta.width ?? 1200;
          const height = meta.height ?? 1600;
          const pngImage = await pdfDoc.embedPng(imgBytes);
          const page = pdfDoc.addPage([width, height]);
          page.drawImage(pngImage, { x: 0, y: 0, width, height });
        }
      }

      const pdfBytes = await pdfDoc.save();
      fs.writeFileSync(pdfFilePath, pdfBytes);
      createdFiles.push(pdfFilePath);
      onLog(`Đã xuất PDF: ${path.basename(pdfFilePath)} (${batch.length} trang)`);
    }

    if (ocrEnabled) {
      onLog(`Đã hoàn tất OCR toàn bộ ${imagePaths.length} trang. Văn bản đã được ghi liên tục vào một file: ${path.basename(txtPath)}`);
    }

    const promptSrc = resolvePromptGuidePath();
    if (promptSrc) {
      const promptDest = path.join(outputDir, "PROMPT_BIEN_TAP_CSV.md");
      fs.copyFileSync(promptSrc, promptDest);
      createdFiles.push(promptDest);
    }

    if (!keepImages) {
      onLog("Đang xoá ảnh trang rời theo cấu hình...");
      for (const imgPath of imagePaths) {
        if (fs.existsSync(imgPath)) {
          fs.unlinkSync(imgPath);
        }
      }
    }

    return createdFiles;
  } finally {
    if (worker) {
      await worker.terminate();
    }
  }
}
