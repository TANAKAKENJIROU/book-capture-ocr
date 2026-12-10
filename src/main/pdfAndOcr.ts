import * as fs from "fs";
import * as path from "path";
import { app } from "electron";
import { PDFDocument } from "pdf-lib";
import { createWorker, PSM } from "tesseract.js";
import sharp from "sharp";

type AnswerOcrStatus = "detected" | "needs_review" | "missing";

type AnswerOcrDiagnostic = {
  pageNumber: number;
  status: AnswerOcrStatus;
  markerFound: boolean;
  optionFound: boolean;
  answerComplete: boolean;
  optionsFound: string[];
  confidence: number | null;
  text: string;
  error?: string;
};

type AnswerOcrWorker = Awaited<ReturnType<typeof createWorker>>;

const ANSWER_PAGE_HINT_RE =
  /(?:解答|解説|正解|正答|回答|answer|solution|đáp\s*án)/i;

const ANSWER_MARKER_RE =
  /(?:正解|正答|回答|答え|correct\s*answer|answer\s*key|answer\s*[:：]|đáp\s*án)/i;

const ANSWER_OPTION_RE =
  /(?:^|[\s　])([A-FＡ-Ｆ])[\s　]*[.．、:：)]/gm;

const ANSWER_SECTION_END_RE =
  /(?:出\s*題\s*分\s*野|解\s*説|explanation)/i;

async function runAnswerRegionOcr(
  worker: AnswerOcrWorker,
  imageBytes: Buffer,
  pageText: string,
  pageNumber: number,
  onLog: (message: string) => void
): Promise<AnswerOcrDiagnostic | null> {
  if (!ANSWER_PAGE_HINT_RE.test(pageText)) return null;

  onLog(
    "Trang " + pageNumber +
    ": phát hiện trang giải đáp; đang OCR bổ sung vùng đáp án ở đầu trang..."
  );

  try {
    const meta = await sharp(imageBytes).metadata();
    const imageWidth = meta.width ?? 0;
    const imageHeight = meta.height ?? 0;

    if (imageWidth < 100 || imageHeight < 100) {
      return {
        pageNumber,
        status: "needs_review",
        markerFound: false,
        optionFound: false,
        answerComplete: false,
        optionsFound: [],
        confidence: null,
        text: "",
        error: "Kích thước ảnh không hợp lệ để cắt vùng đáp án."
      };
    }

    // Cắt vùng đầu trang: x=4%, y=8%, rộng=93%, cao=35%.
    // Phóng đại 2 lần và tăng tương phản trước khi OCR.
    const left = Math.max(0, Math.floor(imageWidth * 0.04));
    const top = Math.max(0, Math.floor(imageHeight * 0.08));
    const cropWidth = Math.max(
      1,
      Math.min(imageWidth - left, Math.floor(imageWidth * 0.93))
    );
    const cropHeight = Math.max(
      1,
      Math.min(imageHeight - top, Math.floor(imageHeight * 0.35))
    );

    const answerCrop = await sharp(imageBytes)
      .extract({ left, top, width: cropWidth, height: cropHeight })
      .resize({ width: cropWidth * 2, kernel: sharp.kernel.lanczos3 })
      .grayscale()
      .linear(1.25, -18)
      .sharpen()
      .png()
      .toBuffer();

    let answerResult: Awaited<ReturnType<AnswerOcrWorker["recognize"]>>;

    try {
      await worker.setParameters({
        tessedit_pageseg_mode: PSM.SINGLE_BLOCK
      });
      answerResult = await worker.recognize(answerCrop);
    } finally {
      // Phục hồi chế độ OCR toàn trang.
      await worker.setParameters({
        tessedit_pageseg_mode: PSM.AUTO
      });
    }

    const text = (answerResult.data.text || "").trim();
    const markerMatch = ANSWER_MARKER_RE.exec(text);
    const markerFound = markerMatch !== null;

    let optionsFound: string[] = [];
    let answerComplete = false;

    if (markerMatch) {
      const textAfterMarker = text.slice(
        markerMatch.index + markerMatch[0].length
      );

      const sectionEndMatch =
        ANSWER_SECTION_END_RE.exec(textAfterMarker);

      const answerBody = sectionEndMatch
        ? textAfterMarker.slice(0, sectionEndMatch.index).trim()
        : textAfterMarker.trim();

      const optionPattern = new RegExp(
        ANSWER_OPTION_RE.source,
        ANSWER_OPTION_RE.flags
      );

      const optionSet = new Set<string>();
      let optionMatch: RegExpExecArray | null;

      while ((optionMatch = optionPattern.exec(answerBody)) !== null) {
        const label = optionMatch[1].toUpperCase().replace(
          /[Ａ-Ｆ]/g,
          (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xFEE0)
        );
        optionSet.add(label);
      }

      optionsFound = Array.from(optionSet);

      answerComplete =
        sectionEndMatch !== null &&
        optionsFound.length > 0 &&
        answerBody.length >= 4;
    }

    const optionFound = optionsFound.length > 0;

    const confidenceValue = Number(answerResult.data.confidence);
    const confidence = Number.isFinite(confidenceValue)
      ? Math.round(confidenceValue * 100) / 100
      : null;

    const status: AnswerOcrStatus = !text
      ? "missing"
      : markerFound && optionFound && answerComplete
        ? "detected"
        : "needs_review";

    return {
      pageNumber,
      status,
      markerFound,
      optionFound,
      answerComplete,
      optionsFound,
      confidence,
      text
    };
  } catch (error) {
    try {
      await worker.setParameters({
        tessedit_pageseg_mode: PSM.AUTO
      });
    } catch {
      // Không để lỗi OCR bổ sung làm hỏng OCR toàn trang.
    }

    return {
      pageNumber,
      status: "needs_review",
      markerFound: false,
      optionFound: false,
      answerComplete: false,
      optionsFound: [],
      confidence: null,
      text: "",
      error: error instanceof Error ? error.message : String(error)
    };
  }
}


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
  const answerDiagnostics: AnswerOcrDiagnostic[] = [];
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

          // OCR bổ sung chỉ chạy trên trang có dấu hiệu là trang giải đáp.
          const answerDiagnostic = await runAnswerRegionOcr(
            worker,
            imgBytes,
            pageText,
            globalPageNum,
            onLog
          );

          if (answerDiagnostic) {
            answerDiagnostics.push(answerDiagnostic);
          }

          const answerBlock = answerDiagnostic
            ? "\n--- OCR BỔ SUNG VÙNG ĐÁP ÁN (TRANG " +
              String(globalPageNum).padStart(4, "0") + "; " +
              answerDiagnostic.status + ") ---\n" +
              (answerDiagnostic.text ||
                "[Không đọc được vùng đáp án - cần kiểm tra ảnh gốc]") +
              "\n--- HẾT VÙNG ĐÁP ÁN ---"
            : "";

          const pageBlock =
            "--- TRANG " +
            String(globalPageNum).padStart(4, "0") +
            " ---\n" +
            pageText +
            answerBlock +
            "\n\n";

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

    if (ocrEnabled && answerDiagnostics.length > 0) {
      const answerReportPath = path.join(
        outputDir,
        bookBasename + "_answer_ocr.json"
      );

      fs.writeFileSync(
        answerReportPath,
        JSON.stringify(
          {
            generatedAt: new Date().toISOString(),
            totalAnswerPagesChecked: answerDiagnostics.length,
            detected: answerDiagnostics.filter(
              (item) => item.status === "detected"
            ).length,
            needsReview: answerDiagnostics.filter(
              (item) => item.status === "needs_review"
            ).length,
            missing: answerDiagnostics.filter(
              (item) => item.status === "missing"
            ).length,
            pages: answerDiagnostics
          },
          null,
          2
        ),
        "utf-8"
      );

      createdFiles.push(answerReportPath);

      onLog(
        "Đã tạo báo cáo OCR vùng đáp án: " +
        path.basename(answerReportPath)
      );
    }

    if (ocrEnabled) {
      onLog("Đã hoàn tất OCR toàn bộ " +
        imagePaths.length +
        " trang. Văn bản đã được ghi liên tục vào một file: " +
        path.basename(txtPath));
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
