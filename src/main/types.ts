export interface DisplayInfo {
  id: string;
  label: string;
  isPrimary: boolean;
  width: number;
  height: number;
  physicalWidth: number;
  physicalHeight: number;
  scaleFactor: number;
  bounds: {
    x: number;
    y: number;
    width: number;
    height: number;
  };
}

export interface CropRect {
  x: number;
  y: number;
  width: number;
  height: number;
  sourceWidth?: number;
  sourceHeight?: number;
}

export interface ScreenPoint {
  x: number;
  y: number;
  displayId?: string;
  displayLabel?: string;
}

export type TurnMethod = "click" | "key";
export type TurnKeyName = "Right" | "PageDown" | "Space";

export interface CaptureConfig {
  displayId: string | null;
  cropRect: CropRect | null;
  turnMethod: TurnMethod;
  clickPoints: ScreenPoint[];
  clickDelayMs: number;
  turnKey: TurnKeyName;
  maxPages: number;
  duplicateThreshold: number;
  stabilityTimeoutMs: number;
  stabilityPollMs: number;
  outputDir: string;
  keepImagesAfterMerge: boolean;
  pdfChunkSize: number;
  ocrEnabled: boolean;
  ocrLanguages: string[];
  countdownSeconds: number;
  hotkeyToggle: string;
  minimizeOnStart: boolean;
}

export interface ProgressPayload {
  status: "idle" | "countdown" | "running" | "stopping" | "finished" | "error";
  message: string;
  currentPage: number;
  maxPages: number;
  countdownRemaining: number;
  generatedFiles: string[];
}

export interface PickCropResult {
  displayId: string;
  cropRect: CropRect;
}

export const DEFAULT_CONFIG: CaptureConfig = {
  displayId: null,
  cropRect: null,
  turnMethod: "key",
  clickPoints: [],
  clickDelayMs: 120,
  turnKey: "Right",
  maxPages: 0,
  duplicateThreshold: 0.002,
  stabilityTimeoutMs: 6000,
  stabilityPollMs: 250,
  outputDir: "",
  keepImagesAfterMerge: true,
  pdfChunkSize: 50,
  ocrEnabled: true,
  ocrLanguages: ["jpn", "vie", "eng"],
  countdownSeconds: 3,
  hotkeyToggle: "F8",
  minimizeOnStart: false
};
