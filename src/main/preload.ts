import { contextBridge, ipcRenderer } from "electron";
import type {
  CaptureConfig,
  ProgressPayload,
  ScreenPoint,
  DisplayInfo,
  PickCropResult
} from "./types";

contextBridge.exposeInMainWorld("bookApi", {
  getConfig: (): Promise<CaptureConfig> => ipcRenderer.invoke("config:get"),
  setConfig: (cfg: CaptureConfig): Promise<CaptureConfig> => ipcRenderer.invoke("config:set", cfg),
  saveConfigFile: (cfg: CaptureConfig): Promise<string | null> =>
    ipcRenderer.invoke("config:saveFile", cfg),
  loadConfigFile: (): Promise<CaptureConfig | null> => ipcRenderer.invoke("config:loadFile"),
  getDisplays: (): Promise<DisplayInfo[]> => ipcRenderer.invoke("screen:getDisplays"),
  onDisplaysChanged: (cb: (displays: DisplayInfo[]) => void): void => {
    ipcRenderer.removeAllListeners("screen:displaysChanged");
    ipcRenderer.on("screen:displaysChanged", (_event, displays: DisplayInfo[]) => cb(displays));
  },
  selectOutputDir: (): Promise<string | null> => ipcRenderer.invoke("dialog:selectOutputDir"),
  openOutputDir: (dir?: string): Promise<boolean> => ipcRenderer.invoke("shell:openOutputDir", dir),
  openPromptGuide: (): Promise<boolean> => ipcRenderer.invoke("shell:openPromptGuide"),
  pickCropRect: (): Promise<PickCropResult | null> => ipcRenderer.invoke("screen:pickCropRect"),
  pickClickPoint: (): Promise<ScreenPoint | null> => ipcRenderer.invoke("screen:pickClickPoint"),
  testCapture: (cfg: CaptureConfig): Promise<{ ok: boolean; filePath?: string; error?: string }> =>
    ipcRenderer.invoke("capture:testShot", cfg),
  testPageTurn: (cfg: CaptureConfig): Promise<{ ok: boolean; error?: string }> =>
    ipcRenderer.invoke("capture:testTurn", cfg),
  startCapture: (cfg: CaptureConfig): Promise<boolean> => ipcRenderer.invoke("capture:start", cfg),
  stopCapture: (): Promise<boolean> => ipcRenderer.invoke("capture:stop"),
  onProgress: (cb: (payload: ProgressPayload) => void): void => {
    ipcRenderer.removeAllListeners("capture:progress");
    ipcRenderer.on("capture:progress", (_event, payload: ProgressPayload) => cb(payload));
  }
});
