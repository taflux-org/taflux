/**
 * Paths that are metadata of the knowledge base rather than notes: the
 * folder `schema/` and every bundle manifest. An endpoint with an inbox
 * repository reads them from the knowledge base (until Schritt 11 from
 * the folder, then from `meta_files`) and never writes them.
 */
export function isMetaPath(relPath: string): boolean {
  const p = relPath.replace(/^\.\//, "");
  return (
    p === "schema" ||
    p.startsWith("schema/") ||
    p === ".taflux.yaml" ||
    p.endsWith("/.taflux.yaml")
  );
}
