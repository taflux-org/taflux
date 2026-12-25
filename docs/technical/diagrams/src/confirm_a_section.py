from taflux_diagrams import Graph


def diagram():
    g = Graph("Confirming a section",
              "The person reads a waiting section. An open contradiction must be resolved first. Text that needs a "
              "correction is edited. With the four-eyes principle, another person confirms.",
              gap_x=66, gap_y=52)
    g.tile("read", "screen", 1, 0, "Section to review", "read the text and", "its classification")
    g.tile("contra", "decision", 2, 0, "Open contradiction?")
    g.tile("right", "decision", 3, 0, "Text correct?")
    g.tile("mine", "decision", 4, 0, "Four-eyes principle?", "and you changed it last")
    g.tile("done", "ok", 5, 0, "Confirmed", "next section opens")
    g.tile("resolve", "screen", 2, 1, "«Resolve…»", "needs both roles", "in both bundles")
    g.tile("edit", "screen", 3, 1, "«Edit», then «Save»", "you are now the person", "who changed it last")
    g.tile("other", "person", 4, 1, "Another person", "confirms it")
    g.link("read", "contra", "next")
    g.link("contra", "right", "next", "no")
    g.link("contra", "resolve", "next", "yes")
    g.link("resolve", "read", "next", sides="lb")
    g.link("right", "mine", "next", "yes")
    g.link("right", "edit", "next", "no")
    g.link("edit", "mine", "next", bend=0.75)
    g.link("mine", "done", "next", "no")
    g.link("mine", "other", "next", "yes")
    return g
