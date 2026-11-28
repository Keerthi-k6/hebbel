import { describe, expect, it } from "vitest";
import { FakeHost } from "../../conformance/src";
import { parseColour } from "./surface";
import {
  createThreeSurface,
  dataUrlToBlob,
  webglAvailable,
} from "./three-surface";

describe("parseColour", () => {
  it("reads rgb triples and hex strings", () => {
    expect(parseColour("255,0,16")).toEqual([255, 0, 16]);
    expect(parseColour("#3dff7a")).toEqual([0x3d, 0xff, 0x7a]);
  });
  it("clamps and survives junk", () => {
    expect(parseColour("999,-5,x")).toEqual([255, 0, 0]);
    expect(parseColour("#zzzzzz")).toEqual([255, 255, 255]);
  });
});

describe("dataUrlToBlob", () => {
  it("decodes a png data url", () => {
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
  it("createThreeSurface rejects cleanly and adds nothing to the host", async () => {
    const host = new FakeHost();
    await expect(
      createThreeSurface(host.asElement(), { width: 300, height: 400, dpr: 1 }),
    ).rejects.toThrow(/WebGL is not available/);
    expect(host.children).toHaveLength(0);
  });
  it("rejects cleanly when the probe passes but WebGL cannot start", async () => {
    const host = new FakeHost();
    // A browser that claims a context but cannot build a renderer: the node test
    // environment has no document for three.js to make its canvas with.
    (
      host.ownerDocument as unknown as { createElement: unknown }
    ).createElement = () => ({ getContext: () => ({}) });
    await expect(
      createThreeSurface(host.asElement(), { width: 300, height: 400, dpr: 1 }),
    ).rejects.toThrow(/WebGL could not start/);
    expect(host.children).toHaveLength(0);
  });
});
