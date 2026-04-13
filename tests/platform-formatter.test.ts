import { describe, it, expect } from "vitest";
import {
  formatForLinkedin,
  formatForTwitterThread,
  hashBrief,
  truncatePreviewText,
} from "../lib/platform-formatter.js";

describe("truncatePreviewText", () => {
  it("leaves short strings untouched", () => {
    expect(truncatePreviewText("hello", 150)).toBe("hello");
  });

  it("truncates with ellipsis when over max", () => {
    const out = truncatePreviewText("a".repeat(200), 10);
    expect(out.length).toBeLessThanOrEqual(10);
    expect(out.endsWith("…")).toBe(true);
  });
});

describe("formatForLinkedin", () => {
  it("normalizes paragraphs to double-newline separation", () => {
    const input = "Para one.\n\n\n\nPara two.\nPara two continued.";
    const out = formatForLinkedin(input);
    expect(out).toBe("Para one.\n\nPara two.\nPara two continued.");
  });
});

describe("formatForTwitterThread", () => {
  it("returns a single tweet when body fits", () => {
    const out = formatForTwitterThread("hello world");
    expect(out).toEqual(["hello world"]);
  });

  it("splits long bodies into numbered thread", () => {
    const long = "word ".repeat(200).trim();
    const out = formatForTwitterThread(long, 100);
    expect(out.length).toBeGreaterThan(1);
    expect(out[0]).toMatch(/\(1\/\d+\)$/);
  });
});

describe("hashBrief", () => {
  it("is deterministic regardless of key order", () => {
    const a = { foo: 1, bar: [1, 2, 3], baz: { x: true, y: "z" } };
    const b = { baz: { y: "z", x: true }, bar: [1, 2, 3], foo: 1 };
    expect(hashBrief(a)).toBe(hashBrief(b));
  });

  it("differs when content changes", () => {
    expect(hashBrief({ foo: 1 })).not.toBe(hashBrief({ foo: 2 }));
  });
});
