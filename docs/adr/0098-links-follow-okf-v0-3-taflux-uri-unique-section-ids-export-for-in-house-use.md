# ADR 0098 — Links follow OKF v0.3, a section in another bundle is addressed as `taflux://<bundle>/<section>`, section ids are unique in the whole base, and the export is a copy for in-house use

## Status

Accepted, 2026-12-18, decided by the user. Design:
[`graveyard/entwurf/okf-links.md`](../graveyard/entwurf/okf-links.md#tfx-0c5e7a3) (decisions
E-L1 to E-L7). Adds to ADR 0096 for links, and replaces there the
deviation from OKF v0.3 §11.2 (links without `/` read from the repository
root). Relaxes ADR 0068, point 12 («the export does not translate») for
one option of the export. Point 6 amended by
[ADR 0099](0099-section-ids-start-with-four-hex-digits-and-are-checked-against-the-whole-base.md)
(ids of 4 hex digits, the search without a database, no report of
duplicate ids).

## Context

taflux refers to sections in three places: links in a section text, edges
stored in the `x-taflux-state` block (ADR 0097), and the input and output
of the tools.

- Open Knowledge Format (OKF) v0.3 §6 reads a path without a leading `/`
  from the directory of the file, and §11.2 requires a consumer to resolve
  both forms. taflux read such a path from the repository root, because
  the tools hand agents paths from the root and agents write links that
  way. The search index takes the path of a link as the place of its
  target, so the wrong reading loses the edge.
- taflux wrote a reference into another bundle as `bnd_7f3a91:sec-b1e8d4`.
  That is not a valid URI under RFC 3986 (an underscore in the scheme);
  an OKF consumer reads it as a path that does not exist.
- A new section id was checked only against the ids of its own file,
  while the editor and `supersede_note` rely on ids being unique in the
  whole base. With 6 hex characters, a bundle of the planning size (4 000
  sections, ADR 0070) holds two equal ids with a probability of 38 %; an
  edge then points at the wrong section without anyone noticing.
- `taflux export` reads the repository from the file system. Whoever runs
  it can read every file anyway, so the tool cannot protect anything,
  `secret` sections included.

No data exists in operation; demo and test data are generated anew.

### Out of Scope

- A delivery of a bundle outside the house (to a partner, a customer, an
  auditor, a public website or a foreign AI tool).
- Footnotes in section texts.
- Path fields at file level (`resource`, `superseded_by` of OKF §6.2).

## Decision

1. **The address of a section in another bundle is
   `taflux://<bundle id>/<section id>`**, for example
   `taflux://bnd_7f3a91/sec-b1e8d4`. taflux writes it in lower case,
   without query and fragment; it reads the bundle part regardless of
   case. Any other form is not a taflux address. The scheme is not
   registered with IANA (RFC 7595).
2. **One form everywhere.** A stored edge into another file uses this
   address, also within the same bundle; so do the answers of the tools,
   the audit log, exceptions and the referrer register. A link in a text
   is `#sec-…` in the same file, `/path.md#sec-…` in the same bundle and
   the address in another bundle.
3. **The old form `bnd_…:sec-…` is read nowhere.** A tool refuses it with
   `reference_invalid`, the commit gate refuses it in a file, and in a text
   it is a broken link.
4. **Links are made unambiguous on write, and read by OKF v0.3.** Every
   path that writes a section text resolves each link to a section by its
   path from the repository root, then from the file's directory, then by
   its id, and rewrites it in the form of point 2; a link whose target is
   not found stays as it is. The answer names rewritten links
   (`rewritten_links`). `base_body` is compared without the addresses of
   links, by the same rule that keeps a confirmation valid when a link is
   rewritten (`anchorHash`). Reading a link follows OKF §6: a path without
   `/` from the file's directory, with `/` from the bundle root, a target
   outside the bundle is external.
5. **The tools keep reading a path without `/` from the repository root**,
   because that is how they name paths. Reading tool input and reading a
   link in a text are two separate rules.
6. **Section ids are unique in the whole base.** Every path that assigns
   ids asks the index whether the new ids are taken and lengthens a taken
   one; without the index it scans the files. The index service reports
   duplicate ids.
7. **`taflux export` makes a copy for in-house use.**
   - It runs only for the unrestricted trust space (the one that admits
     every classification up to `secret`); the command line and
     `exportBundleToOkf` both refuse a restricted one.
   - `secret` sections go with the copy. The report at the end of every
     run names their number and warns that the copy must not leave the
     house.
   - `--links keep|remove` (default `keep`): `remove` drops a link to a
     section that is not exported and keeps its text, and the file names
     the number in `x-taflux-state.links_removed`.
   - The report also names the links that point at sections not exported,
     by reason, or states that there are none.
   - The audit line of the export names the `--links` option.
8. **The bundle id may leave the house**; it is part of every address.

## Considered Options

- **The address without `//` (`taflux:bnd_…/sec-…`).** Rejected: with
  `//` a URI parser returns the bundle id as a part of its own.
- **Keep reading the old form as tool input.** Rejected: nobody knows it;
  agents learn the form from the tool descriptions.
- **An export for a restricted trust space**, withholding sections or
  removing links. Rejected: links, edges and the count of omissions tell
  that space what it must not see.
- **Refuse, withhold or replace `secret` sections in the export by a
  placeholder.** Rejected: whoever runs the export can copy the repository
  anyway; a lock in the tool would only pretend protection.
- **An export on behalf of a named person.** Rejected: a name typed on the
  command line proves nothing.
- **Only make new ids longer.** Rejected in favour of ids checked against
  the whole base.

## Consequences

- taflux follows OKF v0.3 §11.2 as a consumer; the deviation recorded in
  ADR 0096 ends.
- Another OKF program sees a reference into another bundle as a valid URI
  without a target in the bundle.
- The edge cache of the index service gets a new format number, so a file
  that did not change is read with the new rule.
- Writing a section with new headings asks the index once more.
- A copy made with `--links remove` is not byte-identical with the
  repository.

## References

- [`graveyard/entwurf/okf-links.md`](../graveyard/entwurf/okf-links.md)
- [`okf/okf-v0.3.md`](../okf/okf-v0.3.md), §6, §11.2
- ADR 0068, ADR 0070, ADR 0088, ADR 0096, ADR 0097
- RFC 3986, RFC 7595
