from taflux_diagrams import Graph


def diagram():
    g = Graph("The four packages and their dependencies",
              "The editor runs in the browser and calls the tools of mcp-server over MCP. mcp-server uses "
              "knowledge-store for the rules and retrieval for the databases. retrieval also uses knowledge-store.",
              gap_x=120, gap_y=40)
    g.tile("editor", "editor", 0, 0.5, "editor", "user interface,", "runs in the browser")
    g.tile("server", "endpoint", 1, 0.5, "mcp-server", "endpoints, index service,", "suggester")
    g.tile("rules", "gate", 2, 0, "knowledge-store", "rules and file format,", "opens no files")
    g.tile("retrieval", "module", 2, 1, "retrieval", "search and", "database access")
    g.link("editor", "server", "use", "tool calls (MCP)")
    g.link("server", "rules", "use", "imports", bend=0.3)
    g.link("server", "retrieval", "use", "imports", bend=0.3)
    g.link("retrieval", "rules", "use", "imports")
    return g
