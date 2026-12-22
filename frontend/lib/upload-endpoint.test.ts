import { describe, expect, it } from "vitest";
import { resolveUploadEndpoint } from "./upload-endpoint";

describe("resolveUploadEndpoint", () => {
  it("leaves a provider URL untouched", () => {
    expect(resolveUploadEndpoint("https://video.bunnycdn.com/tusupload", "http://localhost:3000")).toBe(
      "https://video.bunnycdn.com/tusupload",
    );
  });

  it("resolves a path against the page origin, so a local upload target works on any host or port", () => {
    expect(resolveUploadEndpoint("/api/dev/video-tus", "http://127.0.0.1:18080")).toBe("http://127.0.0.1:18080/api/dev/video-tus");
    expect(resolveUploadEndpoint("/api/dev/video-tus", "https://lms.example.test")).toBe("https://lms.example.test/api/dev/video-tus");
  });
});
