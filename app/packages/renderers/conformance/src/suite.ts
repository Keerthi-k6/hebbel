import { describe, expect, it } from "vitest";
import {
  type CreateRenderer,
  checkDispose,
  checkDrag,
  checkHookOrder,
  checkInsets,
  checkMethods,
  checkOneBatchAtATime,
  checkSpeedScaling,
  checkSurface,
} from "./checks";

/**
 * The shared conformance test. Every renderer package calls this once with a factory
 * that builds its renderer on the fake host and clock it is given.
 */
export function runRendererConformance(
  label: string,
  create: CreateRenderer,
): void {
  describe(`${label}: renderer conformance`, () => {
    it("has every SceneRenderer method and a valid id", async () => {
      expect(await checkMethods(create)).toEqual([]);
    });
    it("calls the hooks in order: route, then signal, then backward pass", async () => {
      expect(await checkHookOrder(create)).toEqual([]);
    });
    it("plays one batch at a time and rejects a second", async () => {
      expect(await checkOneBatchAtATime(create)).toEqual([]);
    });
    it("scales time with setSpeed", async () => {
      expect(await checkSpeedScaling(create)).toEqual([]);
    });
    it("releases the animation loop on dispose", async () => {
      expect(await checkDispose(create)).toEqual([]);
    });
    it("keeps working with valid, missing and garbage host insets", async () => {
      expect(await checkInsets(create)).toEqual([]);
    });
    it("turns with a finger drag and leaves vertical scroll to the page", async () => {
      expect(await checkDrag(create)).toEqual([]);
    });
    it("handles the rest of the surface and rejects a bad plan", async () => {
      expect(await checkSurface(create)).toEqual([]);
    });
  });
}
