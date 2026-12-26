from taflux_diagrams import Graph


def diagram():
    g = Graph("Moving a note",
              "taflux moves a note if all references can follow. Otherwise it offers to supersede it: a copy at the "
              "destination, and the old note either points to the copy or becomes a placeholder.",
              gap_x=66, gap_y=46)
    g.tile("move", "screen", 0, 0, "«Move…»", "choose the destination")
    g.tile("refs", "decision", 1, 0, "Can all references", "to the note follow it?")
    g.tile("done", "ok", 2, 0, "Moved", "links and edges updated")
    g.tile("readers", "decision", 1, 1, "Fewer readers", "at the destination?")
    g.tile("sup", "step", 2, 1, "Superseded", "the old note points to the copy")
    g.tile("place", "step", 2, 2, "Placeholder", "the old note loses its content")
    g.link("move", "refs", "next")
    g.link("refs", "done", "next", "yes")
    g.link("refs", "readers", "next", "no")
    g.link("readers", "sup", "next", "no")
    g.link("readers", "place", "next", "yes", sides="bl")
    return g
