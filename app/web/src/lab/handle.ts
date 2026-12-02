import type { LabController } from "./labController";

/** The small handle Playwright reads. Installed only by the dev lab. */
export interface HebbelLabHandle {
  playBatch(): Promise<boolean>;
  hookLog(): string[];
  tunnelKind(): string | null;
}

export interface HandleHost {
  __hebbelLab?: HebbelLabHandle;
}

export function installHandle(
  host: HandleHost,
  controller: Pick<LabController, "playBatch" | "getSnapshot">,
  tunnelKind: () => string | null,
): () => void {
  const handle: HebbelLabHandle = {
    playBatch: async () => (await controller.playBatch()) !== null,
    hookLog: () => controller.getSnapshot().log.map((l) => l.text),
    tunnelKind,
  };
  host.__hebbelLab = handle;
  return () => {
    if (host.__hebbelLab === handle) delete host.__hebbelLab;
  };
}
