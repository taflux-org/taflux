from taflux_diagrams import Graph


def diagram():
    g = Graph("Inside taflux-cloud: a database and an inbox of its own",
              "Every tool call passes the connection and the checks. Search and reading sections use the database "
              "taflux_cloud, which holds only admitted sections. New notes and proposals become commits in the inbox "
              "repository. There is no way to the main repository, to its files or to the directory.",
              gap_x=62, gap_y=34)
    g.tile("client", "cloud_ai", 0, 0.5, "Agent", "cloud model")
    g.tile("http", "endpoint", 1, 0.5, "Connection", "sign-in, session")
    g.tile("tools", "gate", 2, 0.5, "Checks", "before every tool")
    g.tile("search", "module", 3, 0, "Search, read sections", "only if switched on")
    g.tile("write", "module", 3, 1, "New note, proposal", "commit gate")
    g.tile("idx", "db", 4, 0, "taflux_cloud", "admitted sections")
    g.tile("inbox", "git", 4, 1, "Inbox repository", "new notes only")
    g.link("client", "http", "next")
    g.link("http", "tools", "next")
    for op in ("search", "write"):
        g.link("tools", op, "next")
    g.link("idx", "search", "data")
    g.link("write", "inbox", "data")
    g.frame("taflux-cloud", "http", "tools", "search", "write", icon="plug")
    return g
