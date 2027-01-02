import { describe, expect, it } from "vitest";
import { wrapFocusIndex } from "./useDialogBehavior";

describe("wrapFocusIndex", () => {
  it("goes from the last control back to the first, and the other way with Shift", () => {
    expect(wrapFocusIndex(2, 3, false)).toBe(0);
    expect(wrapFocusIndex(0, 3, true)).toBe(2);
  });
  it("lets the browser move between controls in the middle", () => {
    expect(wrapFocusIndex(0, 3, false)).toBeNull();
    expect(wrapFocusIndex(2, 3, true)).toBeNull();
  });
  it("pulls focus in when it is on the panel itself or outside", () => {
    expect(wrapFocusIndex(-1, 3, false)).toBe(0);
    expect(wrapFocusIndex(-1, 3, true)).toBe(2);
  });
  it("does nothing in a dialog without controls", () => {
    expect(wrapFocusIndex(-1, 0, false)).toBeNull();
  });
});
