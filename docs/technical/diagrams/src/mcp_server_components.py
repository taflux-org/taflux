from taflux_diagrams import Graph


def diagram():
    g = Graph("Inside taflux-editor and taflux-local: which operation uses which source",
              "Every tool call passes the connection and the checks. Then one operation runs. Search and reading "
              "sections use the search index. The lists, and how a note is built, come from the directory. "
              "Reading a whole note, for people, reads its file. A write passes the commit gate and becomes one commit in the main repository. taflux-cloud is built differently.",
              gap_x=62, gap_y=34)
    g.tile("client", "editor", 0, 1.5, "Editor or agent", "calls a tool")
    g.tile("http", "endpoint", 1, 1.5, "Connection", "sign-in, session")
    g.tile("tools", "gate", 2, 1.5, "Checks", "before every tool")
    g.tile("search", "module", 3, 0, "Search, read sections", "read_sections")
    g.tile("lists", "module", 3, 1, "Lists, note outline", "find_sections")
    g.tile("read", "module", 3, 2, "Read a whole note", "for people")
    g.tile("write", "module", 3, 3, "Write, commit gate", "create_section")
    g.tile("idx", "db", 4, 0, "Search index", "in taflux_closed")
    g.tile("dir", "db", 4, 1, "Directory", "in taflux_closed")
    g.tile("files", "git", 4, 2.5, "Main repository", "the notes as files")
    g.link("client", "http", "next")
    g.link("http", "tools", "next")
    for op in ("search", "lists", "read", "write"):
        g.link("tools", op, "next")
    g.link("idx", "search", "data")
    g.link("dir", "lists", "data")
    g.link("files", "read", "data")
    g.link("write", "files", "data")
    g.frame("taflux-editor or taflux-local", "http", "tools", "search", "lists", "read", "write", icon="plug")
    return g
