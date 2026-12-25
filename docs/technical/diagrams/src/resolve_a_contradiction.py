from taflux_diagrams import Graph


def diagram():
    g = Graph("Resolving a contradiction",
              "A person who may change and confirm in both bundles decides how the two sections relate. Everyone else "
              "sees whom to ask. Afterwards the sections can be confirmed.",
              gap_x=62, gap_y=46)
    g.tile("see", "screen", 0, 0, "Section", "has an open contradiction")
    g.tile("read", "decision", 1, 0, "Other section readable?")
    g.tile("may", "decision", 2, 0, "Both roles?", "maintainer and confirmer,", "in both bundles")
    g.tile("res", "screen", 3, 0, "«Resolve…»", "choose what holds")
    g.tile("ok", "ok", 4, 0, "Resolved", "both can be confirmed")
    g.tile("admin", "person", 1, 1, "Administrators", "see who can resolve it")
    g.tile("other", "person", 2, 1, "Another person", "with both roles")
    g.link("see", "read", "next")
    g.link("read", "may", "next", "yes")
    g.link("may", "res", "next", "yes")
    g.link("res", "ok", "next")
    g.link("read", "admin", "next", "no")
    g.link("may", "other", "next", "no")
    return g
