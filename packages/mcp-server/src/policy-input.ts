import {
  REPO_CONFIG_PATH,
  normalizeBundlePath,
  parseRef,
  parseRepoConfig,
  personForActor,
  type BundleInfo,
  type BundleMap,
  type CallInput,
  type FileSystemPort,
  type Person,
  type PolicyBundle,
  type PolicyTarget,
  type Actor,
} from "@taflux/knowledge-store";

import { loadBundleMap } from "./bundle-registry.js";
import { bundlesNamed, roleRuleOf } from "./roles.js";
import {
  policyCapability,
  policyEndpoint,
  type EndpointShape,
  type ReaderCircle,
  type ToolCapability,
} from "./tool-registry.js";

/**
 * Gathers what `authorize()` decides on (ADR 0021): the information side of
 * the decision point. `authorize()` itself reads nothing; this file reads
 * the manifests and `schema/repo.md` and turns a tool call into plain JSON.
 *
 * WHEN: before every tool call (tools.ts), inside the write lock for a
 * writer, so a manifest changed by another writer cannot slip between the
 * reading here and the write.
 * WHAT: which bundles the inputs lie in (for the reader circle) and which
 * the call acts in (for the role). The placing rules are the ones the
 * reader circle (ADR 0010) and the roles (ADR 0014) had before 2026-11-18;
 * only the decision moved to `authorize()`.
 */

export function policyBundle(map: BundleMap, b: BundleInfo): PolicyBundle {
  return {
    id: b.bundle_id,
    path: b.path,
    readers: map.readersOf(b.path),
    maintainers: [...(b.maintainers ?? [])],
    // Already the maintainers when the manifest has no list (bundles.ts).
    confirmers: [...(b.confirmers ?? [])],
  };
}

/**
 * The inputs that must be readable, each placed in its bundle. An input in
 * no bundle has no reader circle and is left out (readable); one that
 * cannot be placed (a dangling reference, a folder about to be created) is
 * left to the tool, which has its own, more precise refusal.
 */
export function readTargets(
  map: BundleMap,
  rule: ReaderCircle,
  args: Record<string, unknown>,
): PolicyTarget[] {
  const out: PolicyTarget[] = [];
  const selfFile = typeof args["file"] === "string" ? args["file"] : "";
  for (const { name, kind } of rule.args) {
    const raw = args[name];
    const values = (Array.isArray(raw) ? raw : [raw]).filter(
      (v): v is string => typeof v === "string" && v !== "",
    );
    for (const value of values) {
      let b: BundleInfo | undefined;
      if (kind === "file") {
        b = map.bundleOf(value);
      } else if (kind === "bundle") {
        const folder = normalizeBundlePath(value);
        b = map.byPath(folder) ?? map.bundleOf(`${folder}/_`);
      } else {
        const ref = parseRef(
          value,
          selfFile,
          map.bundlePathOf(selfFile) ?? undefined,
        );
        if (!ref) continue;
        b = ref.bundleId
          ? map.byId(ref.bundleId)
          : ref.file
            ? map.bundleOf(ref.file)
            : undefined;
      }
      if (b) out.push({ input: name, value, bundle: policyBundle(map, b) });
    }
  }
  return out;
}

/** Whether any input the rule names is given (else nothing to read). */
function addressed(
  rule: ReaderCircle | undefined,
  args: Record<string, unknown>,
): boolean {
  return (rule?.args ?? []).some(({ name }) => {
    const raw = args[name];
    return Array.isArray(raw)
      ? raw.length > 0
      : typeof raw === "string" && raw !== "";
  });
}

/** The input for `authorize()` for one tool call. */
export async function callInputFor(
  fs: FileSystemPort,
  shape: EndpointShape,
  capability: ToolCapability,
  args: Record<string, unknown>,
  who: { person?: Person; actor: Actor },
): Promise<CallInput> {
  const rule = roleRuleOf(capability.name);
  const person = who.person;
  const needsMap =
    addressed(capability.readerCircle, args) ||
    (person !== undefined && rule?.need === "bundle");
  // Nothing addressed and no role to place: the manifests are not read, so a
  // tool that repairs a broken tree still reaches its own refusal.
  const map = needsMap ? await loadBundleMap(fs) : undefined;

  const reads =
    map && capability.readerCircle && addressed(capability.readerCircle, args)
      ? readTargets(map, capability.readerCircle, args)
      : [];
  // Whose reader circle counts: the person, or without sign-in the actor's
  // groups from schema/roles.md, as `readableBundlesFor` takes them. Without
  // a map nothing is to be read, and the groups do not matter.
  const asker = person ?? (map ? personForActor(who.actor, map.roles) : null);
  const reader = asker
    ? { id: asker.id, groups: [...asker.groups] }
    : { id: who.actor, groups: [] };

  let acts_in: PolicyTarget[] = [];
  let admins: string[] = [];
  if (person && rule?.need === "bundle" && map) {
    acts_in = (await bundlesNamed(fs, map, rule, args)).map((t) => ({
      input: t.input,
      value: t.value,
      bundle: policyBundle(map, t.bundle),
    }));
  }
  if (person && rule?.need === "admin") {
    admins = [
      ...(parseRepoConfig(await fs.readFile(REPO_CONFIG_PATH)).admins ?? []),
    ];
  }

  return {
    action: {
      kind: "call",
      tool: capability.name,
      capability: policyCapability(capability),
      ...(rule
        ? {
            role:
              rule.need === "bundle"
                ? {
                    need: "bundle" as const,
                    role: rule.role,
                    ...(rule.confirmFlag && args[rule.confirmFlag] === true
                      ? { confirming: true }
                      : {}),
                    ...(rule.confirmArgs
                      ? { confirm_inputs: [...rule.confirmArgs] }
                      : {}),
                  }
                : rule,
          }
        : {}),
    },
    subject: {
      endpoint: policyEndpoint(shape),
      reader,
      ...(person
        ? { person: { id: person.id, groups: [...person.groups] } }
        : {}),
    },
    resource: {
      reads,
      acts_in,
      bundles_exist: (map?.size ?? 0) > 0,
      admins,
    },
  };
}
