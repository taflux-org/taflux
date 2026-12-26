import {
  type FileSystemPort,
  isAllowedFileName,
  isAllowedName,
  isReservedFileName,
  NAME_MAX,
  normalizeBundlePath,
  suggestFileName,
  suggestName,
  WriteRuleError,
} from "@taflux/knowledge-store";

/**
 * Where the rule for new names (ADR 0063) is enforced on the server. The
 * rule itself lives in knowledge-store (names.ts). Fail closed: a name the
 * rule does not allow is refused unless it already exists, spelled exactly
 * so; the refusal names a name that would be allowed.
 */

/**
 * Refuses `index.md` and `log.md` for a note, also where such a file exists:
 * no list and no search shows it, so text written there would be lost to
 * everyone although the write reports success.
 */
export function assertNoReservedFileName(file: string): void {
  const name = file.replace(/^.*\//, "");
  if (isReservedFileName(name)) {
    throw new WriteRuleError(
      `"${name}" is a reserved name: a note under it would be in no list and no ` +
        `search. Use another one, for example "${suggestFileName(name)}".`,
      { reason: "file_name_reserved", params: { name, suggestion: suggestFileName(name) } },
    );
  }
}

/**
 * Refuses a new file name outside the rule. Only for a file that does not
 * exist yet: an existing note keeps its name, whatever it looks like.
 */
export function assertNewFileName(file: string): void {
  assertNoReservedFileName(file);
  const name = file.replace(/^.*\//, "");
  if (isAllowedFileName(name)) return;
  const suggestion = suggestFileName(name);
  throw new WriteRuleError(
    `"${name}" is not allowed as the name of a new note: use only a-z, ` +
      `0-9, - and _, starting and ending with a letter or digit, at most 60 ` +
      `characters, then .md. For example "${suggestion}".`,
    {
      reason: "file_name_invalid",
      params: { name: String(name), suggestion },
    },
  );
}

/**
 * The folders directly in `dir`, spelled as on disk. Through `listDirs`
 * where the port has it; else from every file below (slow in a big folder,
 * but reached only for a name outside the rule).
 */
async function foldersIn(fs: FileSystemPort, dir: string): Promise<string[]> {
  if (fs.listDirs) return fs.listDirs(dir);
  const prefix = dir === "" ? "" : `${dir}/`;
  const names = new Set<string>();
  for (const f of await fs.listFiles(dir === "" ? "." : dir)) {
    if (!f.startsWith(prefix)) continue;
    const rest = f.slice(prefix.length);
    const slash = rest.indexOf("/");
    if (slash > 0) names.add(rest.slice(0, slash));
  }
  return [...names];
}

/**
 * Refuses a folder path whose new folders break the rule. Each part of the
 * path that follows the rule passes without looking at the disk, so a
 * normal path costs nothing. A part outside the rule passes only if that
 * folder exists, spelled exactly so (`Projekte` is not `projekte`, also on
 * macOS where both reach one folder). `.` and `..` never exist as listed
 * folders, so they are refused here too.
 */
export async function assertNewFolderNames(fs: FileSystemPort, path: string): Promise<void> {
  const parts = normalizeBundlePath(path)
    .split("/")
    .filter((p) => p !== "");
  for (const [i, part] of parts.entries()) {
    if (isAllowedName(part)) continue;
    const parent = parts.slice(0, i).join("/");
    if ((await foldersIn(fs, parent)).includes(part)) continue;
    const suggestion = suggestName(part);
    throw new WriteRuleError(
      `"${part}" is not allowed as the name of a new folder: use only a-z, ` +
        `0-9, - and _, starting and ending with a letter or digit, at most ` +
        `60 characters. For example "${suggestion}". Existing folders keep ` +
        `their names.`,
      {
        reason: "folder_name_invalid",
        params: { name: String(part), suggestion },
      },
    );
  }
}

/**
 * `file` with a number: `name-2.md`. The name is shortened first where the
 * number would take it past the 60 characters of the rule (ADR 0063).
 */
export function numberedName(file: string, n: number): string {
  const slash = file.lastIndexOf("/");
  const dir = slash < 0 ? "" : file.slice(0, slash + 1);
  const suffix = `-${n}`;
  const stem = file
    .slice(slash + 1)
    .replace(/\.md$/i, "")
    .slice(0, NAME_MAX - suffix.length)
    .replace(/[-_]+$/, "");
  return `${dir}${stem}${suffix}.md`;
}

/**
 * The first free name beside `file`: `name-2.md`, `name-3.md` … For the
 * refusal when a new note would land on a waiting one in the inbox.
 */
export async function freeNameBeside(fs: FileSystemPort, file: string): Promise<string> {
  for (let n = 2; n < 1000; n++) {
    const candidate = numberedName(file, n);
    if ((await fs.readFile(candidate)) === null) return candidate;
  }
  return numberedName(file, Date.now());
}
