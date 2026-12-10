import { spawn, ChildProcessWithoutNullStreams } from "child_process";
import { mouse, keyboard, Key, Point } from "@nut-tree-fork/nut-js";
import { CaptureConfig, TurnKeyName } from "./types";

const KEY_MAP: Record<TurnKeyName, Key> = {
  Right: Key.Right,
  PageDown: Key.PageDown,
  Space: Key.Space
};

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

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

// Persistent Windows Win32 mouse bridge so clicks work accurately across ALL monitors & mixed DPI (including negative X)
class Win32ClickBridge {
  private proc: ChildProcessWithoutNullStreams | null = null;
  private ready = false;
  private starting: Promise<boolean> | null = null;
  private pendingResolve: ((ok: boolean) => void) | null = null;
  private lineBuf = "";

  private ensureStarted(): Promise<boolean> {
    if (process.platform !== "win32") return Promise.resolve(false);
    if (this.ready && this.proc && !this.proc.killed) return Promise.resolve(true);
    if (this.starting) return this.starting;

    this.starting = new Promise<boolean>((resolve) => {
      const psScript = [
        "$code = @'",
        "using System;",
        "using System.Runtime.InteropServices;",
        "public static class WinClick {",
        '  [DllImport("user32.dll")] public static extern bool SetProcessDpiAwarenessContext(IntPtr dpiContext);',
        '  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();',
        '  [DllImport("user32.dll")] public static extern bool SetCursorPos(int X, int Y);',
        '  [DllImport("user32.dll")] public static extern void mouse_event(uint dwFlags, uint dx, uint dy, uint dwData, UIntPtr dwExtraInfo);',
        "  public static void InitDpi() {",
        "    try { if (!SetProcessDpiAwarenessContext(new IntPtr(-4))) SetProcessDPIAware(); }",
        "    catch { try { SetProcessDPIAware(); } catch {} }",
        "  }",
        "  public static void ClickAt(int x, int y) {",
        "    SetCursorPos(x, y);",
        "    System.Threading.Thread.Sleep(25);",
        "    mouse_event(0x0002, 0, 0, 0, UIntPtr.Zero);",
        "    System.Threading.Thread.Sleep(20);",
        "    mouse_event(0x0004, 0, 0, 0, UIntPtr.Zero);",
        "  }",
        "}",
        "'@",
        "Add-Type -TypeDefinition $code -Language CSharp",
        "[WinClick]::InitDpi()",
        "[Console]::Out.WriteLine('READY')",
        "[Console]::Out.Flush()",
        "while (($line = [Console]::In.ReadLine()) -ne $null) {",
        "  $parts = $line.Trim().Split(',')",
        "  if ($parts.Length -eq 2) {",
        "    [WinClick]::ClickAt([int]$parts[0], [int]$parts[1])",
        "    [Console]::Out.WriteLine('OK')",
        "    [Console]::Out.Flush()",
        "  }",
        "}"
      ].join("\n");

      try {
        const child = spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", "-"], {
          windowsHide: true,
          stdio: ["pipe", "pipe", "pipe"]
        });
        this.proc = child;
        this.lineBuf = "";

        const initTimer = setTimeout(() => {
          if (!this.ready) {
            this.dispose();
            resolve(false);
          }
        }, 6000);

        child.stdout.on("data", (chunk: Buffer) => {
          this.lineBuf += chunk.toString("utf-8");
          let nlIdx: number;
          while ((nlIdx = this.lineBuf.indexOf("\n")) >= 0) {
            const line = this.lineBuf.slice(0, nlIdx).trim();
            this.lineBuf = this.lineBuf.slice(nlIdx + 1);
            if (line === "READY" && !this.ready) {
              clearTimeout(initTimer);
              this.ready = true;
              resolve(true);
            } else if (line === "OK" && this.pendingResolve) {
              const fn = this.pendingResolve;
              this.pendingResolve = null;
              fn(true);
            }
          }
        });

        child.on("exit", () => {
          clearTimeout(initTimer);
          const wasReady = this.ready;
          this.ready = false;
          this.proc = null;
          this.starting = null;
          if (!wasReady) resolve(false);
          if (this.pendingResolve) {
            const fn = this.pendingResolve;
            this.pendingResolve = null;
            fn(false);
          }
        });

        child.on("error", () => {
          clearTimeout(initTimer);
          this.ready = false;
          this.proc = null;
          this.starting = null;
          resolve(false);
        });

        child.stdin.write(psScript + "\n");
      } catch {
        this.starting = null;
        resolve(false);
      }
    });

    return this.starting;
  }

  public async click(x: number, y: number): Promise<boolean> {
    const ok = await this.ensureStarted();
    if (!ok || !this.proc) return false;

    return new Promise<boolean>((resolve) => {
      const timer = setTimeout(() => {
        if (this.pendingResolve) {
          this.pendingResolve = null;
          resolve(false);
        }
      }, 3000);

      this.pendingResolve = (res: boolean) => {
        clearTimeout(timer);
        resolve(res);
      };

      try {
        this.proc!.stdin.write(`${Math.round(x)},${Math.round(y)}\n`);
      } catch {
        clearTimeout(timer);
        this.pendingResolve = null;
        resolve(false);
      }
    });
  }

  public dispose(): void {
    this.ready = false;
    this.starting = null;
    if (this.proc) {
      try {
        this.proc.kill();
      } catch {
        // ignore
      }
      this.proc = null;
    }
  }
}

const winClickBridge = new Win32ClickBridge();

export function disposeInputHelpers(): void {
  winClickBridge.dispose();
}

export async function performPageTurn(config: CaptureConfig): Promise<void> {
  if (config.turnMethod === "click") {
    if (!config.clickPoints || config.clickPoints.length === 0) {
      throw new Error("Chưa cấu hình điểm click lật trang.");
    }
    for (let i = 0; i < config.clickPoints.length; i++) {
      const pt = config.clickPoints[i];
      const clickedByWin32 = await winClickBridge.click(pt.x, pt.y);
      if (!clickedByWin32) {
        mouse.config.autoDelayMs = 20;
        await withTimeout(
          (async () => {
            await mouse.setPosition(new Point(Math.round(pt.x), Math.round(pt.y)));
            await sleep(25);
            await mouse.leftClick();
          })(),
          5000,
          "Hết thời gian chờ thao tác click chuột."
        );
      }
      if (i < config.clickPoints.length - 1) {
        await sleep(Math.max(40, config.clickDelayMs));
      }
    }
  } else {
    const key = KEY_MAP[config.turnKey] ?? Key.Right;
    keyboard.config.autoDelayMs = 20;
    await withTimeout(
      (async () => {
        await keyboard.pressKey(key);
        await keyboard.releaseKey(key);
      })(),
      5000,
      "Hết thời gian chờ thao tác nhấn phím."
    );
  }
}
