import { BlobPreconditionFailedError, get, put } from "@vercel/blob";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { closeDatabase, databaseFile, usesBlobDatabase } from "./desk-db";
import { LIVE } from "./network";

/*
 * Keeps the SQLite file in one private Vercel Blob so every serverless instance sees the same accounts,
 * indexes and orders. Each request first pulls the latest copy (a cheap 304 when nothing changed). A write
 * uploads the file only if the Blob still has the ETag this instance started from. If another instance wrote
 * first, the local copy is replaced with theirs and the write runs again on top of it.
 *
 * Without a Blob store (no BLOB_STORE_ID or BLOB_READ_WRITE_TOKEN: local dev, or a single Node host with MANDATE_DEMO_DB) these are no-ops.
 */

const PATHNAME = LIVE ? "mandate/desk-live.sqlite" : "mandate/desk.sqlite";
const ATTEMPTS = 4;

let etag: string | null = null;
let queue: Promise<unknown> = Promise.resolve();

/** Runs one database task at a time in this instance, so a pull can't replace the file mid-write. */
function serial<T>(task: () => Promise<T>): Promise<T> {
  const run = queue.then(task, task);
  queue = run.catch(() => undefined);
  return run;
}

async function pull() {
  const result = await get(PATHNAME, { access: "private", useCache: false, ifNoneMatch: etag ?? undefined });
  if (!result) {
    // Nothing uploaded yet. Start from an empty file, which the schema and sample indexes then fill.
    if (etag !== null) throw new Error("The shared Stockmix database disappeared.");
    return;
  }
  if (result.statusCode === 304) return;
  const bytes = Buffer.from(await new Response(result.stream).arrayBuffer());
  closeDatabase();
  mkdirSync(dirname(databaseFile()), { recursive: true });
  writeFileSync(databaseFile(), bytes);
  etag = result.blob.etag;
}

async function push() {
  closeDatabase();
  const body = readFileSync(databaseFile());
  const uploaded = await put(PATHNAME, body, {
    access: "private",
    addRandomSuffix: false,
    contentType: "application/vnd.sqlite3",
    ...(etag ? { ifMatch: etag } : { allowOverwrite: false }),
  });
  etag = uploaded.etag;
}

function discardLocal() {
  closeDatabase();
  rmSync(databaseFile(), { force: true });
  etag = null;
}

/** Brings this instance's copy up to date before a read. */
export function syncedRead<T>(read: () => T): Promise<T> {
  if (!usesBlobDatabase()) return Promise.resolve(read());
  return serial(async () => {
    await pull();
    return read();
  });
}

/** Runs a write against the latest copy and publishes it, retrying when another instance wrote first. */
export function syncedWrite<T>(write: () => T): Promise<T> {
  if (!usesBlobDatabase()) return Promise.resolve(write());
  return serial(async () => {
    for (let attempt = 1; ; attempt++) {
      await pull();
      let result: T;
      try {
        result = write();
      } catch (error) {
        // A failed command may have left partial local changes outside a transaction. Re-download next time.
        discardLocal();
        throw error;
      }
      try {
        await push();
        return result;
      } catch (error) {
        const conflict = error instanceof BlobPreconditionFailedError ||
          (error instanceof Error && /already exists|precondition/i.test(error.message));
        discardLocal();
        if (!conflict || attempt >= ATTEMPTS) throw error;
      }
    }
  });
}
