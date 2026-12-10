import sharp from "sharp";
import { CropRect } from "./types";

export interface ImageMetrics {
  width: number;
  height: number;
  rawBuffer: Buffer;
}

export async function normalizeAndCropPng(
  pngBuffer: Buffer,
  cropRect: CropRect | null
): Promise<Buffer> {
  let pipeline = sharp(pngBuffer);
  if (cropRect && cropRect.width > 4 && cropRect.height > 4) {
    const meta = await pipeline.metadata();
    const imgW = meta.width ?? 0;
    const imgH = meta.height ?? 0;
    if (imgW > 0 && imgH > 0) {
      const scaleX =
        cropRect.sourceWidth && cropRect.sourceWidth > 0 ? imgW / cropRect.sourceWidth : 1;
      const scaleY =
        cropRect.sourceHeight && cropRect.sourceHeight > 0 ? imgH / cropRect.sourceHeight : 1;

      const rawLeft = Math.round(cropRect.x * scaleX);
      const rawTop = Math.round(cropRect.y * scaleY);
      const rawWidth = Math.round(cropRect.width * scaleX);
      const rawHeight = Math.round(cropRect.height * scaleY);

      const left = Math.max(0, Math.min(rawLeft, Math.max(0, imgW - 1)));
      const top = Math.max(0, Math.min(rawTop, Math.max(0, imgH - 1)));
      const width = Math.max(1, Math.min(rawWidth, imgW - left));
      const height = Math.max(1, Math.min(rawHeight, imgH - top));
      pipeline = pipeline.extract({ left, top, width, height });
    }
  }
  return pipeline.png().toBuffer();
}

export async function toGrayscaleSample(pngBuffer: Buffer): Promise<ImageMetrics> {
  const { data, info } = await sharp(pngBuffer)
    .resize(320, 450, { fit: "fill" })
    .grayscale()
    .raw()
    .toBuffer({ resolveWithObject: true });

  return {
    width: info.width,
    height: info.height,
    rawBuffer: data
  };
}

export function computeDiffRatio(a: ImageMetrics, b: ImageMetrics): number {
  const len = Math.min(a.rawBuffer.length, b.rawBuffer.length);
  if (len === 0) return 1;

  let diffSum = 0;
  for (let i = 0; i < len; i++) {
    diffSum += Math.abs(a.rawBuffer[i] - b.rawBuffer[i]);
  }
  return diffSum / (len * 255);
}
