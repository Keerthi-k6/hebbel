import { describe, expect, it, vi } from "vitest";
import {
  CAMERA_KEY,
  type CameraStorage,
  normalizeCamera,
  onCameraSettingChange,
  readCameraSetting,
  writeCameraSetting,
} from "./camera-setting";

/** A storage double: a map that can also be told to throw, like a blocked browser storage. */
function fakeStorage(initial: Record<string, string> = {}): CameraStorage {
  const map = new Map(Object.entries(initial));
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => {
      map.set(k, v);
    },
  };
}

describe("normalizeCamera", () => {
  it("accepts the two cameras and reads everything else as the default", () => {
    expect(normalizeCamera("chase")).toBe("chase");
    expect(normalizeCamera("first-person")).toBe("first-person");
    // Failure path: corrupt values never leak through.
    expect(normalizeCamera("sideways")).toBe("chase");
    expect(normalizeCamera("")).toBe("chase");
    expect(normalizeCamera(null)).toBe("chase");
    expect(normalizeCamera(undefined)).toBe("chase");
    expect(normalizeCamera(42)).toBe("chase");
  });
});

describe("readCameraSetting", () => {
  it("reads the stored camera under the module's own key", () => {
    const s = fakeStorage({ [CAMERA_KEY]: "first-person" });
    expect(readCameraSetting(s)).toBe("first-person");
    expect(CAMERA_KEY).toBe("hebbel.camera");
  });

  it("reads a missing, empty or unknown value as the default", () => {
    expect(readCameraSetting(fakeStorage())).toBe("chase");
    expect(readCameraSetting(fakeStorage({ [CAMERA_KEY]: "" }))).toBe("chase");
    expect(readCameraSetting(fakeStorage({ [CAMERA_KEY]: "garbage" }))).toBe(
      "chase",
    );
  });

  it("never throws when the storage is blocked or absent", () => {
    const boom: CameraStorage = {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("blocked");
      },
    };
    expect(readCameraSetting(boom)).toBe("chase");
    expect(readCameraSetting(null)).toBe("chase");
    expect(() => writeCameraSetting("first-person", boom)).not.toThrow();
  });
});

describe("writeCameraSetting", () => {
  it("writes the value and notifies the subscribers", () => {
    const s = fakeStorage();
    const heard: string[] = [];
    const off = onCameraSettingChange((c) => heard.push(c));
    writeCameraSetting("first-person", s);
    expect(s.getItem(CAMERA_KEY)).toBe("first-person");
    expect(heard).toEqual(["first-person"]);
    writeCameraSetting("chase", s);
    expect(heard).toEqual(["first-person", "chase"]);
    off();
    writeCameraSetting("first-person", s);
    expect(heard).toEqual(["first-person", "chase"]);
  });

  it("normalizes on the way in, so a corrupt write cannot be stored", () => {
    const s = fakeStorage();
    const spy = vi.spyOn(s, "setItem");
    // The type says CameraSetting; the runtime guard is for the corrupt case.
    writeCameraSetting("orbit" as never, s);
    expect(spy).toHaveBeenCalledWith(CAMERA_KEY, "chase");
  });
});
