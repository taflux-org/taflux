import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { authorize, type Decision, type ErrorDetail, POLICY_REASONS, TafluxError } from "@taflux/knowledge-store";
import { withoutRepeats } from "./answer-data.js";
import { withBundleMapOnce } from "./bundle-registry.js";
import { titleInRefusal } from "./delivered-sections.js";
import { withWriteScope } from "./fs-adapter.js";
import { callInputFor } from "./policy-input.js";
import { assertOutsideQuarantine } from "./quarantine-guard.js";
import { notReadableError } from "./reader-groups.js";
import { type RoleName, roleMissingError } from "./roles.js";
import {
  assertProfileInvariants,
  capabilityOf,
  type EndpointShape,
  offers,
  PROFILES,
  uiMetaFor,
} from "./tool-registry.js";
import { registerAdministrationTools } from "./tools/administration.js";
import { registerConfirmationTools } from "./tools/confirmation.js";
import type { ToolContext } from "./tools/context.js";
import { registerEdgeSuggestionTools } from "./tools/edge-suggestions.js";
import { registerExceptionTools } from "./tools/exceptions.js";
import { registerFolderTools } from "./tools/folders.js";
import { registerListTools } from "./tools/lists.js";
import { registerNoteTools } from "./tools/notes.js";
import { registerOperationalNoticeTools } from "./tools/operational-notices.js";
import { registerOverviewTools } from "./tools/overview.js";
import { registerRelationTools } from "./tools/relations.js";
import { fail } from "./tools/result.js";
import { registerSectionTools } from "./tools/sections.js";
import { registerVocabularyTools } from "./tools/vocabulary.js";
import { WriteBusyError, WriteLock } from "./write-lock.js";

export {
  makeSpaceIndexes,
  type SpaceIndex,
  type SpaceIndexes,
  type ToolContext,
} from "./tools/context.js";

import { attributionFor, runAttributed } from "./attribution.js";
import { mark, runTimed } from "./timing.js";
/**
 * Registers the tools this endpoint offers. Which tools that are is decided
 * solely by the capability table in tool-registry.ts.
 */
export function registerTools(server: McpServer, ctx: ToolContext): void {
  const shape: EndpointShape = {
    actor: ctx.actor,
    profile: ctx.profile ?? PROFILES.read_write,
    space: ctx.trustSpace,
  };
  // An inconsistent table and profile prevents the endpoint from starting.
  assertProfileInvariants(shape);

  // Every tool the table marks as writing runs as the only writer of the
  // repository, for its whole read-modify-write-commit (write-lock.ts says
  // why). Keyed on the table rather than on a list here, so a new writing
  // tool is serialised the moment it is declared as one.
  const lock = ctx.writeLock ?? new WriteLock(undefined);
  const serialised = (handler: unknown): unknown => {
    const h = handler as (...a: unknown[]) => Promise<unknown>;
    return async (...a: unknown[]) => {
      try {
        // Each writing call checks that what it overwrites was committed
        // (fs-adapter.ts, `withWriteScope`).
        const git = ctx.git;
        // biome-ignore lint/style/noNonNullAssertion: the check just before found the method; it is called on git so that it keeps its this.
        const isCommitted = git?.isCommitted ? (rel: string) => git.isCommitted!(rel) : undefined;
        return await lock.run(() => {
          mark("lock");
          return withWriteScope(isCommitted, () => h(...a));
        });
      } catch (err) {
        // Only the lock's own refusal is turned into a tool result here;
        // anything else keeps the path it had before the lock existed.
        if (err instanceof WriteBusyError) return fail(err);
        throw err;
      }
    };
  };

  // The decision point (ADR 0021): before every
  // tool, one call to `authorize()` decides, in this order: offered at
  // all, the reader groups (may she see it?
  // ADR 0010), then the role (may she do this here? ADR 0014). This file
  // only gathers the facts (policy-input.ts) and turns a refusal into the
  // tool result it always was. Inside the write lock for a writer, so a
  // manifest changed by another writer cannot slip between the decision and
  // the write.
  const authorized = (name: string, handler: unknown): unknown => {
    const h = handler as (...a: unknown[]) => Promise<unknown>;
    const capability = capabilityOf(name);
    return async (...a: unknown[]) => {
      const args = (a[0] ?? {}) as Record<string, unknown>;
      if (!capability) return fail(roleMissingError("admin", ""));
      try {
        const input = await callInputFor(ctx.fs, shape, capability, args, {
          ...(ctx.person ? { person: ctx.person } : {}),
          actor: ctx.actor,
        });
        const decision = authorize(input);
        mark("authorize");
        if (!decision.allow) return fail(refusalError(decision));
        // For an agent a section in quarantine does not exist (ADR 0128).
        // A step of its own after the decision: an agent without the right to
        // read or write there still gets that refusal. Not at a write-only
        // endpoint: it reads nothing, and may add to its own waiting note.
        if (ctx.actor !== "human" && shape.profile.mode !== "write_only") {
          await assertOutsideQuarantine(ctx.fs, name, args);
        }
      } catch (err) {
        // A broken manifest tree makes the decision impossible: refuse, as
        // the tool would have to. Fail closed
        // (docs/arbeitsweise.md#tfx-4917fc7).
        return fail(err);
      }
      return h(...a);
    };
  };

  // Every refusal of the decision point goes into the audit log, also those
  // decided inside a tool (four-eyes): one place to look for "who was
  // refused what". Without content: tool, reason, the names the reason
  // carries (a path, a section id), never a text or a title. Without the
  // person, as every line of that log (audit.ts); she goes into the person
  // log only when schema/repo.md asks for it (`audit_person: changes`).
  const logged = (name: string, handler: unknown): unknown => {
    const h = handler as (...a: unknown[]) => Promise<unknown>;
    return async (...a: unknown[]) => {
      const result = await h(...a);
      const r = result as { isError?: boolean; structuredContent?: Record<string, unknown> } | undefined;
      const error = r?.structuredContent?.error as { reason?: unknown; params?: unknown } | undefined;
      const reason = typeof error?.reason === "string" ? error.reason : "";
      if (r?.isError && POLICY_REASONS.has(reason)) {
        const at = new Date().toISOString();
        const params = (error?.params ?? {}) as Record<string, string>;
        await ctx.audit?.append({
          kind: "refusal",
          at,
          tool: name,
          actor: ctx.actor,
          profile: shape.profile.mode,
          space: shape.space?.name ?? "",
          reason,
          ...(Object.keys(params).length ? { params } : {}),
        });
        const person = ctx.person;
        if (person) {
          const attribution = await attributionFor(ctx.fs, person).catch(() => undefined);
          if (attribution?.auditPerson === "changes") {
            await ctx.personAudit?.append(
              {
                kind: "refusal",
                at,
                person: person.id,
                actor: ctx.actor,
                tool: name,
                reason,
              },
              attribution.auditRetentionMonths,
            );
          }
        }
      }
      return result;
    };
  };

  // With sign-in, each call runs attributed to the person (attribution.ts):
  // git author, `generated.by`, confirmations. The settings come from
  // `schema/repo.md`, read here once per call — inside the write lock for a
  // writer. After a successful write the person log gets a line, when the
  // settings ask for it.
  const attributed = (name: string, writes: boolean, handler: unknown): unknown => {
    const h = handler as (...a: unknown[]) => Promise<unknown>;
    return async (...a: unknown[]) => {
      const person = ctx.person;
      if (!person) return h(...a);
      const attribution = await attributionFor(ctx.fs, person);
      mark("attribution");
      const result = await runAttributed(attribution, () => h(...a));
      const failed = (result as { isError?: boolean } | undefined)?.isError;
      if (writes && !failed && attribution.auditPerson === "changes") {
        const client = person.app ?? server.server.getClientVersion()?.name;
        const commit = await ctx.git.head?.().catch(() => null);
        await ctx.personAudit?.append(
          {
            kind: "change",
            at: new Date().toISOString(),
            person: person.id,
            actor: ctx.actor,
            ...(client ? { client: client.slice(0, 80) } : {}),
            tool: name,
            ...(commit ? { commit } : {}),
          },
          attribution.auditRetentionMonths,
        );
      }
      return result;
    };
  };

  // Which sections went to the agent, into the encrypted log, before the
  // answer goes out (ADR 0113). `ctx.deliveryLog` exists only at the agent
  // endpoint of the most closed trust space, and only with a public key.
  const recorded = (name: string, handler: unknown): unknown => {
    const log = ctx.deliveryLog;
    const delivers = capabilityOf(name)?.delivers;
    if (!log || !delivers) return handler;
    const h = handler as (...a: unknown[]) => Promise<unknown>;
    return async (...a: unknown[]) => {
      const result = await h(...a);
      const r = result as { isError?: boolean; structuredContent?: Record<string, unknown> } | undefined;
      const sent = (r?.isError ? titleInRefusal : delivers)(r?.structuredContent ?? {});
      if (sent.text.length === 0 && sent.title.length === 0) return result;
      const app = ctx.person?.app;
      const client = app ?? server.server.getClientVersion()?.name;
      await log.append({
        at: new Date().toISOString(),
        endpoint: shape.space?.name ?? "",
        ...(client ? { client: client.slice(0, 80), client_by: app ? ("idp" as const) : ("self" as const) } : {}),
        ...(ctx.person ? { person: ctx.person.id } : {}),
        ...sent,
      });
      mark("delivery-log");
      return result;
    };
  };

  // Typed as `registerTool` so call sites keep the SDK's schema inference.
  const reg = ((name: string, spec: unknown, handler: unknown) => {
    if (!offers(shape, name)) return undefined;
    // Visibility is already enforced by `offers`; the metadata lets
    // conforming hosts enforce it as well.
    const ui = uiMetaFor(name);
    const withMeta = ui ? { ...(spec as Record<string, unknown>), _meta: { ui } } : spec;
    // The reader groups are checked first, and inside the write lock for a
    // writer, so a manifest changed by another writer cannot slip between
    // the check and the write (reader-groups.ts says why it sits here).
    const writes = capabilityOf(name)?.writes === true;
    const checked = logged(name, attributed(name, writes, authorized(name, handler)));
    // A read-only tool reads the bundle map once per call
    // (bundle-registry.ts, `withBundleMapOnce`); a writer as before.
    const guarded = writes
      ? serialised(checked)
      : (...a: unknown[]) => withBundleMapOnce(() => (checked as (...x: unknown[]) => Promise<unknown>)(...a));
    // Where the time of a call goes, if TAFLUX_TIMING names the tool
    // (timing.ts).
    // Recorded outside the write lock: writing the line keeps no writer waiting.
    const sent = recorded(name, guarded) as (...x: unknown[]) => Promise<unknown>;
    // After the log, which reads the sections from the data.
    const short = ctx.shortData
      ? async (...a: unknown[]) => {
          const r = (await sent(...a)) as { isError?: boolean; structuredContent?: Record<string, unknown> };
          if (r.isError || !r.structuredContent) return r;
          return { ...r, structuredContent: withoutRepeats(name, r.structuredContent) };
        }
      : sent;
    const timed = (...a: unknown[]) => runTimed(name, () => short(...a));
    return (server.registerTool as unknown as (n: string, s: unknown, h: unknown) => unknown)(name, withMeta, timed);
  }) as unknown as typeof server.registerTool;

  registerNoteTools(reg, ctx);
  registerListTools(reg, ctx);
  registerConfirmationTools(reg, ctx);
  registerSectionTools(reg, ctx);
  registerRelationTools(reg, ctx);
  registerExceptionTools(reg, ctx);
  registerOverviewTools(reg, ctx);
  registerAdministrationTools(reg, ctx);
  registerEdgeSuggestionTools(reg, ctx);
  registerOperationalNoticeTools(reg, ctx);
  registerFolderTools(reg, ctx);
  registerVocabularyTools(reg, ctx);
}

/**
 * A refusal of `authorize()` as the error of the tool: reason id and
 * message are those of the check that refused.
 */
function refusalError(d: Extract<Decision, { allow: false }>): TafluxError {
  const path = d.params.path ?? "";
  switch (d.reason) {
    case "bundle_not_readable":
      return notReadableError(path);
    case "role_missing_maintainer":
    case "role_missing_confirmer":
    case "role_missing_admin":
      return roleMissingError(d.reason.slice("role_missing_".length) as RoleName, path);
    default:
      // Not reachable for a registered tool today (an offer refused means
      // the tool was never registered); kept so a new reason is a refusal,
      // never a pass.
      return new TafluxError(d.reason, d.detail ?? d.reason, {
        reason: d.reason,
        params: d.params,
      } as ErrorDetail);
  }
}
