import { describe, expect, it } from "vitest";
import { FakeHost } from "../../conformance/src";
import { toHex } from "./gfx";
import { createPixiGfx, dataUrlToBlob, webglAvailable } from "./pixi-gfx";

describe("toHex", () => {
  it("reads rgb triples and hex strings", () => {
    expect(toHex("255,0,16")).toBe(0xff0010);
    expect(toHex("#3dff7a")).toBe(0x3dff7a);
  });
  it("clamps and survives junk", () => {
    expect(toHex("999,-5,x")).toBe(0xff0000);
    expect(toHex("#zzzzzz")).toBe(0xffffff);
  });
});

describe("dataUrlToBlob", () => {
  it("decodes a png data url", async () => {
    const blob = dataUrlToBlob(`data:image/png;base64,${btoa("abc")}`);
    expect(blob.type).toBe("image/png");
    expect(blob.size).toBe(3);
  });
  it("rejects anything else", () => {
    expect(() => dataUrlToBlob("data:text/html;base64,AAAA")).toThrow();
    expect(() => dataUrlToBlob("nope")).toThrow();
  });
});

describe("without WebGL", () => {
  it("reports no WebGL on a host that cannot give a context", () => {
    const host = new FakeHost({ has2d: false });
    expect(webglAvailable(host.asElement().ownerDocument)).toBe(false);
  });
  it("createPixiGfx rejects cleanly and adds nothing to the host", async () => {
    const host = new FakeHost();
    await expect(
      createPixiGfx(host.asElement(), { width: 300, height: 400, dpr: 1 }),
    ).rejects.toThrow(/WebGL is not available/);
    expect(host.children).toHaveLength(0);
  });
});
