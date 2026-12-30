from taflux_diagrams import Graph


def diagram():
    g = Graph("How new text gets into taflux",
              "Text from people and from agents of the most closed trust space waits for review as an unconfirmed "
              "section. Text from cloud agents, from programs that only deliver and text written outside taflux waits "
              "in quarantine. Only a person confirms.",
              gap_x=140, gap_y=26)
    g.tile("person", "person", 0, 0, "Person writes", "in the editor")
    g.tile("import", "person", 0, 1, "Person imports", "a Markdown file")
    g.tile("agent", "local_ai", 0, 2, "Agent writes", "at the local endpoint")
    g.tile("cloud", "cloud_ai", 0, 3, "Agent writes or proposes", "at the cloud endpoint")
    g.tile("portal", "program", 0, 4, "Program delivers", "at a write-only endpoint")
    g.tile("past", "git", 0, 5, "Text written outside taflux", "by hand or by a merge")
    g.tile("open", "step", 1, 1, "Unconfirmed", "a new note waits in an inbox;", "agents of the most closed", "trust space find it")
    g.tile("quar", "stop", 1, 4, "Quarantine", "in no index,", "no agent finds it")
    g.tile("ok", "ok", 2, 1, "Confirmed", "with person, time and hash", "of exactly this text")
    g.tile("gone", "stop", 2, 5, "Discarded")
    g.link("person", "open", "next")
    g.link("import", "open", "next")
    g.link("agent", "open", "next")
    g.link("cloud", "quar", "next")
    g.link("portal", "quar", "next")
    g.link("past", "quar", "next")
    g.link("open", "ok", "next", "confirm, or\nedit and confirm")
    g.link("quar", "open", "next", "release")
    g.link("quar", "ok", "next", "release and\nconfirm", sides="rb")
    g.link("quar", "gone", "next", "discard", bend=0.3)
    return g
