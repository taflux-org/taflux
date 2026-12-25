"""Check the taflux architecture documentation.

    python3 docs/architecture/tools/check.py

Runs, in this order:
  1. the official OKF v0.3 validator (okf_validate.py), with --strict
  2. links: relative, and every target exists
  3. every page is listed in index.md, with the description of its header
  4. every code file named under `x-doc-code` exists
  5. every picture has a text and every SVG file is used
  6. words that taflux has replaced
  7. the diagrams match their descriptions

Exit status 0: everything is in order. Needs PyYAML (pip install pyyaml).

okf_validate.py is an unchanged copy of
skills/okf-generate/scripts/validate.py from
https://github.com/open-knowledge-format/open-knowledge-format,
commit dfef2d1572aba0f9a1b7d305f6cf02836b62cce1 (Apache-2.0).
"""
import re
import subprocess
import sys
from pathlib import Path
from urllib.parse import unquote

sys.dont_write_bytecode = True
ROOT = Path(__file__).resolve().parents[1]
REPO = ROOT.parents[1]

# Replaced word -> the word to use (docs/glossar-de-en.md).
REPLACED = {
    r"reader circles?": "reader groups",
    r"sidecars?": "header of the note",
    r"indexer": "index service",
    r"index daemon": "index service",
    r"full-text search": "word search",
    r"semantic search": "search by meaning",
    r"operator": "the person, by role",
    r"past taflux": "outside taflux",
}
LINK = re.compile(r"(!?)\[([^\]]*)\]\(([^)\s]+)\)")


def words_only(text: str) -> str:
    """Without code: a name in the code may differ from the term."""
    return re.sub(r"`[^`]*`", "", re.sub(r"^```.*?^```", "", text, flags=re.S | re.M))


def main() -> int:
    try:
        import yaml
    except ImportError:
        print("check.py needs PyYAML: pip install pyyaml", file=sys.stderr)
        return 2
    bad = []
    official = subprocess.run([sys.executable, "-B", str(ROOT / "tools/okf_validate.py"), str(ROOT), "--strict"],
                              capture_output=True, text=True)
    if official.returncode:
        bad.append("OKF validator:\n" + official.stdout + official.stderr)
    index = (ROOT / "index.md").read_text(encoding="utf-8")
    used = set()
    pages = [p for p in sorted(ROOT.rglob("*.md")) if p.name not in ("index.md", "log.md")]
    for page in [*pages, ROOT / "index.md", ROOT / "log.md"]:
        name = page.relative_to(ROOT).as_posix()
        text = page.read_text(encoding="utf-8")
        for picture, words, target in LINK.findall(words_only(text)):
            if re.match(r"[a-z]+:|#", target):
                continue
            if target.startswith("/"):
                bad.append(f"{name}: {target}: write the link relative to the file")
                continue
            goal = (page.parent / unquote(target.split("#")[0])).resolve()
            if not goal.exists():
                bad.append(f"{name}: {target}: no such file")
            if picture:
                used.add(goal)
                if len(words) < 20:
                    bad.append(f"{name}: {target}: say in words what the picture shows")
        # Not in the list of code files: a path may hold a replaced word.
        plain = re.sub(r"^x-doc-code:\n(  - .*\n)*", "", text, flags=re.M)
        for old, new in REPLACED.items():
            for m in re.finditer(rf"\b{old}\b", words_only(plain), re.I):
                bad.append(f"{name}: «{m.group()}»: use «{new}»")
        if page not in pages:
            continue
        head = yaml.safe_load(text.split("\n---\n", 1)[0].removeprefix("---\n"))
        if f"]({name}) - {head.get('description')}" not in index:
            bad.append(f"{name}: not in index.md with the same description")
        for code in head.get("x-doc-code") or []:
            if not (REPO / code).exists():
                bad.append(f"{name}: x-doc-code {code}: no such file")
    for svg in (ROOT / "diagrams/svg").glob("*.svg"):
        if svg.resolve() not in used:
            bad.append(f"{svg.name}: used on no page")
    drawn = subprocess.run([sys.executable, "-B", str(ROOT / "diagrams/generate.py"), "--check"], capture_output=True, text=True)
    if drawn.returncode:
        bad.append("diagrams:\n" + drawn.stdout + drawn.stderr)
    for b in bad:
        print(b)
    print(f"{len(pages)} pages, {len(used)} pictures: " + (f"{len(bad)} findings" if bad else "everything is in order"))
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main())
