import { expect, test } from "bun:test";

import { assert, asyncProperty, boolean, constantFrom, integer, uniqueArray } from "fast-check";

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

test("normalizes configured CORS lists and falls back safely when absent", async () => {
  await assert(
    asyncProperty(
      uniqueArray(integer({ max: 65_535, min: 1 }), { maxLength: 5, minLength: 2 }),
      constantFrom(undefined, "", " , , ", "*"),
      boolean(),
      async (ports, absent, trailingSlash) => {
        const origins = ports.map((port) => `http://localhost:${port}`);
        const configured = origins
          .map((origin) => ` ${origin}${trailingSlash ? "/" : ""} `)
          .join(",");
        const production = "https://reelory.bobbylin.top";
        const cases = [
          [env(absent), [production]],
          [env(configured), origins],
        ] as const;
        await Promise.all(
          cases.map(async ([binding, allowed]) => {
            const root = await app.request("/", {}, binding);
            expect(root.status).toBe(200);
            await Promise.all(
              allowed.map(async (origin) => {
                const response = await app.request(preflight(origin), {}, binding);
                expect(response.status).toBe(204);
                expect(response.headers.get("access-control-allow-origin")).toBe(origin);
              }),
            );
            const rejected = await app.request(preflight(`${production}.example`), {}, binding);
            expect(rejected.headers.get("access-control-allow-origin")).toBeNull();
          }),
        );
      },
    ),
  );
});
