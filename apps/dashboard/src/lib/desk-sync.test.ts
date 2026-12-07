import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/** An in-memory stand-in for Vercel Blob with the same ETag rules as the real service. */
const store = vi.hoisted(() => {
  const blobs = new Map<string, { body: Buffer; etag: string }>();
  let version = 0;
  class BlobPreconditionFailedError extends Error {}
  return {
    blobs,
    puts: 0,
    conflicts: 0,
    /** Runs once just before the next upload, to land another instance's write in between. */
    beforeNextPut: null as null | (() => Promise<unknown>),
    BlobPreconditionFailedError,
    async get(path: string, options: { ifNoneMatch?: string }) {
      const blob = blobs.get(path);
      if (!blob) return null;
      if (options.ifNoneMatch === blob.etag) return { statusCode: 304, stream: null, blob: { etag: blob.etag } };
      return { statusCode: 200, stream: new Response(new Uint8Array(blob.body)).body, blob: { etag: blob.etag } };
    },
    async put(path: string, body: Buffer, options: { ifMatch?: string; allowOverwrite?: boolean }) {
      const hook = this.beforeNextPut;
      this.beforeNextPut = null;
      await hook?.();
      const existing = blobs.get(path);
      if (options.ifMatch !== undefined && existing?.etag !== options.ifMatch) { this.conflicts++; throw new BlobPreconditionFailedError("precondition"); }
      if (options.ifMatch === undefined && existing && !options.allowOverwrite) { this.conflicts++; throw new Error("This blob already exists"); }
      const etag = `"v${++version}"`;
      blobs.set(path, { body: Buffer.from(body), etag });
      this.puts++;
      return { etag };
    },
  };
});

vi.mock("@vercel/blob", () => ({
  get: (...args: Parameters<typeof store.get>) => store.get(...args),
  put: (...args: Parameters<typeof store.put>) => store.put(...args),
  BlobPreconditionFailedError: store.BlobPreconditionFailedError,
}));

type Instance = typeof import("./desk-db") & typeof import("./desk-sync");

/** Loads a fresh copy of the modules with its own local SQLite file, like a separate serverless instance. */
async function instance(): Promise<Instance> {
  process.chdir(mkdtempSync(join(tmpdir(), "mandate-instance-")));
  vi.resetModules();
  return { ...(await import("./desk-db")), ...(await import("./desk-sync")) };
}

const start = process.cwd();
beforeAll(() => { process.env.BLOB_READ_WRITE_TOKEN = "vercel_blob_rw_test"; });
afterAll(() => { delete process.env.BLOB_READ_WRITE_TOKEN; process.chdir(start); });

const account = (db: Instance, email: string) => db.syncedRead(() => {
  const token = db.signIn({ email, password: "password123" });
  return db.getAccount(token);
});

describe("Blob-synced database", () => {
  it("switches on for a store connected by ID (OIDC) as well as by read-write token", async () => {
    const token = process.env.BLOB_READ_WRITE_TOKEN;
    delete process.env.BLOB_READ_WRITE_TOKEN;
    process.env.BLOB_STORE_ID = "store_test";
    try {
      expect((await instance()).usesBlobDatabase()).toBe(true);
      delete process.env.BLOB_STORE_ID;
      expect((await instance()).usesBlobDatabase()).toBe(false);
    } finally {
      delete process.env.BLOB_STORE_ID;
      process.env.BLOB_READ_WRITE_TOKEN = token;
    }
  });

  it("shares writes between instances and resolves a write race without losing either side", async () => {
    const a = await instance();
    const b = await instance();
    expect(a.usesBlobDatabase()).toBe(true);
    expect(a.usesTemporaryDatabase()).toBe(false);

    await a.syncedWrite(() => a.signIn({ email: "ada@example.com", password: "password123", handle: "ada" }));
    expect(store.blobs.size).toBe(1);

    // B never saw A's write locally, but pulls it before reading.
    expect((await account(b, "ada@example.com"))?.handle).toBe("ada");

    // A's write lands after B pulled but before B uploads, so B's upload conflicts and B must replay.
    const conflicts = store.conflicts;
    store.beforeNextPut = () => a.syncedWrite(() => a.signIn({ email: "bo@example.com", password: "password123", handle: "bo" }));
    await b.syncedWrite(() => b.signIn({ email: "cy@example.com", password: "password123", handle: "cy" }));
    expect(store.conflicts).toBe(conflicts + 1);

    const c = await instance();
    for (const email of ["ada@example.com", "bo@example.com", "cy@example.com"]) {
      expect(await account(c, email)).not.toBeNull();
    }
  });

  it("does not publish a failed command", async () => {
    const a = await instance();
    const before = store.puts;
    await expect(a.syncedWrite(() => a.signIn({ email: "nobody@example.com", password: "wrong-password" })))
      .rejects.toThrow(/incorrect/);
    expect(store.puts).toBe(before);
  });

  it("retries a stale first upload instead of overwriting", async () => {
    store.blobs.clear();
    const a = await instance();
    const b = await instance();
    // B finds no Blob, then A creates one before B uploads. B's create-only upload must fail, pull A's copy and replay.
    const conflicts = store.conflicts;
    store.beforeNextPut = () => a.syncedWrite(() => a.signIn({ email: "first@example.com", password: "password123", handle: "first" }));
    await b.syncedWrite(() => b.signIn({ email: "second@example.com", password: "password123", handle: "second" }));
    const c = await instance();
    expect(await account(c, "first@example.com")).not.toBeNull();
    expect(await account(c, "second@example.com")).not.toBeNull();
    expect(store.conflicts).toBe(conflicts + 1);
  });
});
