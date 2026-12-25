from taflux_diagrams import Graph


def diagram():
    g = Graph("How the editor reaches the server",
              "The browser talks to one address, the gateway. The gateway sends requests for the user interface to a "
              "web server with static files, and tool calls and sign-in to the endpoint taflux-editor.",
              gap_x=130, gap_y=34)
    g.tile("browser", "person", 0, 0.5, "Browser", "runs the editor")
    g.tile("gateway", "module", 1, 0.5, "gateway-editor", "one address")
    g.tile("ui", "editor", 2, 0, "editor-ui", "static files")
    g.tile("server", "endpoint", 2, 1, "taflux-editor", "MCP endpoint")
    g.link("browser", "gateway", "use", "HTTP")
    g.link("gateway", "ui", "use", "other paths", bend=0.2)
    g.link("gateway", "server", "use", "/mcp, /auth", bend=0.2)
    g.frame("Server", "gateway", "ui", "server")
    return g
