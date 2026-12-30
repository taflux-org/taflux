from taflux_diagrams import Graph


def diagram():
    g = Graph("From a text to an answer",
              "People and agents write into Git. A person confirms. The index service fills one database per trust "
              "space. taflux_closed holds every section except those in quarantine, taflux_cloud holds admitted "
              "sections only. Each kind of model searches in its own database.",
              gap_x=78, gap_y=34)
    g.tile("writer", "person", 0, 0, "People, agents", "write")
    g.tile("confirmer", "person", 0, 1, "A person", "confirms")
    g.tile("git", "git", 1, 0.5, "Git", "text and its state")
    g.tile("index", "service", 2, 0.5, "Index service", "sorts by trust space")
    g.tile("closed", "db", 3, 0, "taflux_closed", "all, except quarantine")
    g.tile("cloud", "db", 3, 1, "taflux_cloud", "only admitted sections")
    g.tile("trusted", "local_ai", 4, 0, "Trusted model", "and people")
    g.tile("cloudmodel", "cloud_ai", 4, 1, "Cloud model", "if search is on")
    g.link("writer", "git", "data")
    g.link("confirmer", "git", "data")
    g.link("git", "index", "data")
    g.link("index", "closed", "data")
    g.link("index", "cloud", "data")
    g.link("closed", "trusted", "data")
    g.link("cloud", "cloudmodel", "data")
    return g
