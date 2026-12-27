// Window contracts between the shell, the Kotlin bundle,
// and the service worker. Kotlin polls and calls these by
// name; renaming one is a breaking change.
interface Window {
  __BUILD_HASH__: string;
  __LOAD_TOTALS__: { files: number; bytes: number } | string | null;
  __metrolistLoadCard: boolean;
  __metrolistInstallPrompt: Event | null;
  __metrolistApplyUpdate: () => void;
  __metrolistApplying?: boolean;
  __metrolistSwWaiting?: { postMessage: (msg: unknown) => void };
  __metrolistSwReloadStub?: { postMessage: (msg: unknown) => void };
  __metrolistSwUpdate?: boolean;
  __metrolistUpdateTarget: string | null;
  __metrolistUpdateReady: boolean;
  __metrolistUpdateChecking?: boolean;
  __metrolistUpdateCheckedAt?: number;
  __metrolistUpdateCheckFailed?: boolean;
  __metrolistCheckForUpdate: (manual?: boolean) => void;
  __metrolistApplyShellTheme: (theme: ShellTheme) => void;
  __metrolistShellSeed: { seed: string; dark: boolean } | null;
  __neonpolisHeartbeat: number;
  __neonpolisBooted: boolean;
  __neonpolisShowErrorCard: () => void;
  __loadCardDone: () => void;
  __titlebarArea: {
    x: number;
    y: number;
    width: number;
    height: number;
    visible: boolean;
  };
  __setTitlebarNoDragRects: (
    rects: { x: number; y: number; width: number; height: number }[],
  ) => void;
}

interface ShellTheme {
  [token: string]: string | boolean | undefined;
  dark?: boolean;
  surface?: string;
  seed?: string;
}

declare module "*/sqlite/index.mjs";

interface Navigator {
  windowControlsOverlay?: {
    visible: boolean;
    getTitlebarAreaRect: () => DOMRect;
    addEventListener: (type: string, cb: () => void) => void;
  };
}
