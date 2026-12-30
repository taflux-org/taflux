from taflux_diagrams import Graph


def diagram():
    g = Graph("One person, several models at the same time",
              "The editor and the agent with the trusted model read the complete database, each through an endpoint "
              "of its own. The agent with the cloud model reads a filtered database through a third endpoint. "
              "The index service fills both databases from Git.",
              gap_x=54, gap_y=38)
    g.tile("p", "person", 0, 1, "One person")
    g.tile("ed", "editor", 1, 0, "Editor", "in the browser")
    g.tile("lo", "local_ai", 1, 1, "Trusted model", "for example Ollama")
    g.tile("cl", "cloud_ai", 1, 2, "Cloud model", "for example Claude")
    g.tile("e1", "endpoint", 2, 0, "Editor endpoint", "taflux-editor")
    g.tile("e2", "endpoint", 2, 1, "Local endpoint", "taflux-local")
    g.tile("e3", "endpoint", 2, 2, "Cloud endpoint", "taflux-cloud")
    g.tile("all", "db", 3, 0.5, "Database, all", "taflux_closed")
    g.tile("some", "db", 3, 2, "Database, filtered", "taflux_cloud")
    g.tile("ix", "service", 4, 1, "Index service", "filters")
    g.tile("git", "git", 4, 2, "Git repository", "all notes")
    for app in ("ed", "lo", "cl"):
        g.link("p", app, "use")
    g.link("ed", "e1", "use")
    g.link("lo", "e2", "use")
    g.link("cl", "e3", "use")
    g.link("all", "e1", "data")
    g.link("all", "e2", "data")
    g.link("some", "e3", "data")
    g.link("ix", "all", "data")
    g.link("ix", "some", "data")
    g.link("git", "ix", "data")
    g.frame("Server", "e1", "e2", "e3", "all", "some", "ix", "git")
    return g
