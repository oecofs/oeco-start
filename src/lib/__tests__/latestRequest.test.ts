import { describe, it, expect } from "vitest";
import { createLatestRequest } from "../latestRequest";

describe("createLatestRequest", () => {
  it("only the most recent request is current, so a slow older response is discarded", () => {
    const tracker = createLatestRequest();
    const first = tracker.next();
    const second = tracker.next();
    expect(tracker.isLatest(first)).toBe(false);
    expect(tracker.isLatest(second)).toBe(true);
  });
});
