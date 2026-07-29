import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "@jest/globals";
import { captureWorkingTreeDiff } from "./working-tree-diff";

const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", args, { cwd, encoding: "utf8" });

describe("captureWorkingTreeDiff", () => {
  let dir: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "askdiff-working-tree-diff-"));
    git(dir, "init", "-q", "-b", "main");
    git(dir, "config", "user.email", "test@example.com");
    git(dir, "config", "user.name", "Test");
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it("returns an empty string for a clean tree with no commits and no files", async () => {
    // No commits yet ⇒ falls back to the empty-tree diff; nothing on disk
    // to union in as untracked either.
    const raw = await captureWorkingTreeDiff(dir);
    expect(raw).toBe("");
  });

  it("returns an empty string for a clean tree with commits", async () => {
    writeFileSync(join(dir, "tracked.ts"), "export const x = 1;\n");
    git(dir, "add", "tracked.ts");
    git(dir, "commit", "-q", "-m", "initial");

    const raw = await captureWorkingTreeDiff(dir);
    expect(raw).toBe("");
  });

  it("captures a modification to a tracked file", async () => {
    writeFileSync(join(dir, "tracked.ts"), "export const x = 1;\n");
    git(dir, "add", "tracked.ts");
    git(dir, "commit", "-q", "-m", "initial");

    writeFileSync(join(dir, "tracked.ts"), "export const x = 2;\n");

    const raw = await captureWorkingTreeDiff(dir);
    expect(raw).toContain("diff --git a/tracked.ts b/tracked.ts");
    expect(raw).toContain("-export const x = 1;");
    expect(raw).toContain("+export const x = 2;");
  });

  it("unions in an untracked file as an addition, on top of a tracked change", async () => {
    writeFileSync(join(dir, "tracked.ts"), "export const x = 1;\n");
    git(dir, "add", "tracked.ts");
    git(dir, "commit", "-q", "-m", "initial");

    writeFileSync(join(dir, "tracked.ts"), "export const x = 2;\n");
    writeFileSync(join(dir, "new.ts"), "export const y = 3;\n");

    const raw = await captureWorkingTreeDiff(dir);
    expect(raw).toContain("diff --git a/tracked.ts b/tracked.ts");
    expect(raw).toContain("--- /dev/null");
    expect(raw).toContain("+++ b/new.ts");
    expect(raw).toContain("+export const y = 3;");
  });

  it("treats every file as new when there are no commits yet", async () => {
    writeFileSync(join(dir, "brand-new.ts"), "export const z = 1;\n");

    const raw = await captureWorkingTreeDiff(dir);
    expect(raw).toContain("+++ b/brand-new.ts");
    expect(raw).toContain("+export const z = 1;");
  });

  it("excludes gitignored untracked files", async () => {
    writeFileSync(join(dir, ".gitignore"), "ignored.log\n");
    git(dir, "add", ".gitignore");
    git(dir, "commit", "-q", "-m", "initial");

    writeFileSync(join(dir, "ignored.log"), "noise\n");
    writeFileSync(join(dir, "tracked-new.ts"), "export const w = 1;\n");

    const raw = await captureWorkingTreeDiff(dir);
    expect(raw).not.toContain("ignored.log");
    expect(raw).toContain("tracked-new.ts");
  });
});
