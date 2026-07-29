import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "@jest/globals";
import { watchWorkingTree, type WorkingTreeWatcher } from "./watch";

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

const waitFor = async (
  predicate: () => boolean,
  timeoutMs = 4000,
  intervalMs = 50,
): Promise<void> => {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (predicate()) return;
    await sleep(intervalMs);
  }
  throw new Error("waitFor: predicate never became true within timeout");
};

describe("watchWorkingTree", () => {
  let dir: string;
  let watcher: WorkingTreeWatcher | null;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "askdiff-watch-test-"));
    watcher = null;
  });

  afterEach(async () => {
    await watcher?.close();
    rmSync(dir, { recursive: true, force: true });
  });

  it("fires onChange when a file is created", async () => {
    let calls = 0;
    watcher = watchWorkingTree(dir, () => (calls += 1), 50);
    // Let chokidar finish its initial scan before we write anything —
    // `ignoreInitial: true` already skips the startup batch, but the scan
    // itself needs a moment to complete first.
    await sleep(300);

    writeFileSync(join(dir, "new.ts"), "export const x = 1;\n");

    await waitFor(() => calls > 0);
    expect(calls).toBeGreaterThan(0);
  }, 10_000);

  it("coalesces a burst of rapid changes into a single debounced call", async () => {
    let calls = 0;
    watcher = watchWorkingTree(dir, () => (calls += 1), 200);
    await sleep(300);

    for (let i = 0; i < 5; i += 1) {
      writeFileSync(join(dir, `burst-${String(i)}.ts`), `export const x = ${String(i)};\n`);
    }

    // Wait past the debounce window, then assert exactly one call landed.
    await sleep(600);
    expect(calls).toBe(1);
  }, 10_000);

  it("does not fire for changes inside .git", async () => {
    mkdirSync(join(dir, ".git"), { recursive: true });
    let calls = 0;
    watcher = watchWorkingTree(dir, () => (calls += 1), 50);
    await sleep(300);

    writeFileSync(join(dir, ".git", "HEAD"), "ref: refs/heads/main\n");

    await sleep(600);
    expect(calls).toBe(0);
  }, 10_000);

  it("does not fire for changes inside node_modules", async () => {
    mkdirSync(join(dir, "node_modules", "some-pkg"), { recursive: true });
    let calls = 0;
    watcher = watchWorkingTree(dir, () => (calls += 1), 50);
    await sleep(300);

    writeFileSync(join(dir, "node_modules", "some-pkg", "index.js"), "module.exports = {};\n");

    await sleep(600);
    expect(calls).toBe(0);
  }, 10_000);

  it("stops firing after close()", async () => {
    let calls = 0;
    watcher = watchWorkingTree(dir, () => (calls += 1), 50);
    await sleep(300);

    await watcher.close();
    watcher = null;

    writeFileSync(join(dir, "after-close.ts"), "export const x = 1;\n");
    await sleep(600);
    expect(calls).toBe(0);
  }, 10_000);
});
