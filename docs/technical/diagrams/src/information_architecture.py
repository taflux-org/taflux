from taflux_diagrams import Graph


def diagram():
    g = Graph("The pages of the editor",
              "From the start page a person opens the list of results or a waiting stack. From the list she opens a "
              "note or a quarantine entry. The explorer opens a note from any page.",
              gap_x=96, gap_y=40)
    g.tile("start", "screen", 0, 1, "Start page", "search, views,", "what waits for you")
    g.tile("explorer", "screen", 1, 0, "Explorer", "bundles, folders, notes")
    g.tile("list", "screen", 1, 1, "Results", "a list, nothing beside it")
    g.tile("windows", "screen", 1, 2, "Windows", "inbox, new note, settings")
    g.tile("note", "screen", 2, 0.5, "Note", "all its sections")
    g.tile("quar", "screen", 2, 1.5, "Quarantine entry", "plain text")
    g.link("start", "explorer", "next", bend=0.35)
    g.link("start", "list", "next")
    g.link("start", "windows", "next", bend=0.35)
    g.link("explorer", "note", "next")
    g.link("list", "note", "next")
    g.link("list", "quar", "next")
    return g
