"""Draw every diagram of the taflux documentation.

    python3 docs/architecture/diagrams/generate.py            write the SVG files
    python3 docs/architecture/diagrams/generate.py --check    write nothing; fail if a file is out of date
    python3 docs/architecture/diagrams/generate.py --png DIR  also write PNG files into DIR (needs cairosvg)

Each file in src/ describes one diagram: a function `diagram()` that returns
a Graph or a Sequence. src/system_context.py becomes svg/system-context.svg.
"""
import argparse
import importlib.util
import re
import sys
from pathlib import Path

sys.dont_write_bytecode = True      # leaves no __pycache__ in the project
HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from taflux_diagrams import LayoutError  # noqa: E402

SRC, OUT = HERE / "src", HERE / "svg"


def draw(source: Path) -> str:
    spec = importlib.util.spec_from_file_location(source.stem, source)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module.diagram().svg(source.stem.replace("_", "-"))


def same(target: Path, svg: str) -> bool:
    """Whether the file already shows this picture.

    A tool that passes on the file can add a signed note about its origin
    (C2PA, Content Credentials). The note changes nothing in the picture, so
    it is left out of the comparison, and such a file is not written again.
    """
    if not target.exists():
        return False
    text = target.read_text(encoding="utf-8")
    text = re.sub(r"<metadata><c2pa:manifest.*?</c2pa:manifest></metadata>", "", text, flags=re.S)
    return text.replace(' xmlns:c2pa="http://c2pa.org/manifest"', "") == svg


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--check", action="store_true", help="write nothing; exit 1 if a file is missing or out of date")
    ap.add_argument("--png", metavar="DIR", help="also write PNG files into DIR (needs cairosvg)")
    args = ap.parse_args()

    problems, wanted = [], {}
    for source in sorted(SRC.glob("*.py")):
        target = OUT / f"{source.stem.replace('_', '-')}.svg"
        try:
            wanted[target] = draw(source)
        except LayoutError as err:
            problems.append(f"{source.name}: {err}")
    for target in sorted(OUT.glob("*.svg")):
        if target not in wanted and not problems:
            problems.append(f"{target.name}: no description in src/; delete the file")
    if args.check:
        for target, svg in wanted.items():
            if not same(target, svg):
                problems.append(f"{target.name}: out of date; run generate.py")
    elif not any(": " in p and p.split(":")[0].endswith(".py") for p in problems):
        OUT.mkdir(exist_ok=True)
        for target, svg in wanted.items():
            if not same(target, svg):
                target.write_text(svg, encoding="utf-8")
    for p in problems:
        print(p, file=sys.stderr)
    if problems:
        return 1
    if args.png:
        try:
            import cairosvg
        except ImportError:
            print("--png needs cairosvg; docs/entwurf/bilder/scenarios/gen_scenarios.py says how to install it", file=sys.stderr)
            return 2
        folder = Path(args.png)
        folder.mkdir(parents=True, exist_ok=True)
        for target, svg in wanted.items():
            cairosvg.svg2png(bytestring=svg.encode(), write_to=str(folder / f"{target.stem}.png"), scale=2)
    print(f"{len(wanted)} diagrams {'are up to date' if args.check else 'written'}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
