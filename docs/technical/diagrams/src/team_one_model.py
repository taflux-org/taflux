from taflux_diagrams import Graph


def diagram():
    g = Graph("A team with one model",
              "Three people use the editor and agents with one trusted model. All of them search in the same database. "
              "The endpoints check at every call what the person may read.",
              gap_x=62, gap_y=38)
    g.tile("idp", "idp", 0, 0, "Identity provider", "knows the groups")
    g.tile("p", "person", 0, 1, "Team", "three people")
    g.tile("ed", "editor", 1, 0, "Editor", "in the browser")
    g.tile("lo", "local_ai", 1, 1, "Agent", "with the trusted model")
    g.tile("e1", "endpoint", 2, 0, "taflux-editor", "checks the groups")
    g.tile("e2", "endpoint", 2, 1, "taflux-local", "checks the groups")
    g.tile("db", "db", 3, 0.5, "One database", "one trust space")
    g.tile("ix", "service", 4, 0, "Index service")
    g.tile("git", "git", 4, 1, "Git repository", "all notes")
    g.link("p", "idp", "sign_in", sides="tb")
    g.link("p", "ed", "use")
    g.link("p", "lo", "use")
    g.link("ed", "e1", "use")
    g.link("lo", "e2", "use")
    g.link("db", "e1", "data")
    g.link("db", "e2", "data")
    g.link("ix", "db", "data")
    g.link("git", "ix", "data")
    g.frame("Server", "e1", "e2", "db", "ix", "git")
    return g
