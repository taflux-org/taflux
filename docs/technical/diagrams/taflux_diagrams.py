"""Small framework that draws the diagrams of the taflux documentation as SVG.

The rules for using it: guideline.md in this folder. Needs Python 3.9 or
newer and nothing else.

Colours, font, tiles, icons, frames and line styles come from
docs/entwurf/bilder/scenarios/gen_scenarios.py. That script places every
tile by pixel; here a tile is placed by column and row, and the framework
works out sizes, lines and the size of the picture.

Two kinds of diagram:

  Graph     tiles in a grid, connected by lines (context, components,
            data flow, deployment, user flow)
  Sequence  participants side by side, messages from top to bottom

Both check what they draw and raise LayoutError instead of writing a
picture with cut text, overlapping tiles or a line through a tile.
"""
from __future__ import annotations

from dataclasses import dataclass, field

FONT = "system-ui, -apple-system, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif"

C = {
    "bg": "#F7F8FA", "ink": "#1F2937", "muted": "#6B7280", "line": "#9CA3AF", "frame": "#CBD5E1",
    "server": "#0E7490", "server_bg": "#ECFEFF",
    "endpoint": "#4338CA", "endpoint_bg": "#EEF2FF",
    "cloud": "#C2410C", "cloud_bg": "#FFF7ED",
    "local": "#111827", "local_bg": "#F3F4F6",
    "person": "#374151", "person_bg": "#FFFFFF",
    "ok": "#15803D", "ok_bg": "#F0FDF4",
    "cross": "#EA580C",
    "db": "#A16207", "db_bg": "#FEFCE8",
    "editor": "#BE185D", "editor_bg": "#FDF2F8",
    "trusted": "#0F766E", "trusted_bg": "#F0FDFA",
    "idp": "#0369A1", "idp_bg": "#F0F9FF",
    "stop": "#C2410C", "stop_bg": "#FFF7ED",
}

# kind of tile -> (colour key, icon)
KINDS = {
    "person": ("person", "person"),
    "editor": ("editor", "markdown"),
    "cloud_ai": ("cloud", "cloudai"),
    "local_ai": ("local", "localai"),
    "model": ("trusted", "localai"),
    "program": ("cloud", "server"),
    "endpoint": ("endpoint", "plug"),
    "service": ("server", "indexer"),
    "module": ("server", "server"),
    "gate": ("trusted", "shield"),
    "git": ("server", "git"),
    "db": ("db", "db"),
    "idp": ("idp", "idcard"),
    # user flow and state
    "screen": ("editor", "markdown"),
    "step": ("server", None),
    "decision": ("idp", None),
    "ok": ("ok", None),
    "stop": ("stop", None),
}

_STROKE = 'fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"'
ICONS = {
    "git": f'<g {_STROKE}><circle cx="6" cy="5" r="2.4"/><circle cx="6" cy="19" r="2.4"/><circle cx="18" cy="8" r="2.4"/>'
           '<path d="M6 7.4v9.2M18 10.4c0 4-6 3.6-11 6.6"/></g>',
    "indexer": f'<g {_STROKE}><ellipse cx="9" cy="5" rx="6" ry="2.4"/><path d="M3 5v10c0 1.3 2.7 2.4 6 2.4M15 5v4"/>'
               '<path d="M3 10c0 1.3 2.7 2.4 6 2.4"/><circle cx="16" cy="15" r="3.6"/><path d="M18.6 17.6L22 21"/></g>',
    "plug": f'<g {_STROKE}><path d="M9 2v5M15 2v5"/><rect x="5" y="7" width="14" height="7" rx="2"/>'
            '<path d="M12 14v3a4 4 0 0 1-4 4H6"/></g>',
    "cloudai": f'<g {_STROKE}><path d="M7 19h10.5a4.5 4.5 0 0 0 .6-8.96A6 6 0 0 0 6.4 9.2 5 5 0 0 0 7 19z"/>'
               '<path d="M12 10.5v5M9.5 13h5"/></g>',
    "localai": f'<g {_STROKE}><rect x="6" y="6" width="12" height="12" rx="2"/><rect x="9.5" y="9.5" width="5" height="5" rx="1"/>'
               '<path d="M9 2.5V6M15 2.5V6M9 18v3.5M15 18v3.5M2.5 9H6M2.5 15H6M18 9h3.5M18 15h3.5"/></g>',
    "db": f'<g {_STROKE}><ellipse cx="12" cy="5" rx="7.5" ry="2.8"/><path d="M4.5 5v14c0 1.5 3.4 2.8 7.5 2.8s7.5-1.3 7.5-2.8V5"/>'
          '<path d="M4.5 12c0 1.5 3.4 2.8 7.5 2.8s7.5-1.3 7.5-2.8"/></g>',
    "markdown": f'<g {_STROKE}><rect x="1.5" y="5" width="21" height="14" rx="2.5"/><path d="M5.5 15V9l2.5 3 2.5-3v6"/>'
                '<path d="M16.5 9v6M14.5 13l2 2 2-2"/></g>',
    "shield": f'<g {_STROKE}><path d="M12 2.5l8 3v6c0 5-3.4 8.6-8 10-4.6-1.4-8-5-8-10v-6z"/><path d="M8.5 12l2.5 2.5 4.5-5"/></g>',
    "idcard": f'<g {_STROKE}><rect x="2" y="5" width="20" height="14" rx="2.5"/><circle cx="8" cy="11" r="2.2"/>'
              '<path d="M4.8 16.2c.7-1.6 1.9-2.4 3.2-2.4s2.5.8 3.2 2.4M14 10h5M14 13.5h4"/></g>',
    "person": '<g fill="currentColor"><circle cx="12" cy="7" r="4.2"/><path d="M3.5 22c0-5 3.8-8.5 8.5-8.5s8.5 3.5 8.5 8.5z"/></g>',
    "server": f'<g {_STROKE}><rect x="3" y="3" width="18" height="7" rx="1.5"/><rect x="3" y="14" width="18" height="7" rx="1.5"/></g>'
              '<g fill="currentColor"><circle cx="7" cy="6.5" r="1.2"/><circle cx="7" cy="17.5" r="1.2"/></g>',
}

# line style -> (colour, width, dash, words for the legend)
LINES = {
    "data": (C["server"], 2, "", "data path: the arrow points where the data goes"),
    "use": (C["line"], 1.8, "", "uses"),
    "next": (C["ink"], 1.8, "", "next step"),
    "sign_in": (C["idp"], 2, "2 5", "sign-in"),
    "planned": (C["cross"], 2.4, "8 5", "planned, not built"),
}


class LayoutError(Exception):
    """The diagram as described cannot be drawn cleanly."""


# ---- text ---------------------------------------------------------------------
# Widths of Helvetica/Arial in 1/1000 of the font size. The reader's system
# font can be a little wider, so every width gets a margin (WIDER).
_W = dict(zip(
    " !\"#$%&'()*+,-./:;<=>?@[\\]^_`{|}~",
    (278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 278, 278, 584, 584, 584, 556,
     1015, 278, 278, 278, 469, 556, 333, 334, 260, 334, 584)))
_W.update({d: 556 for d in "0123456789"})
_W.update(zip("ABCDEFGHIJKLMNOPQRSTUVWXYZ",
              (667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722,
               667, 944, 667, 667, 611)))
_W.update(zip("abcdefghijklmnopqrstuvwxyz",
              (556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556,
               500, 722, 500, 500, 500)))
WIDER = 1.07
MAX_WIDTH = 1240       # wider pictures are shrunk on a page until their text is too small to read


def width(s: str, size: float, bold: bool = False) -> float:
    return sum(_W.get(ch, 600) for ch in s) / 1000 * size * WIDER * (1.06 if bold else 1)


def esc(s: str) -> str:
    return s.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;").replace('"', "&quot;")


def num(v: float) -> str:
    return f"{v:.1f}".rstrip("0").rstrip(".")


def text(x, y, s, size=14, weight=400, fill=None, anchor="start") -> str:
    return (f'<text x="{num(x)}" y="{num(y)}" font-size="{num(size)}" font-weight="{weight}" '
            f'fill="{fill or C["ink"]}" text-anchor="{anchor}">{esc(s)}</text>')


def icon(name, x, y, size, color) -> str:
    return (f'<svg x="{num(x)}" y="{num(y)}" width="{size}" height="{size}" viewBox="0 0 24 24" '
            f'style="color:{color}">{ICONS[name]}</svg>')


def path(points, line, arrow=True) -> str:
    color, w, dash, _ = LINES[line]
    d = "M" + " L".join(f"{num(x)},{num(y)}" for x, y in points)
    marks = f' marker-start="url(#dot)" marker-end="url(#dot)"' if line == "use" else (
        f' marker-end="url(#arrow-{line})"' if arrow else "")
    return (f'<path d="{d}" fill="none" stroke="{color}" stroke-width="{w}"'
            + (f' stroke-dasharray="{dash}"' if dash else "") + f' stroke-linejoin="round"{marks}/>')


def badge(cx, cy, n) -> str:
    return (f'<circle cx="{num(cx)}" cy="{num(cy)}" r="10" fill="{C["idp"]}" stroke="#FFFFFF" stroke-width="2"/>'
            + text(cx, cy + 4, str(n), 11, 700, "#FFFFFF", "middle"))


def legend(lines, x, y, limit) -> tuple[list[str], float]:
    """The line styles used, wrapped at `limit`. Returns markup and the last y."""
    out, cx = [], x
    for line in lines:
        words = LINES[line][3]
        need = 48 + width(words, 12) + 28
        if cx > x and cx + need > limit:
            cx, y = x, y + 22
        out += [path([(cx, y), (cx + 38, y)], line), text(cx + 48, y + 4, words, 12, 400, C["muted"])]
        cx += need
    return out, y


def document(name, title, desc, w, h, body) -> str:
    if w > MAX_WIDTH:
        raise LayoutError(f"{w:.0f} wide, at most {MAX_WIDTH}: use fewer columns, shorter words or smaller gaps")
    markers = "".join(
        f'<marker id="arrow-{k}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" '
        f'orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="{v[0]}"/></marker>'
        for k, v in LINES.items() if k != "use")
    dot = ('<marker id="dot" viewBox="0 0 10 10" refX="5" refY="5" markerWidth="6" markerHeight="6">'
           f'<circle cx="5" cy="5" r="4" fill="{C["line"]}"/></marker>')
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {num(w)} {num(h)}" width="{num(w)}" height="{num(h)}" '
            f'font-family="{FONT}" role="img" aria-labelledby="t-{name} d-{name}">\n'
            f'<title id="t-{name}">{esc(title)}</title>\n<desc id="d-{name}">{esc(desc)}</desc>\n'
            f'<defs>{markers}{dot}</defs>\n<rect width="{num(w)}" height="{num(h)}" rx="16" fill="{C["bg"]}"/>\n'
            + "\n".join(body) + "\n</svg>\n")


def _tidy(points):
    """Without repeated points and without points in the middle of a straight piece."""
    out = []
    for p in points:
        if out and p == out[-1]:
            continue
        if len(out) > 1 and (out[-2][0] == out[-1][0] == p[0] or out[-2][1] == out[-1][1] == p[1]):
            out[-1] = p
        else:
            out.append(p)
    return out


# ---- Graph --------------------------------------------------------------------
@dataclass
class Tile:
    id: str
    kind: str
    col: float
    row: float
    title: str
    sub: tuple[str, ...]
    planned: bool = False
    x: float = 0
    y: float = 0
    w: float = 0
    h: float = 0

    @property
    def cx(self):
        return self.x + self.w / 2

    @property
    def cy(self):
        return self.y + self.h / 2


@dataclass
class Link:
    a: str
    b: str
    line: str
    label: str = ""
    sides: str = ""      # two letters, start and end: l r t b
    bend: float = 0.5    # where the line turns, from 0 (start) to 1 (end)
    points: list = field(default_factory=list)


@dataclass
class Frame:
    label: str
    tiles: tuple[str, ...]
    icon: str = "server"
    pad: float = 16


class Graph:
    """Tiles in a grid. `gap_x` and `gap_y` are the free space between them."""

    def __init__(self, title, desc, gap_x=64, gap_y=34, margin=30):
        self.title, self.desc = title, desc
        self.gap_x, self.gap_y, self.margin = gap_x, gap_y, margin
        self.tiles: dict[str, Tile] = {}
        self.links: list[Link] = []
        self.frames: list[Frame] = []

    def tile(self, id, kind, col, row, title, *sub, planned=False):
        if id in self.tiles:
            raise LayoutError(f"tile {id!r} given twice")
        self.tiles[id] = Tile(id, kind, col, row, title, tuple(sub), planned)

    def link(self, a, b, line="data", label="", sides="", bend=0.5):
        for t in (a, b):
            if t not in self.tiles:
                raise LayoutError(f"line to an unknown tile {t!r}")
        self.links.append(Link(a, b, line, label, sides, bend))

    def frame(self, label, *tiles, icon="server", pad=16):
        self.frames.append(Frame(label, tiles, icon, pad))

    # -- sizes and places
    def _measure(self):
        for t in self.tiles.values():
            room = 0 if KINDS[t.kind][1] is None else 38
            t.w = max([width(t.title, 14, True)] + [width(s, 12) for s in t.sub]) + 24 + room
            t.w = max(t.w, 112)
            t.h = 26 + 17 * len(t.sub) + 16
        cols = sorted({t.col for t in self.tiles.values()})
        rows = sorted({t.row for t in self.tiles.values()})
        # A tile between two columns or rows (col 1.5) lies in the middle of both.
        whole_c = [c for c in cols if c == int(c)]
        whole_r = [r for r in rows if r == int(r)]
        cw = {c: max(t.w for t in self.tiles.values() if t.col == c) for c in whole_c}
        rh = {r: max(t.h for t in self.tiles.values() if t.row == r) for r in whole_r}
        # Room for what a frame draws around its tiles.
        left = self.margin + (18 if self.frames else 0)
        # A line that leaves and enters at the top runs above the tiles.
        above = any(l.sides == "tt" for l in self.links)
        top = self.margin + (44 if self.frames else 0) + (24 if above else 0)
        xc, x = {}, left
        for c in whole_c:
            xc[c] = x + cw[c] / 2
            x += cw[c] + self.gap_x
        yc, y = {}, top
        for r in whole_r:
            yc[r] = y + rh[r] / 2
            y += rh[r] + self.gap_y

        def at(v, known):
            if v in known:
                return known[v]
            lo, hi = int(v), int(v) + 1
            if lo not in known or hi not in known:
                raise LayoutError(f"place {v} lies between two that are empty")
            return known[lo] + (known[hi] - known[lo]) * (v - lo)

        for t in self.tiles.values():
            if t.col in cw:
                t.w = cw[t.col]
            t.x, t.y = at(t.col, xc) - t.w / 2, at(t.row, yc) - t.h / 2

    def _route(self):
        ends: dict[tuple[str, str], list] = {}
        for i, l in enumerate(self.links):
            a, b = self.tiles[l.a], self.tiles[l.b]
            if not l.sides:
                if a.col == b.col:
                    l.sides = "bt" if a.row < b.row else "tb"
                else:
                    l.sides = "rl" if a.col < b.col else "lr"
            ends.setdefault((l.a, l.sides[0]), []).append((i, 0, b))
            ends.setdefault((l.b, l.sides[1]), []).append((i, 1, a))
        port = {}
        for (tid, side), group in ends.items():
            t = self.tiles[tid]
            across = side in "tb"
            group.sort(key=lambda e: (e[2].cx if across else e[2].cy, e[0]))
            size = t.w if across else t.h
            step = min(18 if not across else 34, size / (len(group) + 1))
            for k, (i, end, _) in enumerate(group):
                off = (k - (len(group) - 1) / 2) * step
                port[(i, end)] = {
                    "l": (t.x, t.cy + off), "r": (t.x + t.w, t.cy + off),
                    "t": (t.cx + off, t.y), "b": (t.cx + off, t.y + t.h)}[side]
        for i, l in enumerate(self.links):
            (x1, y1), (x2, y2) = port[(i, 0)], port[(i, 1)]
            s, e = l.sides
            a, b = self.tiles[l.a], self.tiles[l.b]
            clear = 6 if l.line == "use" else 3
            step = {"l": (-1, 0), "r": (1, 0), "t": (0, -1), "b": (0, 1)}
            # Tiles facing each other: one straight line, not a small step.
            if s in "lr" and e in "lr" and a.y + 8 < y1 < a.y + a.h - 8 and b.y + 8 < y1 < b.y + b.h - 8 and s != e:
                y2 = y1
            if s in "tb" and e in "tb" and s != e and b.x + 8 < x1 < b.x + b.w - 8:
                x2 = x1
            x1, y1 = x1 + step[s][0] * clear, y1 + step[s][1] * clear
            x2, y2 = x2 + step[e][0] * clear, y2 + step[e][1] * clear
            if s in "lr" and e in "lr":
                if s == e:
                    out = (max if s == "r" else min)(x1, x2) + (22 if s == "r" else -22)
                    pts = [(x1, y1), (out, y1), (out, y2), (x2, y2)]
                else:
                    m = x1 + (x2 - x1) * l.bend
                    pts = [(x1, y1), (m, y1), (m, y2), (x2, y2)]
            elif s in "tb" and e in "tb":
                if s == e:
                    out = (max if s == "b" else min)(y1, y2) + (20 if s == "b" else -20)
                    pts = [(x1, y1), (x1, out), (x2, out), (x2, y2)]
                else:
                    m = y1 + (y2 - y1) * l.bend
                    pts = [(x1, y1), (x1, m), (x2, m), (x2, y2)]
            elif s in "lr":
                pts = [(x1, y1), (x2, y1), (x2, y2)]
            else:
                pts = [(x1, y1), (x1, y2), (x2, y2)]
            l.points = _tidy(pts)

    # -- checks
    def _check(self, labels):
        ts = list(self.tiles.values())
        for i, a in enumerate(ts):
            for b in ts[i + 1:]:
                if a.x < b.x + b.w and b.x < a.x + a.w and a.y < b.y + b.h and b.y < a.y + a.h:
                    raise LayoutError(f"tiles {a.id!r} and {b.id!r} overlap")
        for l in self.links:
            for (x1, y1), (x2, y2) in zip(l.points, l.points[1:]):
                lo_x, hi_x, lo_y, hi_y = min(x1, x2), max(x1, x2), min(y1, y2), max(y1, y2)
                for t in ts:
                    if hi_x > t.x + 1 and lo_x < t.x + t.w - 1 and hi_y > t.y + 1 and lo_y < t.y + t.h - 1:
                        raise LayoutError(f"the line {l.a} -> {l.b} runs through the tile {t.id!r}")
        pieces = [(l, p, q) for l in self.links for p, q in zip(l.points, l.points[1:])]
        for i, (l, p, q) in enumerate(pieces):
            for m, r, s in pieces[i + 1:]:
                if m is l or (m.line == l.line and (m.a == l.a or m.b == l.b)):
                    continue        # lines of one style may share a piece at a common tile
                for k in (0, 1):    # 0: both vertical, 1: both horizontal
                    if p[k] == q[k] and r[k] == s[k] and abs(p[k] - r[k]) < 4:
                        lo, hi = max(min(p[1 - k], q[1 - k]), min(r[1 - k], s[1 - k])), min(max(p[1 - k], q[1 - k]), max(r[1 - k], s[1 - k]))
                        if hi - lo > 4:
                            raise LayoutError(f"the lines {l.a} -> {l.b} and {m.a} -> {m.b} lie on each other: change `bend`")
        for l, p, q in pieces:
            for name, x, y, w, h in labels:
                if name != l.label and min(p[0], q[0]) < x + w and x < max(p[0], q[0]) and min(p[1], q[1]) < y + h and y < max(p[1], q[1]):
                    raise LayoutError(f"the label {name!r} covers the line {l.a} -> {l.b}")
        for i, (name, x, y, w, h) in enumerate(labels):
            for t in ts:
                if x < t.x + t.w and t.x < x + w and y < t.y + t.h and t.y < y + h:
                    raise LayoutError(f"the label {name!r} covers the tile {t.id!r}: make the gap larger")
            for other, x2, y2, w2, h2 in labels[i + 1:]:
                if x < x2 + w2 and x2 < x + w and y < y2 + h2 and y2 < y + h:
                    raise LayoutError(f"the labels {name!r} and {other!r} overlap")

    def _label(self, l):
        """Where the words of a line stand: on its longest piece."""
        (x1, y1), (x2, y2) = max(zip(l.points, l.points[1:]),
                                 key=lambda s: (abs(s[0][0] - s[1][0]) + abs(s[0][1] - s[1][1])))
        rows = l.label.split("\n")
        w, h = max(width(r, 12) for r in rows) + 10, 16 * len(rows) + 2
        return (l.label, (x1 + x2) / 2 - w / 2, (y1 + y2) / 2 - h / 2, w, h)

    def svg(self, name) -> str:
        self._measure()
        self._route()
        labels = [self._label(l) for l in self.links if l.label]
        self._check(labels)
        for l in self.links:
            if l.label and l.line != "use":
                name_, x, y, w, h = self._label(l)
                ex, ey = l.points[-1]
                if x - 8 < ex < x + w + 8 and y - 8 < ey < y + h + 8:
                    raise LayoutError(f"the label {name_!r} covers the arrow {l.a} -> {l.b}: make the gap larger or leave the label out")
        for name_, x, y, _, _ in labels:
            if x < 8 or y < 8:
                raise LayoutError(f"the label {name_!r} is cut off at the edge: make the margin larger")
        body, right, bottom = [], 0.0, 0.0
        for f in self.frames:
            inside = [self.tiles[t] for t in f.tiles]
            x = min(t.x for t in inside) - f.pad
            y = min(t.y for t in inside) - f.pad - 26
            x2 = max(max(t.x + t.w for t in inside) + f.pad, x + 60 + width(f.label, 13, True))
            y2 = max(t.y + t.h for t in inside) + f.pad
            for t in self.tiles.values():
                if t.id not in f.tiles and x < t.x + t.w and t.x < x2 and y < t.y + t.h and t.y < y2:
                    raise LayoutError(f"the frame {f.label!r} covers the tile {t.id!r}, which is not in it")
            body += [f'<rect x="{num(x)}" y="{num(y)}" width="{num(x2 - x)}" height="{num(y2 - y)}" rx="14" fill="#FFFFFF" '
                     f'stroke="{C["frame"]}" stroke-width="1.5" stroke-dasharray="6 5"/>',
                     icon(f.icon, x + 12, y + 8, 18, C["muted"]), text(x + 38, y + 22, f.label, 13, 600, C["muted"])]
            right, bottom = max(right, x2), max(bottom, y2)
        body += [path(l.points, l.line) for l in self.links]
        for t in self.tiles.values():
            key, ic = KINDS[t.kind]
            col, bg = C[key], C[key + "_bg"]
            rx = t.h / 2 if t.kind in ("ok", "stop") else (4 if t.kind == "decision" else 10)
            dash = ' stroke-dasharray="8 5"' if t.planned or t.kind == "decision" else ""
            body.append(f'<rect x="{num(t.x)}" y="{num(t.y)}" width="{num(t.w)}" height="{num(t.h)}" rx="{num(rx)}" '
                        f'fill="{bg}" stroke="{col}" stroke-width="1.6"{dash}/>')
            if ic:
                body.append(icon(ic, t.x + 11, t.cy - 13, 26, col))
                tx, anchor = t.x + 46, "start"
            else:
                tx, anchor = t.cx, "middle"
            y = t.cy - 17 * len(t.sub) / 2 + 5
            body.append(text(tx, y, t.title, 14, 600, col, anchor))
            for k, s in enumerate(t.sub):
                body.append(text(tx, y + 17 * (k + 1), s, 12, 400, C["muted"], anchor))
            right, bottom = max(right, t.x + t.w), max(bottom, t.y + t.h)
        for words, x, y, w, h in labels:
            body.append(f'<rect x="{num(x)}" y="{num(y)}" width="{num(w)}" height="{num(h)}" rx="5" fill="#FFFFFF" fill-opacity="0.94"/>')
            for k, r in enumerate(words.split("\n")):
                body.append(text(x + w / 2, y + 13 + 16 * k, r, 12, 400, C["ink"], "middle"))
            right, bottom = max(right, x + w), max(bottom, y + h)
        for l in self.links:
            right = max([right] + [p[0] for p in l.points])
            bottom = max([bottom] + [p[1] for p in l.points])
        used = [k for k in LINES if any(l.line == k for l in self.links)]
        marks, y = legend(used, self.margin, bottom + 34, max(right, 420))
        body += marks
        w = max([right] + [self.margin + 48 + width(LINES[k][3], 12) for k in used]) + self.margin
        return document(name, self.title, self.desc, w, y + 22, body)


# ---- Sequence -----------------------------------------------------------------
class Sequence:
    """Participants side by side, messages from top to bottom, numbered."""

    def __init__(self, title, desc, gap=60, margin=30):
        self.title, self.desc, self.gap, self.margin = title, desc, gap, margin
        self.people: list[tuple[str, str, str, tuple[str, ...]]] = []
        self.rows: list[tuple] = []

    def participant(self, id, kind, title, *sub):
        self.people.append((id, kind, title, sub))

    def message(self, a, b, words, answer=False):
        self.rows.append(("message", a, b, words.split("\n"), answer))

    def own(self, a, words):
        self.rows.append(("own", a, words.split("\n")))

    def section(self, words):
        """A line across the picture that names what follows."""
        self.rows.append(("section", words))

    def svg(self, name) -> str:
        ids = [p[0] for p in self.people]
        for r in self.rows:
            for who in (r[1:3] if r[0] == "message" else r[1:2] if r[0] == "own" else ()):
                if who not in ids:
                    raise LayoutError(f"unknown participant {who!r}")
        tw = [max([width(t, 14, True)] + [width(s, 12) for s in sub]) + 62 for _, _, t, sub in self.people]
        th = 42 + 17 * max(len(p[3]) for p in self.people)
        need = [(tw[i] + tw[i + 1]) / 2 + self.gap / 2 for i in range(len(ids) - 1)]
        for r in self.rows:
            if r[0] == "message":
                a, b = sorted((ids.index(r[1]), ids.index(r[2])))
                room, want = sum(need[a:b]), max(width(w, 12.5) for w in r[3]) + 52
                if room < want:
                    for i in range(a, b):
                        need[i] += (want - room) / (b - a)
            elif r[0] == "own" and ids.index(r[1]) < len(need):
                i = ids.index(r[1])
                need[i] = max(need[i], max(width(w, 12.5) for w in r[2]) + 62)
        cx = [self.margin + tw[0] / 2]
        for n in need:
            cx.append(cx[-1] + n)
        right = cx[-1] + tw[-1] / 2
        for r in self.rows:
            if r[0] == "own" and r[1] == ids[-1]:
                right = max(right, cx[-1] + 46 + max(width(w, 12.5) for w in r[2]))
        top = self.margin
        y = top + th + 20
        marks, step = [], 0
        for r in self.rows:
            if r[0] == "section":
                y += 14
                marks += [f'<rect x="{self.margin}" y="{num(y)}" width="{num(right - self.margin)}" height="24" rx="6" fill="{C["idp_bg"]}" '
                          f'stroke="{C["frame"]}"/>', text(self.margin + 12, y + 16.5, r[1], 12.5, 600, C["idp"])]
                y += 36
                continue
            words = r[-2] if r[0] == "message" else r[2]
            step += 1
            y += 16 * len(words) + 12
            if r[0] == "message":
                a, b = cx[ids.index(r[1])], cx[ids.index(r[2])]
                s = 1 if b > a else -1
                for k, w in enumerate(words):
                    tx = (a + b) / 2 + 9 * s
                    ww = width(w, 12.5) + 8
                    ty = y - 9 - 16 * (len(words) - 1 - k)
                    marks += [f'<rect x="{num(tx - ww / 2)}" y="{num(ty - 12)}" width="{num(ww)}" height="16" fill="{C["bg"]}"/>',
                              text(tx, ty, w, 12.5, 400, C["ink"], "middle")]
                color = C["muted"] if r[4] else C["ink"]
                dash = ' stroke-dasharray="5 4"' if r[4] else ""
                marks += [f'<path d="M{num(a)},{num(y)} L{num(b - 3 * s)},{num(y)}" stroke="{color}" stroke-width="1.8" fill="none"{dash} '
                          'marker-end="url(#arrow-next)"/>', badge(a, y, step)]
                y += 8
            else:
                a = cx[ids.index(r[1])]
                h = 16 * len(words) + 10
                y0 = y - h + 4
                ww = max(width(w, 12.5) for w in words) + 24
                marks.append(f'<rect x="{num(a + 14)}" y="{num(y0)}" width="{num(ww)}" height="{num(h)}" rx="6" fill="#FFFFFF" stroke="{C["frame"]}"/>')
                marks += [text(a + 26, y0 + 17 + 16 * k, w, 12.5) for k, w in enumerate(words)]
                marks.append(badge(a, y0 + h / 2, step))
                y += 10
        end = y + 16
        body = [f'<line x1="{num(x)}" y1="{num(top + th)}" x2="{num(x)}" y2="{num(end)}" stroke="{C["frame"]}" stroke-width="1.5"/>' for x in cx]
        for (pid, kind, title, sub), x, w in zip(self.people, cx, tw):
            key, ic = KINDS[kind]
            col, bg = C[key], C[key + "_bg"]
            body += [f'<rect x="{num(x - w / 2)}" y="{top}" width="{num(w)}" height="{th}" rx="10" fill="{bg}" stroke="{col}" stroke-width="1.6"/>',
                     icon(ic or "server", x - w / 2 + 11, top + th / 2 - 13, 26, col)]
            yy = top + th / 2 - 17 * len(sub) / 2 + 5
            body.append(text(x - w / 2 + 46, yy, title, 14, 600, col))
            body += [text(x - w / 2 + 46, yy + 17 * (k + 1), s, 12, 400, C["muted"]) for k, s in enumerate(sub)]
        return document(name, self.title, self.desc, right + self.margin, end + 20, body + marks)
