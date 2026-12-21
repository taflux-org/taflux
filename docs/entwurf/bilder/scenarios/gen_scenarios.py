"""Generate four taflux deployment-scenario diagrams with one shared visual language.

Scenarios 3 and 4 show the identity provider (IdP) with badges (formerly variant A).

Layout reads left to right: people -> AI app -> MCP endpoint -> indexer -> Git.

Logos: put brand SVG files next to this script as
    logos/claude.svg   logos/ollama.svg
(for example the 24x24 single-colour icons from Simple Icons). The script inlines
them in place of the neutral icons and adds the trademark line from CREDIT.
Without those files the neutral icons (cloud / chip) are used.

Usage: python3 gen_scenarios.py <output-folder> [--titles with|without|both] [--png] [--png-width N]

SVG only needs Python 3, nothing else:
    cd docs/entwurf/bilder/scenarios && python3 gen_scenarios.py .

PNG (--png) needs cairosvg, and cairosvg needs the C library cairo. On a Mac, once:
    brew install cairo
    python3 -m venv ~/.venvs/taflux-bilder
    ~/.venvs/taflux-bilder/bin/pip install cairosvg
The venv lies outside the project, so nothing of it lands in git. No `source ... activate`
is needed: call the Python of the venv directly:
    cd docs/entwurf/bilder/scenarios && ~/.venvs/scenarios/bin/python gen_scenarios.py . --png
If it stops with "no library called cairo was found", Python does not find Homebrew's cairo;
run it with the folder of Homebrew's libraries:
    DYLD_FALLBACK_LIBRARY_PATH="$(brew --prefix)/lib" ~/.venvs/taflux-bilder/bin/python gen_scenarios.py . --png

Fonts: cairosvg draws the text with a font of FONT (below) that the machine has, so a PNG
made on a Mac looks different from one made on Linux (the PNGs so far were made on Linux,
with Liberation Sans). Always render all PNGs on the same machine in one run, or they will
not match. The SVGs are not
affected: the program that shows them chooses the font.
"""
import re
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
LOGO_DIR = HERE / "logos"
CREDIT = "Claude is a trademark of Anthropic PBC. Ollama is a trademark of its owner."

W, H = 1200, 980
FONT = "system-ui, -apple-system, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif"

C = {
    "bg": "#F7F8FA", "ink": "#1F2937", "muted": "#6B7280", "line": "#9CA3AF", "frame": "#CBD5E1",
    "server": "#0E7490", "server_bg": "#ECFEFF",
    "endpoint": "#4338CA", "endpoint_bg": "#EEF2FF",
    "claude": "#C2410C", "claude_bg": "#FFF7ED",
    "ollama": "#111827", "ollama_bg": "#F3F4F6",
    "person": "#374151",
    "mgmt": "#7C3AED", "mgmt_bg": "#F5F3FF",
    "staff": "#15803D", "staff_bg": "#F0FDF4",
    "cross": "#EA580C",
    "db": "#A16207", "db_bg": "#FEFCE8",
    "editor": "#BE185D", "editor_bg": "#FDF2F8",
    "trusted": "#0F766E", "trusted_bg": "#F0FDFA",
    "idp": "#0369A1", "idp_bg": "#F0F9FF",
    "g_board": "#7C3AED", "g_dev": "#2563EB", "g_staff": "#16A34A",
}

DEFS = f"""
<defs>
  <marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
    <path d="M0,0 L10,5 L0,10 z" fill="{C['server']}"/></marker>
  <marker id="arrow-x" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
    <path d="M0,0 L10,5 L0,10 z" fill="{C['cross']}"/></marker>
  <marker id="dot" viewBox="0 0 10 10" refX="5" refY="5" markerWidth="6" markerHeight="6">
    <circle cx="5" cy="5" r="4" fill="{C['line']}"/></marker>
  <symbol id="i-git" viewBox="0 0 24 24"><g fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
    <circle cx="6" cy="5" r="2.4"/><circle cx="6" cy="19" r="2.4"/><circle cx="18" cy="8" r="2.4"/>
    <path d="M6 7.4v9.2M18 10.4c0 4-6 3.6-11 6.6"/></g></symbol>
  <symbol id="i-indexer" viewBox="0 0 24 24"><g fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
    <ellipse cx="9" cy="5" rx="6" ry="2.4"/><path d="M3 5v10c0 1.3 2.7 2.4 6 2.4M15 5v4"/><path d="M3 10c0 1.3 2.7 2.4 6 2.4"/>
    <circle cx="16" cy="15" r="3.6"/><path d="M18.6 17.6L22 21"/></g></symbol>
  <symbol id="i-plug" viewBox="0 0 24 24"><g fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
    <path d="M9 2v5M15 2v5"/><rect x="5" y="7" width="14" height="7" rx="2"/><path d="M12 14v3a4 4 0 0 1-4 4H6"/></g></symbol>
  <symbol id="i-cloudai" viewBox="0 0 24 24"><g fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round">
    <path d="M7 19h10.5a4.5 4.5 0 0 0 .6-8.96A6 6 0 0 0 6.4 9.2 5 5 0 0 0 7 19z"/>
    <path d="M12 10.5v5M9.5 13h5"/></g></symbol>
  <symbol id="i-localai" viewBox="0 0 24 24"><g fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
    <rect x="6" y="6" width="12" height="12" rx="2"/><rect x="9.5" y="9.5" width="5" height="5" rx="1"/>
    <path d="M9 2.5V6M15 2.5V6M9 18v3.5M15 18v3.5M2.5 9H6M2.5 15H6M18 9h3.5M18 15h3.5"/></g></symbol>
  <symbol id="i-db" viewBox="0 0 24 24"><g fill="none" stroke="currentColor" stroke-width="2">
    <ellipse cx="12" cy="5" rx="7.5" ry="2.8"/><path d="M4.5 5v14c0 1.5 3.4 2.8 7.5 2.8s7.5-1.3 7.5-2.8V5"/><path d="M4.5 12c0 1.5 3.4 2.8 7.5 2.8s7.5-1.3 7.5-2.8"/></g></symbol>
  <symbol id="i-markdown" viewBox="0 0 24 24"><g fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
    <rect x="1.5" y="5" width="21" height="14" rx="2.5"/><path d="M5.5 15V9l2.5 3 2.5-3v6"/><path d="M16.5 9v6M14.5 13l2 2 2-2"/></g></symbol>
  <symbol id="i-shield" viewBox="0 0 24 24"><g fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
    <path d="M12 2.5l8 3v6c0 5-3.4 8.6-8 10-4.6-1.4-8-5-8-10v-6z"/><path d="M8.5 12l2.5 2.5 4.5-5"/></g></symbol>
  <symbol id="i-idcard" viewBox="0 0 24 24"><g fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
    <rect x="2" y="5" width="20" height="14" rx="2.5"/><circle cx="8" cy="11" r="2.2"/><path d="M4.8 16.2c.7-1.6 1.9-2.4 3.2-2.4s2.5.8 3.2 2.4M14 10h5M14 13.5h4"/></g></symbol>
  <symbol id="g-key" viewBox="0 0 24 24"><g fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round">
    <circle cx="8" cy="12" r="4"/><path d="M12 12h9M17.5 12v3.5M21 12v2.5"/></g></symbol>
  <symbol id="g-token" viewBox="0 0 24 24"><g fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round">
    <rect x="3" y="6" width="18" height="12" rx="2"/><path d="M7 10.5h10M7 14h6"/></g></symbol>
  <symbol id="g-funnel" viewBox="0 0 24 24"><path d="M3 4h18l-7 8.5v6.5l-4 2v-8.5z" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linejoin="round"/></symbol>
  <symbol id="i-person" viewBox="0 0 24 24"><g fill="currentColor">
    <circle cx="12" cy="7" r="4.2"/><path d="M3.5 22c0-5 3.8-8.5 8.5-8.5s8.5 3.5 8.5 8.5z"/></g></symbol>
  <symbol id="i-server" viewBox="0 0 24 24"><g fill="none" stroke="currentColor" stroke-width="2">
    <rect x="3" y="3" width="18" height="7" rx="1.5"/><rect x="3" y="14" width="18" height="7" rx="1.5"/></g>
    <g fill="currentColor"><circle cx="7" cy="6.5" r="1.2"/><circle cx="7" cy="17.5" r="1.2"/></g></symbol>
</defs>"""


def load_logo(name):
    """Return (viewBox, inner markup) of logos/<name>.svg, or None."""
    f = LOGO_DIR / f"{name}.svg"
    if not f.exists():
        return None
    src = f.read_text(encoding="utf-8")
    vb = re.search(r'viewBox="([^"]+)"', src)
    inner = re.search(r"<svg[^>]*>(.*)</svg>", src, re.S)
    if not (vb and inner):
        sys.exit(f"cannot read {f}: no viewBox or <svg> element")
    body = re.sub(r"<title>.*?</title>", "", inner.group(1), flags=re.S)
    return vb.group(1), body


LOGOS = {k: load_logo(k) for k in ("claude", "ollama")}
USE_LOGOS = any(LOGOS.values())


def esc(s):
    return s.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")


def text(x, y, s, size=14, weight=400, fill=None, anchor="start"):
    return (f'<text x="{x}" y="{y}" font-size="{size}" font-weight="{weight}" '
            f'fill="{fill or C["ink"]}" text-anchor="{anchor}">{esc(s)}</text>')


def icon(name, x, y, size, color):
    return f'<use href="#i-{name}" x="{x}" y="{y}" width="{size}" height="{size}" style="color:{color}"/>'


def logo_or_icon(logo_key, fallback, x, y, size, color):
    logo = LOGOS.get(logo_key)
    if not logo:
        return icon(fallback, x, y, size, color)
    vb, body = logo
    return (f'<svg x="{x}" y="{y}" width="{size}" height="{size}" viewBox="{vb}" '
            f'fill="currentColor" style="color:{color}">{body}</svg>')


BW, BH, CW = 168, 60, 160     # endpoint/indexer/git tile, client tile width


def tile(x, cy, w, ic_markup, title, sub, color, bg):
    """A component tile centred vertically on cy: icon left, two text lines."""
    y = cy - BH / 2
    return "\n".join([
        f'<rect x="{x}" y="{y}" width="{w}" height="{BH}" rx="10" fill="{bg}" stroke="{color}" stroke-width="1.6"/>',
        ic_markup(x + 12, cy - 14),
        text(x + 50, cy - 3, title, 14, 600, color),
        text(x + 50, cy + 15, sub, 12, 400, C["muted"]),
    ])


def git(x, cy):
    return tile(x, cy, BW, lambda a, b: icon("git", a, b, 28, C["server"]), "Git", "repository", C["server"], C["server_bg"])


def indexer(x, cy, sub="+ search databases"):
    return tile(x, cy, BW, lambda a, b: icon("indexer", a, b, 28, C["server"]), "Indexer", sub, C["server"], C["server_bg"])


DW = 130   # database tile width


def db(x, cy, sub, w=DW):
    return tile(x, cy, w, lambda a, b: icon("db", a, b, 28, C["db"]), "Database", sub, C["db"], C["db_bg"])


def endpoint(x, cy, sub):
    return tile(x, cy, BW, lambda a, b: icon("plug", a, b, 28, C["endpoint"]), "MCP endpoint", sub, C["endpoint"], C["endpoint_bg"])


CLIENTS = {
    "Claude": ("claude", "cloudai", "cloud AI", "claude", "claude_bg"),
    "Ollama": ("ollama", "localai", "local AI", "ollama", "ollama_bg"),
    "Trustworthy AI": (None, "shield", "e.g. a local model", "trusted", "trusted_bg"),
    "Editor": (None, "markdown", "Markdown", "editor", "editor_bg"),
}


def client(x, cy, name):
    key, fb, sub, col, bg = CLIENTS[name]
    col, bg = C[col], C[bg]
    return tile(x, cy, CW, lambda a, b: logo_or_icon(key, fb, a, b, 28, col), name, sub, col, bg)


def use_path(points):
    """Usage link along a polyline, dots at both ends."""
    d = "M" + " L".join(f"{x},{y}" for x, y in points)
    return (f'<path d="{d}" fill="none" stroke="{C["line"]}" stroke-width="1.8" stroke-linejoin="round" '
            f'marker-start="url(#dot)" marker-end="url(#dot)"/>')


def frame(x, y, w, h, ic, label, color=None):
    color = color or C["muted"]
    return "\n".join([
        f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="14" fill="#FFFFFF" stroke="{C["frame"]}" stroke-width="1.5" stroke-dasharray="6 5"/>',
        icon(ic, x + 14, y + 11, 20, color),
        text(x + 42, y + 27, label, 13, 600, color),
    ])


def group(x, y, w, h):
    return f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="14" fill="#FFFFFF" stroke="{C["frame"]}" stroke-width="1.5"/>'


def zone(x, y, w, h, label, color, bg):
    return "\n".join([
        f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="18" fill="{bg}" stroke="{color}" stroke-opacity="0.35" stroke-width="1.5"/>',
        text(x + 16, y + 26, label, 12, 700, color),
    ])


def person(cx, cy, label, color=None):
    color = color or C["person"]
    return "\n".join([icon("person", cx - 20, cy - 26, 40, color),
                      text(cx, cy + 30, label, 13, 600, color, anchor="middle")])


def flow(points, cross=False):
    d = "M" + " L".join(f"{x},{y}" for x, y in points)
    halo = (f'<path d="{d}" fill="none" stroke="#FFFFFF" stroke-width="8" stroke-linejoin="round"/>' if cross else "")
    col, mk = (C["cross"], "arrow-x") if cross else (C["server"], "arrow")
    extra = ' stroke-dasharray="8 5"' if cross else ""
    return halo + (f'<path d="{d}" fill="none" stroke="{col}" stroke-width="{2.6 if cross else 2}"'
            f'{extra} stroke-linejoin="round" marker-end="url(#{mk})"/>')


def use(x1, y1, x2, y2):
    return (f'<line x1="{x1}" y1="{y1}" x2="{x2}" y2="{y2}" stroke="{C["line"]}" stroke-width="1.8" '
            f'marker-start="url(#dot)" marker-end="url(#dot)"/>')


def legend(cross=False):
    y = H - (28 if USE_LOGOS else 22)       # room for the trademark line below
    out = [f'<path d="M70,{y} L30,{y}" stroke="{C["server"]}" stroke-width="2" marker-end="url(#arrow)"/>',
           text(78, y + 4, "data path (the indexer writes, the endpoint reads)", 12, 400, C["muted"]),
           f'<line x1="400" y1="{y}" x2="440" y2="{y}" stroke="{C["line"]}" stroke-width="1.8" marker-start="url(#dot)" marker-end="url(#dot)"/>',
           text(448, y + 4, "uses", 12, 400, C["muted"])]
    if cross:
        out += [f'<path d="M560,{y} L520,{y}" stroke="{C["cross"]}" stroke-width="2.6" stroke-dasharray="8 5" marker-end="url(#arrow-x)"/>',
                text(568, y + 4, "cross-zone git fetch (opened from the management side)", 12, 400, C["muted"])]
    if USE_LOGOS:
        out.append(text(30, H - 5, CREDIT, 9.5, 400, C["muted"]))   # own line below the legend
    return "\n".join(out)


def svg(n, title, subtitle, body, cross=False, h=None):
    global H
    keep, H = H, (h or H)
    try:
        return _svg(n, title, subtitle, body, cross)
    finally:
        H = keep


SHOW_TITLES = True     # set by --titles; without titles the empty top strip is cut off
TITLE_STRIP = 70       # height of the strip that holds the title and the subtitle


def _svg(n, title, subtitle, body, cross=False):
    # Title and subtitle stay in <title>/<desc> for screen readers in both versions.
    top = 0 if SHOW_TITLES else TITLE_STRIP
    vh = H - top
    heading = (f"{text(30, 40, title, 20, 700)}\n{text(30, 62, subtitle, 13, 400, C['muted'])}\n"
               if SHOW_TITLES else "")
    return f"""<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 {top} {W} {vh}" width="{W}" height="{vh}" font-family="{FONT}" role="img" aria-labelledby="t{n} d{n}">
<title id="t{n}">{esc(title)}</title>
<desc id="d{n}">{esc(subtitle)}</desc>
{DEFS}
<rect{f' y="{top}"' if top else ''} width="{W}" height="{vh}" rx="16" fill="{C['bg']}"/>
{heading}{body}
{legend(cross)}
</svg>
"""


# ---- identity provider (IdP) overlays: variants A, B, C ------------------------
IDP_W = 205


def idp_tile(x, cy):
    return tile(x, cy, IDP_W, lambda a, b: icon("idcard", a, b, 28, C["idp"]),
                "Identity provider", "e.g. Keycloak, Entra ID", C["idp"], C["idp_bg"])


def badge(cx, cy, glyph=None, num=None, color=None):
    """Small round marker: a glyph (key / token / funnel) or a step number."""
    color = color or C["idp"]
    out = [f'<circle cx="{cx}" cy="{cy}" r="11" fill="{color}" stroke="#FFFFFF" stroke-width="2"/>']
    if glyph:
        out.append(f'<use href="#g-{glyph}" x="{cx - 7.5}" y="{cy - 7.5}" width="15" height="15" style="color:#FFFFFF"/>')
    if num is not None:
        out.append(text(cx, cy + 4.5, str(num), 12, 700, "#FFFFFF", anchor="middle"))
    return "\n".join(out)


def signin(points, label=None):
    """Sign-in link between people and the IdP: blue line, dots at both ends."""
    d = "M" + " L".join(f"{x},{y}" for x, y in points)
    out = [f'<path d="{d}" fill="none" stroke="{C["idp"]}" stroke-width="2" stroke-dasharray="2 4" stroke-linecap="round" '
           f'stroke-linejoin="round"/>',
           f'<circle cx="{points[0][0]}" cy="{points[0][1]}" r="3.5" fill="{C["idp"]}"/>',
           f'<circle cx="{points[-1][0]}" cy="{points[-1][1]}" r="3.5" fill="{C["idp"]}"/>']
    return "\n".join(out)


def chip(cx, cy, name):
    col = C["g_" + name]
    w = 8 + 7 * len(name)
    return (f'<rect x="{cx - w / 2}" y="{cy - 9}" width="{w}" height="18" rx="9" fill="{col}"/>'
            + text(cx, cy + 4, name, 11, 700, "#FFFFFF", anchor="middle"))


def db_dots(x, cy, w):
    """Three coloured dots in a database tile: bundles of three reader groups."""
    y = cy + 11 if w >= 150 else cy + BH / 2 + 7     # narrow tile: just below it
    return "\n".join(f'<circle cx="{x + w - 36 + i * 11}" cy="{y}" r="4" fill="{C["g_" + g]}"/>'
                     for i, g in enumerate(("board", "dev", "staff")))


def note_box(x, y, w, rows, title):
    """Explanation box: list of (marker-markup-fn or None, text)."""
    h = 32 + 20 * len(rows)
    out = [f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="12" fill="#FFFFFF" stroke="{C["frame"]}" stroke-width="1.5"/>',
           text(x + 16, y + 22, title, 13, 700, C["idp"])]
    for i, (mk, t) in enumerate(rows):
        yy = y + 44 + 20 * i
        if mk:
            out.append(mk(x + 28, yy - 4))
        out.append(text(x + 48, yy, t, 12.5, 400, C["ink"]))
    return "\n".join(out)


NOTES = {
    "a": ("Sign-in with an identity provider (IdP)", [
        (lambda x, y: badge(x, y, "key"), "The person is signed in at the IdP (the app or the editor does the sign-in)."),
        (lambda x, y: badge(x, y, "token"), "The app sends the person\u2019s token (JWT, with her groups) with every request."),
        (lambda x, y: badge(x, y, "funnel"), "The MCP endpoint checks the token and returns only bundles whose reader groups she is in."),
    ]),
    "b": ("One request, step by step", [
        (lambda x, y: badge(x, y, num=1), "The person signs in at the identity provider (IdP), in the app."),
        (lambda x, y: badge(x, y, num=2), "The IdP issues a token (JWT) that lists the person\u2019s groups."),
        (lambda x, y: badge(x, y, num=3), "The app sends each request to the MCP endpoint, with the token."),
        (lambda x, y: badge(x, y, num=4), "The endpoint checks the token\u2019s signature with the IdP\u2019s public keys (JWKS)."),
        (lambda x, y: badge(x, y, num=5), "It returns only sections of bundles whose reader groups the person is in."),
    ]),
    "c": ("Reader groups decide what each person gets", [
        (lambda x, y: chip(x, y, "dev"), "        Groups of a person, from the identity provider (IdP), sent in her token."),
        (lambda x, y: "\n".join(f'<circle cx="{x - 11 + i * 11}" cy="{y}" r="4" fill="{C["g_" + g]}"/>' for i, g in enumerate(("board", "dev", "staff"))),
         "Each database holds bundles of several reader groups."),
        (lambda x, y: badge(x, y, "funnel"), "The MCP endpoint passes on only bundles whose reader groups the person is in."),
    ]),
}

TITLES = {"a": "badges", "b": "steps", "c": "groups"}


# ---- shared columns -----------------------------------------------------------
CL_X = 160                       # app tiles (AI apps and the editor)
EP_X = 400                       # MCP endpoint tiles
DB_X = EP_X + BW + 40            # endpoint's database tiles
HOST_X = EP_X - 15
HOST_W = DB_X + DW + 15 - HOST_X
SRV4_W = BW + 62                 # server frame width in scenario 4
SRV4_X = W - 27 - SRV4_W
LANE_X = HOST_X + HOST_W + 40    # vertical lane for the cross-zone path
BR_X = HOST_X + HOST_W + 120     # branch of the indexer's paths
APP_R = CL_X + CW + 6            # right end of a usage line at an app tile


def join(x_to, y_from, y_to):
    """Usage line from an app tile to an endpoint tile at another height: across, then a short slant."""
    if y_from == y_to:
        return use(APP_R, y_from, x_to - 6, y_to)
    return use_path([(APP_R, y_from), (x_to - 46, y_from), (x_to - 6, y_to)])


# ---- scenarios 1-3: one server ------------------------------------------------
YA, YB, YI = 330, 600, 465       # Claude row, Ollama/editor endpoint row, indexer
YO, YE = YB - 55, YB + 65        # Ollama app, editor app
IDX_X, GIT_X = 805, 1010
BX = DB_X + DW + 33


def server_box():
    return frame(HOST_X - 10, 230, W - 12 - (HOST_X - 10), 520, "server", "Server")


def git_indexer(y):
    return [git(GIT_X, y), indexer(IDX_X, y, "filters"), flow([(GIT_X, y), (IDX_X + BW + 4, y)])]


def scenario1():
    y, ya, ye = 465, 405, 525
    parts = [server_box()] + git_indexer(y) + [
        db(DB_X, y, "all"),
        flow([(IDX_X, y), (DB_X + DW + 4, y)]),
        endpoint(EP_X, y, "for AI & editor"),
        flow([(DB_X, y), (EP_X + BW + 4, y)]),
        client(CL_X, ya, "Trustworthy AI"), client(CL_X, ye, "Editor"),
        join(EP_X, ya, y - 10), join(EP_X, ye, y + 10),
        person(70, y, "User"),
        use(98, y - 10, CL_X - 6, ya), use(98, y + 10, CL_X - 6, ye),
    ]
    return svg(1, "Scenario 1 \u2014 one person, a trustworthy AI and the editor",
               "One server: the indexer reads Git and writes the database; one MCP endpoint serves the AI and the Markdown editor.",
               "\n".join(parts))


def two_endpoints():
    return [server_box()] + git_indexer(YI) + [
        db(DB_X, YA, "filtered"), db(DB_X, YB, "all"),
        flow([(IDX_X, YI), (BX, YI), (BX, YA), (DB_X + DW + 4, YA)]),
        flow([(IDX_X, YI), (BX, YI), (BX, YB), (DB_X + DW + 4, YB)]),
        endpoint(EP_X, YA, "for Claude"),
        endpoint(EP_X, YB, "for Ollama & editor"),
        flow([(DB_X, YA), (EP_X + BW + 4, YA)]),
        flow([(DB_X, YB), (EP_X + BW + 4, YB)]),
        client(CL_X, YA, "Claude"), client(CL_X, YO, "Ollama"), client(CL_X, YE, "Editor"),
        join(EP_X, YA, YA), join(EP_X, YO, YB - 10), join(EP_X, YE, YB + 10),
    ]


def scenario2():
    ym = YI
    parts = two_endpoints() + [
        person(70, ym, "User"),
        use(95, ym - 12, CL_X - 6, YA), use(98, ym, CL_X - 6, YO), use(95, ym + 12, CL_X - 6, YE),
    ]
    return svg(2, "Scenario 2 \u2014 one person, two AIs and the editor",
               "Same server; Claude gets its own MCP endpoint with a filtered database. Ollama and the editor share the endpoint with the complete database.",
               "\n".join(parts))


def scenario3(variant="a"):
    gx, gw = 15, 115
    pc = gx + gw / 2
    persons = [("CEO", YA - 5, "board"), ("Developer", (YA + YE) / 2 - 5, "dev"), ("Staff", YE - 5, "staff")]
    parts = two_endpoints() + [group(gx, YA - 75, gw, YE - YA + 150)]
    parts += [person(pc, y, n) for n, y, _ in persons]
    parts += [use(gx + gw + 6, YA, CL_X - 6, YA), use(gx + gw + 6, YO, CL_X - 6, YO), use(gx + gw + 6, YE, CL_X - 6, YE)]
    title = "Scenario 3 \u2014 a team, two AIs and the editor"
    sub = "Same server; CEO, developer and staff use all three. Each person sees what the reader groups allow."
    if variant:
        idp_cy = 135
        parts += [idp_tile(15, idp_cy)]
        nt, rows = NOTES[variant]
        parts.append(note_box(250, 84, W - 15 - 250, rows, nt))
        app_corners = [(CL_X + CW - 4, y - BH / 2 + 4) for y in (YA, YO, YE)]
        ep_corners = [(EP_X + BW - 4, y - BH / 2 + 4) for y in (YA, YB)]
        if variant == "a":
            parts += [badge(pc + 20, y - 22, "key") for _, y, _ in persons]
            parts += [badge(x, y, "token") for x, y in app_corners]
            parts += [badge(x, y, "funnel") for x, y in ep_corners]
        elif variant == "b":
            parts += [signin([(pc, idp_cy + BH / 2), (pc, YA - 75)]),
                      badge(pc - 14, (idp_cy + BH / 2 + YA - 75) / 2, num=1), badge(pc + 14, (idp_cy + BH / 2 + YA - 75) / 2, num=2),
                      badge(*app_corners[0], num=3), badge(*ep_corners[0], num=4),
                      badge(DB_X + DW - 4, YA - BH / 2 + 4, num=5)]
        else:
            parts += [signin([(pc, idp_cy + BH / 2), (pc, YA - 75)])]
            parts += [chip(pc, y + 48, g) for _, y, g in persons]
            parts += [db_dots(DB_X, y, DW) for y in (YA, YB)]
            parts += [badge(x, y, "funnel") for x, y in ep_corners]
    return svg(3, title, sub, "\n".join(parts))


# ---- scenario 4: two zones ---------------------------------------------------
ZH = 410


def endpoint_host(cy, ai):
    return [frame(HOST_X, cy - 70, HOST_W, 112, "server", f"Endpoint host ({ai})"),
            endpoint(EP_X, cy, f"for {ai}"),
            db(DB_X, cy, "filtered"),
            flow([(DB_X, cy), (EP_X + BW + 4, cy)])]


def scenario4(variant="a"):
    """The two server columns mirror each other around the gap between the zones: in both the data
    run Git -> indexer -> database -> endpoint, away from the gap. So the cross-zone path stays short
    and has the lane right of the column to itself. (Compared against the same order in both zones,
    which needs a second lane over the whole upper zone, and the earlier layout with a detour.)"""
    z1, z2 = 80, 80 + ZH + 30
    parts = [zone(15, z1, W - 30, ZH, "MANAGEMENT ZONE", C["mgmt"], C["mgmt_bg"]),
             zone(15, z2, W - 30, ZH, "NON-MANAGEMENT ZONE", C["staff"], C["staff_bg"])]
    cx = SRV4_X + 18                               # x of the server column
    rx = cx + BW + 22                              # lane right of the column
    down = lambda y1, y2: flow([(cx + BW / 2, y1 + BH / 2), (cx + BW / 2, y2 - BH / 2 - 4)])
    up = lambda y1, y2: flow([(cx + BW / 2, y1 - BH / 2), (cx + BW / 2, y2 + BH / 2 + 4)])

    # ---- management: endpoint for Ollama & editor on the server; Claude endpoint on its own host
    me, md, mi, mg = z1 + 82, z1 + 172, z1 + 262, z1 + 352   # server, top to bottom: endpoint, DB, indexer, Git
    mE, mo, mc = me, me + 94, mi                    # rows of the apps: editor, Ollama, Claude
    mflows = [up(mg, mi), up(mi, md), up(md, me), flow([(cx, mi), (DB_X + DW + 4, mi)])]
    muses = [use(APP_R, mE, cx - 6, me - 10), use_path([(APP_R, mo), (cx - 46, mo), (cx - 6, me + 10)])]
    mtop, mbot = me - 45, mc + 45
    parts += endpoint_host(mc, "Claude")
    parts += [frame(SRV4_X, z1 + 12, SRV4_W, ZH - 24, "server", "Server"),
              endpoint(cx, me, "for Ollama & editor"), db(cx, md, "all", BW), indexer(cx, mi, "filters"), git(cx, mg)]
    parts += mflows + muses
    parts += [client(CL_X, mE, "Editor"), client(CL_X, mo, "Ollama"), client(CL_X, mc, "Claude"),
              use(APP_R, mc, EP_X - 6, mc)]

    # ---- non-management: Claude endpoint host; server: Git, indexer, database, endpoint for Ollama & editor
    ng, ni, nd, no = z2 + 90, z2 + 178, z2 + 266, z2 + 354   # server, top to bottom: Git, indexer, DB, endpoint
    nc, nao, nae = ni, no - 94, no                  # rows of the apps: Claude, Ollama, editor
    nflows = [down(ng, ni), down(ni, nd), down(nd, no)]
    nuses = [use_path([(APP_R, nao), (cx - 46, nao), (cx - 6, no - 10)]), use(APP_R, nae, cx - 6, no + 10)]
    parts += endpoint_host(nc, "Claude")
    parts += [frame(SRV4_X, z2 + 12, SRV4_W, ZH - 24, "server", "Server"),
              git(cx, ng), indexer(cx, ni, "filters"), endpoint(cx, no, "for Ollama & editor"), db(cx, nd, "all", BW),
              flow([(cx, ni), (DB_X + DW + 4, ni)])]
    parts += nflows + nuses
    parts += [client(CL_X, nc, "Claude"), client(CL_X, nao, "Ollama"), client(CL_X, nae, "Editor"),
              use(APP_R, nc, EP_X - 6, nc)]

    # ---- people
    gx, gw = 27, 105                               # 12 px inside the zone, like the server frame on the right
    ceo_y = (mtop + mbot) / 2 - 5
    ntop, nbot = nc - 70, nae + 40
    parts += [
        group(gx, mtop, gw, mbot - mtop),
        person(gx + gw / 2, ceo_y, "CEO", C["mgmt"]),
        *[use(gx + gw + 6, y, CL_X - 6, y) for y in (mE, mo, mc)],
        group(gx, ntop, gw, nbot - ntop),
        person(gx + gw / 2, nc + 5, "Developer", C["staff"]),
        person(gx + gw / 2, nae - 30, "Staff", C["staff"]),
        *[use(gx + gw + 6, y, CL_X - 6, y) for y in (nc, nao, nae)],
    ]

    # ---- cross-zone path: the management indexer fetches the non-management Git (the connection is
    # opened from the management side, never into it) and writes those notes into its own databases
    gap_y = z1 + ZH + 15
    cross = flow([(cx + BW, ng), (rx, ng), (rx, mi), (cx + BW + 4, mi)], cross=True)
    parts += [
        cross,
        f'<rect x="{rx - 320}" y="{gap_y - 11}" width="290" height="22" rx="11" fill="#FFFFFF" stroke="{C["cross"]}" stroke-width="1"/>',
        text(rx - 175, gap_y + 4, "non-management data for management", 12, 600, C["cross"], anchor="middle"),
    ]
    title = "Scenario 4 — two zones, one joint view for management"
    sub = "Per zone its own Git, indexer and editor. Each endpoint reads only its own database. The management indexer also fetches the non-management Git."
    if not variant:
        return svg(4, title, sub, "\n".join(parts), cross=True)

    T = 140                                          # height of the band for the IdP and the note
    pc = gx + gw / 2
    persons = [("CEO", ceo_y, "board"), ("Developer", nc + 5, "dev"), ("Staff", nae - 30, "staff")]
    app_corners = [(CL_X + CW - 4, y - BH / 2 + 4) for y in (mE, mo, mc, nc, nao, nae)]
    ep_mgmt, ep_mclaude, ep_nclaude, ep_nmgmt = [(cx + BW - 4, me - BH / 2 + 4), (EP_X + BW - 4, mc - BH / 2 + 4),
                                                 (EP_X + BW - 4, nc - BH / 2 + 4), (cx + BW - 4, no - BH / 2 + 4)]
    ep_corners = [ep_mgmt, ep_mclaude, ep_nclaude, ep_nmgmt]
    over = []                                        # in zone coordinates (shifted by T)
    band = []                                        # in canvas coordinates
    idp_cy = 135
    band.append(idp_tile(15, idp_cy))
    nt, rows = NOTES[variant]
    band.append(note_box(250, 88, W - 15 - 250, rows, nt))
    mgmt_top = mtop + T                              # top of the CEO box on the canvas
    if variant == "a":
        over += [badge(pc + 20, y - 22, "key") for _, y, _ in persons]
        over += [badge(x, y, "token") for x, y in app_corners]
        over += [badge(x, y, "funnel") for x, y in ep_corners]
    elif variant == "b":
        mid = (idp_cy + BH / 2 + mgmt_top) / 2
        band += [signin([(pc, idp_cy + BH / 2), (pc, mgmt_top)]),
                 badge(pc - 14, mid, num=1), badge(pc + 14, mid, num=2)]
        over += [badge(*app_corners[2], num=3), badge(*ep_mclaude, num=4),
                 badge(DB_X + DW - 4, mc - BH / 2 + 4, num=5)]
    else:
        nm_mid = (ntop + nbot) / 2 + T               # middle of the non-management people box
        band += [signin([(pc, idp_cy + BH / 2), (pc, mgmt_top)]),
                 signin([(15 + 6, idp_cy + BH / 2), (7, idp_cy + BH / 2 + 10), (7, nm_mid), (gx, nm_mid)])]
        over += [chip(pc, y + 48, g) for _, y, g in persons]
        over += [db_dots(DB_X, y, DW) for y in (mc, nc)]
        over += [db_dots(cx, y, BW) for y in (md, nd)]
        over += [badge(x, y, "funnel") for x, y in ep_corners]
    # zone labels move right, so the sign-in line does not cross them
    zone_parts = "\n".join(parts + over).replace(f'<text x="31" y="{z1 + 26}"', f'<text x="{CL_X}" y="{z1 + 26}"') \
                                          .replace(f'<text x="31" y="{z2 + 26}"', f'<text x="{CL_X}" y="{z2 + 26}"')
    body = f'<g transform="translate(0,{T})">\n{zone_parts}\n</g>\n' + "\n".join(band)
    return svg(4, title, sub, body, cross=True, h=H + T)


def main(argv=None):
    import argparse
    global SHOW_TITLES
    ap = argparse.ArgumentParser(description="Draw the four taflux deployment scenarios.")
    ap.add_argument("out", help="output folder")
    ap.add_argument("--titles", choices=("with", "without", "both"), default="both",
                    help="with: scenario-N.svg (title and subtitle drawn in the image); "
                         "without: scenario-N-notitle.svg (no heading, top strip cut off); "
                         "both (default): both sets")
    ap.add_argument("--png", action="store_true", help="also render a PNG of each SVG (needs cairosvg)")
    ap.add_argument("--png-width", type=int, default=2400, help="PNG width in pixels (default 2400)")
    args = ap.parse_args(argv)

    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    modes = {"with": [True], "without": [False], "both": [True, False]}[args.titles]
    written = []
    for show in modes:
        SHOW_TITLES = show
        suffix = "" if show else "-notitle"
        for i, fn in enumerate((scenario1, scenario2, scenario3, scenario4), 1):
            f = out / f"scenario-{i}{suffix}.svg"
            f.write_text(fn(), encoding="utf-8")
            written.append(f)
    if args.png:
        try:
            import cairosvg
        except ImportError:
            sys.exit("--png needs cairosvg: pip install cairosvg")
        for f in written:
            cairosvg.svg2png(url=str(f), write_to=str(f.with_suffix(".png")), output_width=args.png_width)
    print(f"wrote {len(written)} SVG{' + PNG' if args.png else ''} files to {out}; logos:",
          {k: bool(v) for k, v in LOGOS.items()})


if __name__ == "__main__":
    main()
