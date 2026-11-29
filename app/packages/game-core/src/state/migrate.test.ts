import { describe, expect, it } from "vitest";
import { CURRENT_VERSION, MigrationError, migrate } from "./migrate";

describe("migrate", () => {
  it("returns current-version data unchanged", () => {
    const data = { version: CURRENT_VERSION, x: 1 };
    expect(migrate(data)).toEqual(data);
  });
  it("rejects non-objects, missing versions and newer versions", () => {
    expect(() => migrate("x")).toThrow(MigrationError);
    expect(() => migrate(null)).toThrow(MigrationError);
    expect(() => migrate({})).toThrow(/no valid version/);
    expect(() => migrate({ version: 2 })).toThrow(/newer/);
  });
  it("fails when a step is missing", () => {
    expect(() => migrate({ version: 1 }, 2)).toThrow(/no migration/);
  });
});
