interface DisplayInfo {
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

interface CropRect {
  x: number;
  y: number;
  width: number;
  height: number;
  sourceWidth?: number;
  sourceHeight?: number;
}

interface ScreenPoint {
  x: number;
  y: number;
  displayId?: string;
  displayLabel?: string;
}

type TurnMethod = "click" | "key";
type TurnKeyName = "Right" | "PageDown" | "Space";

interface CaptureConfig {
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

interface ProgressPayload {
  status: "idle" | "countdown" | "running" | "stopping" | "finished" | "error";
  message: string;
  currentPage: number;
  maxPages: number;
  countdownRemaining: number;
  generatedFiles: string[];
}

interface PickCropResult {
  displayId: string;
  cropRect: CropRect;
}

interface BookApi {
  getConfig: () => Promise<CaptureConfig>;
  setConfig: (cfg: CaptureConfig) => Promise<CaptureConfig>;
  saveConfigFile: (cfg: CaptureConfig) => Promise<string | null>;
  loadConfigFile: () => Promise<CaptureConfig | null>;
  getDisplays: () => Promise<DisplayInfo[]>;
  onDisplaysChanged: (cb: (displays: DisplayInfo[]) => void) => void;
  selectOutputDir: () => Promise<string | null>;
  openOutputDir: (dir?: string) => Promise<boolean>;
  openPromptGuide: () => Promise<boolean>;
  pickCropRect: () => Promise<PickCropResult | null>;
  pickClickPoint: () => Promise<ScreenPoint | null>;
  testCapture: (cfg: CaptureConfig) => Promise<{ ok: boolean; filePath?: string; error?: string }>;
  testPageTurn: (cfg: CaptureConfig) => Promise<{ ok: boolean; error?: string }>;
  startCapture: (cfg: CaptureConfig) => Promise<boolean>;
  stopCapture: () => Promise<boolean>;
  onProgress: (cb: (payload: ProgressPayload) => void) => void;
}

interface Window {
  bookApi: BookApi;
}
