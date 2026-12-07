import { describe, expect, it } from "vitest";
import { directoryPath } from "@/lib/directory-path";

describe("directoryPath", () => {
  it("keeps a page of the directory, with its query and hash", () => {
    expect(directoryPath("/contacts/abc?book=x#top")).toBe("/contacts/abc?book=x#top");
    expect(directoryPath("/settings")).toBe("/settings");
  });

  it.each([
    "//evil.example",
    "/\t/evil.example",
    "/\n/evil.example",
    "/\\evil.example",
    "https://evil.example/contacts",
    "/logout",
    "/contacts/../logout",
  ])("refuses %j", (target) => {
    expect(directoryPath(target)).toBeUndefined();
  });
});
