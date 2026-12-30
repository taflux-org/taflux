import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { parse } from "yaml";

/**
 * scripts/models.sh, which starts the model servers after a restart. It runs
 * here in a home folder of its own, and `launchctl`, `systemctl`, `docker`
 * and the others are replaced by small scripts that only note how they were
 * called: a test must never change the automatic start of the computer it
 * runs on, or meet the models that really run there.
 */

const ROOT = join(import.meta.dirname, "../../..");
const KEY = "a-key-that-must-not-be-in-an-entry";
let home: string;

/** A stand-in for a program: notes the call, then runs `body`. */
function fake(name: string, body = "exit 0"): void {
  const file = join(home, "bin", name);
  writeFileSync(file, `#!/bin/bash\necho "${name} $*" >> "$HOME/calls"\n${body}\n`);
  chmodSync(file, 0o755);
}

function models(...args: string[]) {
  const r = spawnSync("/bin/bash", [join(ROOT, "scripts/models.sh"), ...args], {
    encoding: "utf8",
    env: { HOME: home, PATH: `${join(home, "bin")}:/usr/bin:/bin` },
  });
  return { code: r.status, out: r.stdout + r.stderr };
}
const calls = () => (existsSync(join(home, "calls")) ? readFileSync(join(home, "calls"), "utf8") : "");
const plist = (name: string) => join(home, "Library/LaunchAgents", `taflux.model.${name}.plist`);
const unit = (name: string) => join(home, ".config/systemd/user", `taflux-model-${name}.service`);

beforeEach(() => {
  // A space and an ampersand: both need care in an entry.
  home = join(mkdtempSync(join(tmpdir(), "taflux-models-")), "A & B");
  mkdirSync(join(home, "bin"), { recursive: true });
  mkdirSync(join(home, "models/qwen3"), { recursive: true });
  for (const f of ["Qwen3-Embedding-4B-Q8_0.gguf", "Qwen3-Reranker-4B-Q8_0.gguf"]) {
    writeFileSync(join(home, "models/qwen3", f), "GGUF");
  }
  writeFileSync(join(home, "models/qwen3/api-keys.txt"), `${KEY}\n`);
  fake("uname", "echo Darwin");
  fake("llama-server");
  fake("curl", "printf 000; exit 7");
  // Both remember what runs, as the real ones do.
  fake(
    "launchctl",
    `case "$1" in
      bootstrap) touch "$HOME/runs-$(basename "$3" .plist)" ;;
      bootout) rm "$HOME/runs-$(basename "$2")" ;;
      print) [ -e "$HOME/runs-$(basename "$2")" ] ;;
    esac`,
  );
  fake(
    "systemctl",
    `for unit; do :; done
    case "$2" in
      enable | start) touch "$HOME/runs-$unit" ;;
      stop) rm "$HOME/runs-$unit" ;;
      is-active) [ -e "$HOME/runs-$unit" ] && echo active || echo inactive ;;
    esac`,
  );
  fake("loginctl", "echo no");
  fake("docker", "echo 172.17.0.1");
});
afterEach(() => rmSync(join(home, ".."), { recursive: true, force: true }));

describe("the automatic start of the models", () => {
  it("on a Mac: all three, only for this computer, without the key itself", () => {
    const r = models("install");
    expect(r.code, r.out).toBe(0);
    for (const [name, port] of [
      ["embedding", 8081],
      ["reranker", 8082],
      ["suggestions", 8083],
    ] as const) {
      const text = readFileSync(plist(name), "utf8");
      expect(text).toContain("<string>--host</string>\n    <string>127.0.0.1</string>");
      expect(text).toContain(`<string>${port}</string>`);
      expect(text).toContain("A &amp; B/models/qwen3/api-keys.txt</string>");
      expect(text).toContain("<key>RunAtLoad</key><true/>");
      expect(text).not.toContain(KEY);
      expect(calls()).toMatch(new RegExp(`launchctl bootstrap gui/\\d+ .*taflux\\.model\\.${name}\\.plist`));
    }
    expect(readFileSync(plist("embedding"), "utf8")).toContain("http://models:8080");
    expect(readFileSync(plist("suggestions"), "utf8")).toContain("http://llm-bridge:8080");
  });

  it("on Linux: listens on the address of the Docker bridge", () => {
    fake("uname", "echo Linux");
    const r = models("install");
    expect(r.code, r.out).toBe(0);
    const text = readFileSync(unit("reranker"), "utf8");
    expect(text).toContain('"--host" "172.17.0.1" "--port" "8082"');
    expect(text).toContain('A & B/models/qwen3/api-keys.txt"');
    expect(text).not.toContain(KEY);
    expect(calls()).toContain("systemctl --user enable --now taflux-model-reranker.service");
    expect(r.out).toContain("enable-linger");
  });

  it("only the models that are named", () => {
    expect(models("install", "embedding").code).toBe(0);
    expect(existsSync(plist("embedding"))).toBe(true);
    expect(existsSync(plist("reranker"))).toBe(false);
    expect(models("install", "embeding").out).toContain("unknown model: embeding");
  });

  it.each([
    ["a model file is missing", () => rmSync(join(home, "models/qwen3/Qwen3-Reranker-4B-Q8_0.gguf")), "Reranker"],
    ["the key is missing", () => rmSync(join(home, "models/qwen3/api-keys.txt")), "api-keys.txt"],
    ["a server started by hand uses a port", () => fake("curl", "printf 200"), "port 8081 is in use"],
  ])("changes nothing if %s", (_what, prepare, message) => {
    prepare();
    const r = models("install");
    expect(r.code).toBe(1);
    expect(r.out).toContain(message);
    expect(existsSync(plist("embedding"))).toBe(false);
    expect(calls()).not.toMatch(/launchctl boot/);
  });

  it("can be repeated: the old server is stopped first", () => {
    models("install", "embedding");
    fake("curl", "printf 200");
    const r = models("install", "embedding");
    expect(r.code, r.out).toBe(0);
    expect(calls().match(/launchctl boot\w+/g)).toEqual([
      "launchctl bootstrap",
      "launchctl bootout",
      "launchctl bootstrap",
    ]);
  });

  it("status says what answers, and fails if a model with an automatic start does not", () => {
    models("install", "embedding");
    expect(models("status")).toMatchObject({ code: 1, out: expect.stringMatching(/embedding.*does not answer/) });
    fake("curl", "printf 503");
    expect(models("status", "embedding").out).toContain("loading");
    fake("curl", "printf 200");
    expect(models("status")).toMatchObject({
      code: 0,
      out: expect.stringMatching(/reranker.*no automatic start.*ready/),
    });
  });

  it.each([
    ["Darwin", plist, /launchctl bootout gui\/\d+\/taflux\.model\.suggestions/],
    ["Linux", unit, /systemctl --user stop taflux-model-suggestions\.service/],
  ] as const)("on %s: stop frees the memory and keeps the automatic start, start brings it back", (os, entry, call) => {
    fake("uname", `echo ${os}`);
    models("install");
    const before = readFileSync(entry("suggestions"), "utf8");
    const r = models("stop", "suggestions");
    expect(r.code, r.out).toBe(0);
    expect(calls()).toMatch(call);
    expect(calls()).not.toContain("systemctl --user disable");
    expect(readFileSync(entry("suggestions"), "utf8")).toBe(before);
    // Stopped on purpose is no fault; the others still run.
    expect(models("status", "suggestions")).toMatchObject({ code: 0, out: expect.stringContaining("stopped") });
    expect(models("stop", "suggestions").out).toContain("already stopped");
    expect(models("start").out).toMatch(/embedding: runs already[\s\S]*suggestions: starts now/);
    expect(models("start", "suggestions").out).toContain("runs already");
  });

  it("stop and start change nothing for a model without an automatic start", () => {
    expect(models("stop", "embedding").out).toContain("has no automatic start");
    expect(models("start", "embedding").out).toContain("install embedding");
    expect(calls()).not.toMatch(/launchctl boot/);
  });

  it("uninstall removes the entries, and leaves the models and the key", () => {
    models("install");
    expect(models("uninstall").code).toBe(0);
    for (const name of ["embedding", "reranker", "suggestions"]) expect(existsSync(plist(name))).toBe(false);
    expect(existsSync(join(home, "models/qwen3/api-keys.txt"))).toBe(true);
    expect(existsSync(join(home, "models/qwen3/Qwen3-Embedding-4B-Q8_0.gguf"))).toBe(true);
  });

  it("compose.linux.yaml gives both proxies the name they call the models by", () => {
    const read = (f: string) => readFileSync(join(ROOT, f), "utf8");
    const { services } = parse(read("docker/compose/compose.linux.yaml")) as {
      services: Record<string, { extra_hosts: string[] }>;
    };
    expect(Object.keys(services)).toEqual(["models", "llm-bridge"]);
    for (const s of Object.values(services)) expect(s.extra_hosts).toEqual(["host.docker.internal:host-gateway"]);
    for (const f of ["models", "llm"]) expect(read(`docker/rpxy/${f}.toml`)).toContain("host.docker.internal:808");
  });
});
