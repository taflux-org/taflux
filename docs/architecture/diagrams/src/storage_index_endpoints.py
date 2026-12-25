from taflux_diagrams import Graph


def diagram():
    g = Graph("Two parts of taflux: storage and indexing, and the interface to the outside",
              "The main repository in Git holds the knowledge. The index service reads its commits and writes two "
              "databases: one with all sections and one with admitted sections only. Each endpoint searches in one "
              "database and answers the editor or an agent.",
              gap_x=62, gap_y=34)
    g.tile("agent_c", "cloud_ai", 0, 0, "Agent", "cloud model")
    g.tile("agent_l", "local_ai", 0, 1, "Agent", "trusted model")
    g.tile("editor", "editor", 0, 2, "Editor", "in the browser")
    g.tile("cloud", "endpoint", 1, 0, "taflux-cloud", "MCP endpoint")
    g.tile("local", "endpoint", 1, 1, "taflux-local", "MCP endpoint")
    g.tile("human", "endpoint", 1, 2, "taflux-editor", "MCP endpoint")
    g.tile("db_c", "db", 2, 0, "taflux_cloud", "admitted sections")
    g.tile("db_a", "db", 2, 1.5, "taflux_closed", "all sections")
    g.tile("index", "service", 3, 1, "Index service", "filters")
    g.tile("git", "git", 4, 1, "Git", "main repository")
    g.link("agent_c", "cloud", "use")
    g.link("agent_l", "local", "use")
    g.link("editor", "human", "use")
    g.link("db_c", "cloud", "data")
    g.link("db_a", "local", "data")
    g.link("db_a", "human", "data")
    g.link("index", "db_c", "data")
    g.link("index", "db_a", "data")
    g.link("git", "index", "data")
    g.frame("Interface to the outside", "cloud", "local", "human", "db_c", "db_a", icon="plug", pad=14)
    g.frame("Storage and indexing", "index", "git", icon="git", pad=14)
    return g
