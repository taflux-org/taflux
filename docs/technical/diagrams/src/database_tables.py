from taflux_diagrams import Graph


def diagram():
    g = Graph("The most important tables in taflux_closed",
              "The search index holds sections and edges. The directory holds notes, their sections and their links. "
              "The cache holds vectors and edges that were computed before. All three are filled from Git.",
              gap_x=60, gap_y=84)
    g.tile("docs", "db", 0, 0, "docs", "one row per section,", "with text and vector")
    g.tile("edges", "db", 1, 0, "edges", "one row per edge")
    g.tile("meta", "db", 2, 0, "meta_files", "copy of the settings")
    g.tile("notes", "db", 0, 1, "catalog.notes", "one row per note")
    g.tile("sections", "db", 1, 1, "catalog.sections", "state of each section")
    g.tile("links", "db", 2, 1, "catalog.links", "edges and mentions")
    g.tile("emb", "db", 0, 2, "cache.embeddings", "vectors by text")
    g.tile("ne", "db", 1, 2, "cache.note_edges", "edges by file version")
    g.frame("Search index: for the search", "docs", "edges", "meta")
    g.frame("Directory: for the lists in the editor", "notes", "sections", "links")
    g.frame("Cache: for the index service only", "emb", "ne")
    return g
