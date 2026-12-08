import { describe, expect, it } from "vitest";
import { cleanText } from "@/server/clean-text";
import { formToObject } from "@/server/action";
import { one } from "@/server/page";

// SEC-08: a NUL byte in a search parameter or form field reached PostgreSQL,
// which rejects it (22021) — the page failed with an unhandled error.
describe("control characters are removed at the request boundary", () => {
  it("cleanText strips NUL and other C0 controls but keeps tabs and line breaks", () => {
    expect(cleanText("Vik\u0000ram\u0007\u001b[31m")).toBe("Vikram[31m");
    expect(cleanText("line one\r\nline two\tindented")).toBe("line one\r\nline two\tindented");
    expect(cleanText("Ünïcödé — ok ✓")).toBe("Ünïcödé — ok ✓");
  });

  it("search parameters read through one() are cleaned", () => {
    expect(one("' OR 1=1\u0000--")).toBe("' OR 1=1--");
    expect(one(["a\u0000b", "ignored"])).toBe("ab");
    expect(one(undefined)).toBeUndefined();
  });

  it("form fields and array fields read through formToObject() are cleaned", () => {
    const fd = new FormData();
    fd.append("phone", "+91\u0000 90000");
    fd.append("testIds[]", "t1\u0000");
    fd.append("testIds[]", "t2");
    fd.append("note", "Line 1\nLine 2");
    expect(formToObject(fd)).toEqual({ phone: "+91 90000", testIds: ["t1", "t2"], note: "Line 1\nLine 2" });
  });
});
