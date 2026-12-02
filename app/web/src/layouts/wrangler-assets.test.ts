import { describe, expect, it } from "vitest";
import { productionAssetsDirectory } from "./wrangler-assets";

const PROD_BLOCK = `name = "hebbel-api"

[env.production]
name = "hebbel-api"

[env.production.assets]
directory = "../web/dist"
`;

describe("productionAssetsDirectory", () => {
  it("reads the directory from the production assets table", () => {
    expect(productionAssetsDirectory(PROD_BLOCK)).toBe("../web/dist");
  });

  it("reads the inline-table form under the production environment", () => {
    const toml = `[env.production]
assets = { binding = "ASSETS", directory = "../web/dist" }
`;
    expect(productionAssetsDirectory(toml)).toBe("../web/dist");
  });

  it("ignores other environments and the top-level assets", () => {
    const toml = `[assets]
directory = "./local"

[env.staging.assets]
directory = "../staging-dist"

${PROD_BLOCK}`;
    expect(productionAssetsDirectory(toml)).toBe("../web/dist");
  });

  it("ignores commented-out lines", () => {
    const toml = `[env.production]
# directory = "../old"
`;
    expect(productionAssetsDirectory(toml)).toBeUndefined();
  });

  it("returns undefined while the production block is missing (dev head)", () => {
    const toml = `name = "hebbel-api"

[[d1_databases]]
binding = "DB"
`;
    expect(productionAssetsDirectory(toml)).toBeUndefined();
  });

  it("returns a planted wrong directory verbatim, so the build-output comparison fails (failure path)", () => {
    const planted = PROD_BLOCK.replace("../web/dist", "./somewhere-else");
    const dir = productionAssetsDirectory(planted);
    expect(dir).toBe("./somewhere-else");
    // The guard in seo-build.test.ts compares the parsed directory with the
    // web build output; a wrong value does not match it.
    expect(dir === "../web/dist").toBe(false);
  });
});
