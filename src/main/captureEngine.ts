import * as fs from "fs";
import * as path from "path";
import { CaptureConfig, ProgressPayload } from "./types";
import { toGrayscaleSample, computeDiffRatio, ImageMetrics } from "./imageUtils";
import { captureDisplayFrame } from "./screenCapture";
import { performPageTurn } from "./turnPage";
import { buildPdfAndOcrOutputs } from "./pdfAndOcr";

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Chỉ coi thao tác lật trang thành công khi:
 * 1) Ảnh mới khác ảnh trước khi lật; và
 * 2) Khung hình mới đã ổn định trong ít nhất 2 lần kiểm tra.
 * Nếu không thấy trang mới, vòng chụp kế tiếp sẽ thử gửi lệnh lật lại.
 */
async function waitForChangedPageToStabilize(
  displayId: string | null,
  cropRect: CaptureConfig["cropRect"],
  previousPage: ImageMetrics,
  pollMs: number,
  timeoutMs: number,
  duplicateThreshold: number,
  shouldAbort: () => boolean
): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  let previousSample = previousPage;
  let changedFromPreviousPage = false;
  let stableStreak = 0;

  while (!shouldAbort() && Date.now() < deadline) {
    await sleep(pollMs);
    if (shouldAbort()) return false;

    const currentSample = await toGrayscaleSample(
      await captureDisplayFrame(displayId, cropRect)
    );
    const diffFromPage = computeDiffRatio(previousPage, currentSample);
    const diffFromLastSample = computeDiffRatio(previousSample, currentSample);

    if (diffFromPage > duplicateThreshold) {
      changedFromPreviousPage = true;
      if (diffFromLastSample <= duplicateThreshold) {
        stableStreak += 1;
        if (stableStreak >= 2) return true;
      } else {
        stableStreak = 0;
      }
    } else {
      // Nếu khung hình quay về giống trang cũ thì chưa được xem là đã lật.
      changedFromPreviousPage = false;
      stableStreak = 0;
    }

    previousSample = currentSample;
  }

  return changedFromPreviousPage && stableStreak >= 2;
}

export class CaptureEngine {
  private abortRequested = false;
  private isRunning = false;
  private isProcessingOutputs = false;

  public stop(): void {
    // OCR/PDF la giai doan hoan tat sau chup; khong cat ngang mot file TXT dang ghi.
    if (this.isProcessingOutputs) return;
    this.abortRequested = true;
  }

  public get running(): boolean {
    return this.isRunning;
  }

  public get processingOutputs(): boolean {
    return this.isProcessingOutputs;
  }

  public async run(
    config: CaptureConfig,
    onProgress: (payload: ProgressPayload) => void
  ): Promise<void> {
    if (this.isRunning) return;
    this.isRunning = true;
    this.abortRequested = false;
    this.isProcessingOutputs = false;

    const generatedFiles: string[] = [];
    let savedPageCount = 0;
    let captureWasStoppedManually = false;
    let stoppedAfterNoChange = false;

    try {
      if (!config.outputDir) {
        throw new Error("Vui lòng chọn thư mục lưu ảnh và file xuất.");
      }
      if (config.turnMethod === "click" && (!config.clickPoints || config.clickPoints.length === 0)) {
        throw new Error("Bạn đang chọn lật trang bằng click nhưng chưa đặt điểm click nào.");
      }
      fs.mkdirSync(config.outputDir, { recursive: true });

      // Đếm ngược trước khi bắt đầu
      const countdown = Math.max(0, Math.floor(config.countdownSeconds || 0));
      for (let sec = countdown; sec > 0; sec--) {
        if (this.abortRequested) {
          onProgress({
            status: "idle",
            message: "Đã huỷ trước khi bắt đầu.",
            currentPage: 0,
            maxPages: config.maxPages,
            countdownRemaining: 0,
            generatedFiles
          });
          return;
        }
        onProgress({
          status: "countdown",
          message: `Bắt đầu sau ${sec} giây... Hãy mở sẵn cửa sổ sách trên màn hình đã chọn.`,
          currentPage: 0,
          maxPages: config.maxPages,
          countdownRemaining: sec,
          generatedFiles
        });
        await sleep(1000);
      }

      const savedImagePaths: string[] = [];
      let prevPageGray: ImageMetrics | null = null;
      let consecutiveIdenticalCount = 0;
      // Cho phép gửi lại lệnh lật vài lần nếu trình đọc phản hồi chậm hoặc lệnh đầu bị bỏ lỡ.
      // Chỉ kết luận hết sách sau 4 lần liên tiếp không phát hiện trang mới.
      const noChangeLimit = 4;
      const duplicateThreshold = config.duplicateThreshold > 0 ? config.duplicateThreshold : 0.002;
      const pollMs = Math.max(120, config.stabilityPollMs || 250);
      const timeoutMs = Math.max(1500, config.stabilityTimeoutMs || 6000);

      while (!this.abortRequested) {
        if (config.maxPages > 0 && savedPageCount >= config.maxPages) {
          onProgress({
            status: "running",
            message: `Đã chụp đủ ${config.maxPages} trang. Kết thúc giai đoạn 1/2 (chụp ảnh), chuẩn bị xử lý OCR...`,
            currentPage: savedPageCount,
            maxPages: config.maxPages,
            countdownRemaining: 0,
            generatedFiles
          });
          break;
        }

        const nextPageNumber = savedPageCount + 1;
        onProgress({
          status: "running",
          message: `Đang chụp trang ${nextPageNumber}...`,
          currentPage: savedPageCount,
          maxPages: config.maxPages,
          countdownRemaining: 0,
          generatedFiles
        });

        const pagePng = await captureDisplayFrame(config.displayId, config.cropRect);
        const currPageGray = await toGrayscaleSample(pagePng);

        if (prevPageGray) {
          const diffFromPrev = computeDiffRatio(prevPageGray, currPageGray);
          if (diffFromPrev <= duplicateThreshold) {
            consecutiveIdenticalCount += 1;
            if (consecutiveIdenticalCount >= noChangeLimit) {
              stoppedAfterNoChange = true;
              onProgress({
                status: "running",
                message: `Không phát hiện thay đổi sau ${noChangeLimit} lần thử. Có thể đã hết sách hoặc trình đọc không nhận lệnh lật. Dừng chụp tại ${savedPageCount} trang đã lưu và xử lý các trang này...`,
                currentPage: savedPageCount,
                maxPages: config.maxPages,
                countdownRemaining: 0,
                generatedFiles
              });
              break;
            }
            onProgress({
              status: "running",
              message: `Chưa thấy trang mới (lần ${consecutiveIdenticalCount}/${noChangeLimit}). Đang thử gửi lại lệnh lật trang...`,
              currentPage: savedPageCount,
              maxPages: config.maxPages,
              countdownRemaining: 0,
              generatedFiles
            });
          } else {
            consecutiveIdenticalCount = 0;
            savedPageCount += 1;
            const fileName = `${String(savedPageCount).padStart(4, "0")}.png`;
            const fullImgPath = path.join(config.outputDir, fileName);
            fs.writeFileSync(fullImgPath, pagePng);
            savedImagePaths.push(fullImgPath);
            prevPageGray = currPageGray;
          }
        } else {
          savedPageCount += 1;
          const fileName = `${String(savedPageCount).padStart(4, "0")}.png`;
          const fullImgPath = path.join(config.outputDir, fileName);
          fs.writeFileSync(fullImgPath, pagePng);
          savedImagePaths.push(fullImgPath);
          prevPageGray = currPageGray;
        }

        if (config.maxPages > 0 && savedPageCount >= config.maxPages) {
          break;
        }
        if (this.abortRequested) {
          break;
        }

        // Lật sang trang kế tiếp
        onProgress({
          status: "running",
          message: `Đã lưu trang ${savedPageCount}. Đang lật sang trang tiếp theo...`,
          currentPage: savedPageCount,
          maxPages: config.maxPages,
          countdownRemaining: 0,
          generatedFiles
        });
        await performPageTurn(config);

        // Chờ đúng trang mới xuất hiện rồi mới chờ trang đó ổn định.
        // Tránh nhầm trạng thái màn hình cũ đang đứng yên thành trang mới đã sẵn sàng.
        onProgress({
          status: "running",
          message: `Đã lưu trang ${savedPageCount}. Đang chờ trình đọc chuyển sang trang mới...`,
          currentPage: savedPageCount,
          maxPages: config.maxPages,
          countdownRemaining: 0,
          generatedFiles
        });

        const changedAndStable = await waitForChangedPageToStabilize(
          config.displayId,
          config.cropRect,
          currPageGray,
          pollMs,
          timeoutMs,
          duplicateThreshold,
          () => this.abortRequested
        );

        if (!changedAndStable && !this.abortRequested) {
          onProgress({
            status: "running",
            message: `Chưa xác nhận được trang mới sau ${Math.round(timeoutMs / 1000)} giây. Sẽ kiểm tra lại và thử lật trang lần nữa...`,
            currentPage: savedPageCount,
            maxPages: config.maxPages,
            countdownRemaining: 0,
            generatedFiles
          });
        }
      }

      // Ghi nhận trạng thái dừng ở cuối giai đoạn chụp. Nếu người dùng bấm Dừng
      // trong lúc OCR, chương trình vẫn xử lý hết các ảnh đã chụp và không báo sai
      // rằng quá trình chụp bị dừng thủ công.
      captureWasStoppedManually = this.abortRequested;

      if (savedImagePaths.length > 0) {
        const folderBasename = path.basename(config.outputDir) || "sach_da_chup";
        onProgress({
          status: "running",
          message: config.ocrEnabled
            ? `Giai đoạn 1/2 hoàn tất: đã chụp ${savedPageCount} trang. Bắt đầu giai đoạn 2/2: OCR toàn bộ ảnh và ghi nối tiếp vào một file .txt...`
            : `Giai đoạn 1/2 hoàn tất: đã chụp ${savedPageCount} trang. Đang tạo PDF...`,
          currentPage: savedPageCount,
          maxPages: config.maxPages,
          countdownRemaining: 0,
          generatedFiles
        });

        // Công bố trước đường dẫn TXT để giao diện hiển thị đúng file ngay từ lúc OCR bắt đầu.
        // File được tạo/ghi đè bên trong buildPdfAndOcrOutputs sau khi chụp đã hoàn tất.
        if (config.ocrEnabled) {
          const txtPath = path.join(config.outputDir, `${folderBasename}_ocr.txt`);
          if (!generatedFiles.includes(txtPath)) generatedFiles.push(txtPath);
        }

        this.isProcessingOutputs = true;
        try {
          const outputs = await buildPdfAndOcrOutputs({
            imagePaths: savedImagePaths,
            outputDir: config.outputDir,
            bookBasename: folderBasename,
            chunkSize: config.pdfChunkSize,
            keepImages: config.keepImagesAfterMerge,
            ocrEnabled: config.ocrEnabled,
            ocrLanguages: config.ocrLanguages,
            onLog: (msg) => {
              onProgress({
                status: "running",
                message: msg,
                currentPage: savedPageCount,
                maxPages: config.maxPages,
                countdownRemaining: 0,
                generatedFiles
              });
            }
          });
          for (const output of outputs) {
            if (!generatedFiles.includes(output)) generatedFiles.push(output);
          }
        } finally {
          this.isProcessingOutputs = false;
        }
      }

      onProgress({
        status: "finished",
        message: captureWasStoppedManually
          ? `Đã dừng chụp thủ công tại trang ${savedPageCount}. Đã xử lý hoàn tất toàn bộ ảnh đã chụp.`
          : stoppedAfterNoChange
            ? `Đã xử lý ${savedPageCount} trang. Lưu ý: chụp dừng vì không phát hiện trang mới sau ${noChangeLimit} lần thử; có thể hết sách hoặc thao tác lật trang chưa hoạt động.`
            : `Hoàn tất! Đã chụp và xử lý ${savedPageCount} trang.`,
        currentPage: savedPageCount,
        maxPages: config.maxPages,
        countdownRemaining: 0,
        generatedFiles
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      onProgress({
        status: "error",
        message: `Lỗi: ${msg}`,
        currentPage: savedPageCount,
        maxPages: config.maxPages,
        countdownRemaining: 0,
        generatedFiles
      });
    } finally {
      this.isRunning = false;
      this.abortRequested = false;
      this.isProcessingOutputs = false;
    }
  }
}
