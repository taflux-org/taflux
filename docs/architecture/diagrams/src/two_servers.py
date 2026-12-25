from taflux_diagrams import Graph


def diagram():
    g = Graph("The cloud endpoint on a server of its own",
              "The endpoint server holds taflux-cloud, its database and its inbox repository. The inside server holds "
              "the main repository, the index service, the database with all sections and the other two endpoints. "
              "The inside server opens every connection between the two.",
              gap_x=100, gap_y=40)
    g.tile("agent", "cloud_ai", 0, 1, "Agent", "cloud model")
    g.tile("cloud_db", "db", 1, 0, "taflux_cloud", "admitted sections")
    g.tile("cloud", "endpoint", 1, 1, "taflux-cloud", "MCP endpoint")
    g.tile("inbox", "git", 1, 2, "Git", "inbox repository")
    g.tile("index", "service", 2, 0, "Index service", "filters")
    g.tile("git", "git", 3, 0, "Git", "main repository")
    g.tile("closed", "db", 2, 1, "taflux_closed", "all sections")
    g.tile("editor", "endpoint", 2, 2, "taflux-editor", "MCP endpoint")
    g.tile("local", "endpoint", 3, 2, "taflux-local", "MCP endpoint")
    g.link("agent", "cloud", "use")
    g.link("cloud_db", "cloud", "data")
    g.link("cloud", "inbox", "data")
    g.link("index", "cloud_db", "data", "rows")
    g.link("inbox", "editor", "data", "new notes")
    g.link("git", "index", "data")
    g.link("index", "closed", "data")
    g.link("closed", "editor", "data")
    g.link("closed", "local", "data", sides="rt")
    g.frame("Endpoint server", "cloud_db", "cloud", "inbox")
    g.frame("Inside server", "index", "git", "closed", "editor", "local")
    return g
