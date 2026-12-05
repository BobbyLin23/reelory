import { expect, test } from "bun:test";

import app from "./index";

const env = (corsOrigin?: string) => ({ CORS_ORIGIN: corsOrigin }) as unknown as Env;

const preflight = (origin: string) =>
  new Request("http://localhost/rpc/healthCheck", {
    headers: {
      "access-control-request-headers": "authorization,content-type",
      "access-control-request-method": "POST",
      origin,
    },
    method: "OPTIONS",
  });

test("serves requests when CORS_ORIGIN is unset instead of crashing", async () => {
  const root = await app.request("/", {}, env());
  expect(root.status).toBe(200);

  const response = await app.request(preflight("https://reelory.bobbylin.top"), {}, env());
  expect(response.status).toBe(204);
  expect(response.headers.get("access-control-allow-origin")).toBe("https://reelory.bobbylin.top");
});

test("allows every configured origin and rejects others", async () => {
  const configured = env("https://reelory.bobbylin.top/, http://localhost:5173");

  for (const origin of ["https://reelory.bobbylin.top", "http://localhost:5173"]) {
    const response = await app.request(preflight(origin), {}, configured);
    expect(response.headers.get("access-control-allow-origin")).toBe(origin);
  }

  const rejected = await app.request(preflight("https://evil.example"), {}, configured);
  expect(rejected.headers.get("access-control-allow-origin")).toBeNull();
});
