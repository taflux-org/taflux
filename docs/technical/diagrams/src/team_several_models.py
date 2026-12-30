from taflux_diagrams import Graph


def diagram():
    g = Graph("Two checks decide what an agent finds",
              "A section passes first the check of the trust space, made by the index service, and then the check of "
              "the reader groups, made by the endpoint. Only a section that passes both is found.",
              gap_x=62, gap_y=38)
    g.tile("git", "git", 0, 0.5, "Git repository", "all sections")
    g.tile("space", "gate", 1, 0.5, "Trust space", "may this model see it?")
    g.tile("all", "db", 2, 0, "Database, all", "taflux_closed")
    g.tile("some", "db", 2, 1, "Database, filtered", "taflux_cloud")
    g.tile("r1", "gate", 3, 0, "Reader groups", "may this person read it?")
    g.tile("r2", "gate", 3, 1, "Reader groups", "may this person read it?")
    g.tile("lo", "local_ai", 4, 0, "Trusted model")
    g.tile("cl", "cloud_ai", 4, 1, "Cloud model")
    g.link("git", "space", "data")
    g.link("space", "all", "data")
    g.link("space", "some", "data")
    g.link("all", "r1", "data")
    g.link("some", "r2", "data")
    g.link("r1", "lo", "data")
    g.link("r2", "cl", "data")
    return g
