import { describe, expect, it } from "vitest";
import { unredirected } from "./config";

/** What fetch() gives back after following a redirect. */
function followed(body: string, init: ResponseInit): Response {
  return Object.defineProperty(new Response(body, init), "redirected", { value: true });
}

describe("unredirected", () => {
  it("copies a redirected response, so that it may answer a navigation", async () => {
    const res = unredirected(followed("<html>", { status: 200, headers: { "content-type": "text/html", "content-security-policy": "default-src 'self'" } }));
    expect(res.redirected).toBe(false);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-security-policy")).toBe("default-src 'self'");
    expect(await res.text()).toBe("<html>");
  });

  it("leaves every other response alone", () => {
    const res = new Response("x");
    expect(unredirected(res)).toBe(res);
  });
});
