from taflux_diagrams import Graph


def diagram():
    g = Graph("Where each endpoint writes",
              "taflux-editor and taflux-local commit to the main repository. taflux-cloud commits to an inbox "
              "repository of its own; taflux-editor takes the new notes over from there. No endpoint writes to the "
              "search index.",
              gap_x=96, gap_y=30)
    g.tile("agent_c", "cloud_ai", 0, 0, "Agent", "cloud model")
    g.tile("editor", "editor", 0, 1, "Editor", "in the browser")
    g.tile("agent_l", "local_ai", 0, 2, "Agent", "trusted model")
    g.tile("cloud", "endpoint", 1, 0, "taflux-cloud", "MCP endpoint")
    g.tile("human", "endpoint", 1, 1, "taflux-editor", "MCP endpoint")
    g.tile("local", "endpoint", 1, 2, "taflux-local", "MCP endpoint")
    g.tile("inbox", "git", 2, 0, "Git", "inbox repository")
    g.tile("git", "git", 2, 1, "Git", "main repository")
    g.tile("index", "service", 3, 1, "Index service")
    g.link("agent_c", "cloud", "use")
    g.link("editor", "human", "use")
    g.link("agent_l", "local", "use")
    g.link("cloud", "inbox", "data", "commit")
    g.link("inbox", "human", "data", "new notes", sides="bt")
    g.link("human", "git", "data", "commit")
    g.link("local", "git", "data", "commit", sides="rb")
    g.link("git", "index", "data", "commits")
    return g
