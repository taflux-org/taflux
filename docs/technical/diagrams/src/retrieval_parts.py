from taflux_diagrams import Graph


def diagram():
    g = Graph("Who uses which part of retrieval",
              "The index service uses the writing part, which fills PostgreSQL. The endpoints and the suggester use "
              "the searching part, which only reads PostgreSQL.",
              gap_x=96, gap_y=40)
    g.tile("index", "service", 0, 0, "Index service", "writes")
    g.tile("ends", "endpoint", 0, 1, "Endpoints", "and the suggester")
    g.tile("write", "module", 1, 0, "Write", "sections, vectors, edges")
    g.tile("read", "module", 1, 1, "Search", "words, meaning, order")
    g.tile("db", "db", 2, 0.5, "PostgreSQL", "search index, directory,", "cache")
    g.link("index", "write", "use")
    g.link("ends", "read", "use")
    g.link("write", "db", "data")
    g.link("db", "read", "data")
    g.frame("Package retrieval", "write", "read")
    return g
