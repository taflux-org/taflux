#!/usr/bin/env node
// How long each test file and each test took, the slowest first.
//
//   node scripts/test-durations.mjs <folder of the run>
//
// Called by scripts/checks.sh after `test`. Reads test.log in that folder
// and the reports Vitest wrote for each package (packages/*/.vitest/
// durations.json), moves the reports into the folder and writes
// test-durations.log there. If docs/uebergabe/ exists, a copy goes there too.
//
// The time of a file comes from test.log, not from the report: the report
// counts from the first test to the last one and misses what runs before
// them (`beforeAll`), which can be most of the time.
import { copyFileSync, existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const dir = process.argv[2];
if (!dir) {
  console.error("test-durations.mjs: the folder of the run is missing");
  process.exit(1);
}

const seconds = (ms) => `${(ms / 1000).toFixed(2).padStart(8)} s`;

// ` ✓ test/a.test.ts (12 tests) 345ms`, after the name of the package.
const FILE = /^packages\/(\S+) test:\s+[✓❯×↓]\s+(test\/\S+) \((\d+) tests?[^)]*\)\s+(\d+)ms/;
const files = [];
for (const line of readFileSync(join(dir, "test.log"), "utf8").split("\n")) {
  const m = FILE.exec(line);
  if (m) files.push({ pkg: m[1], file: m[2], tests: Number(m[3]), ms: Number(m[4]) });
}

const tests = [];
const packages = [];
for (const pkg of readdirSync(join(ROOT, "packages")).sort()) {
  const report = join(ROOT, "packages", pkg, ".vitest", "durations.json");
  if (!existsSync(report)) continue;
  const run = JSON.parse(readFileSync(report, "utf8"));
  let end = run.startTime;
  for (const f of run.testResults) {
    end = Math.max(end, f.endTime);
    const file = relative(join(ROOT, "packages", pkg), f.name);
    for (const t of f.assertionResults) {
      tests.push({ pkg, file, title: t.fullName, status: t.status, ms: t.duration ?? 0 });
    }
  }
  packages.push({ pkg, ms: end - run.startTime, files: run.testResults.length, tests: run.numTotalTests });
  copyFileSync(report, join(dir, `durations-${pkg}.json`));
  rmSync(report);
}

const slowest = (a, b) => b.ms - a.ms;
files.sort(slowest);
tests.sort(slowest);
packages.sort(slowest);
const fileLine = (f) => `${seconds(f.ms)}  ${String(f.tests).padStart(4)} tests  ${f.pkg}/${f.file}`;

const out = [
  "How long the tests took, the slowest first.",
  "Files and packages run side by side: the sum is larger than the duration of the run.",
  "",
  "== Packages (from the start to the last test)",
  ...packages.map((p) => `${seconds(p.ms)}  ${String(p.tests).padStart(4)} tests  ${p.files} files  ${p.pkg}`),
  "",
  "== Files",
  ...files.map(fileLine),
  "",
  "== Tests",
  ...tests.map(
    (t) => `${seconds(t.ms)}  ${t.status === "passed" ? "" : `[${t.status}] `}${t.pkg}/${t.file} > ${t.title}`,
  ),
  "",
];
const log = join(dir, "test-durations.log");
writeFileSync(log, out.join("\n"));
const handover = join(ROOT, "docs", "uebergabe");
if (existsSync(handover)) copyFileSync(log, join(handover, "test-durations.log"));

console.log("== Slowest test files (all files and tests are in the log):");
for (const f of files.slice(0, 10)) console.log(`   ${fileLine(f)}`);
console.log(`   Log: ${log}`);
