from taflux_diagrams import Graph


def diagram():
    g = Graph("Two protection zones, each with a taflux of its own",
              "Each zone has its own Git, index service, databases and endpoints. Planned: the index service of the "
              "management zone also fetches the Git repository of the other zone.",
              gap_x=70, gap_y=110)
    for row, (z, who) in enumerate((("m", "Management"), ("s", "Staff"))):
        g.tile(z + "who", "person", 0, row, who, "people and agents")
        g.tile(z + "end", "endpoint", 1, row, "Endpoints", "for editor and agents")
        g.tile(z + "db", "db", 2, row, "Databases", "one per trust space")
        g.tile(z + "idx", "service", 3, row, "Index service")
        g.tile(z + "git", "git", 4, row, "Git", "main repository")
        g.link(z + "who", z + "end", "use")
        g.link(z + "db", z + "end", "data")
        g.link(z + "idx", z + "db", "data")
        g.link(z + "git", z + "idx", "data")
    g.link("sgit", "midx", "planned", "fetches", sides="tb")
    g.frame("Management zone", "mwho", "mend", "mdb", "midx", "mgit")
    g.frame("Zone for everyone else", "swho", "send", "sdb", "sidx", "sgit")
    return g
