from taflux_diagrams import Graph


def diagram():
    g = Graph("taflux and what it is connected to",
              "People use taflux in the browser. AI agents and other programs use it over MCP. "
              "taflux itself uses an identity provider, model servers and a backup storage.",
              gap_x=110, gap_y=30)
    g.tile("people", "person", 0, 0, "People", "read, write, confirm")
    g.tile("local", "local_ai", 0, 1, "Agent with a trusted model", "for example a local model")
    g.tile("cloud", "cloud_ai", 0, 2, "Agent with a cloud model", "for example Claude")
    g.tile("portal", "program", 0, 3, "Program that only delivers", "for example a customer portal")
    g.tile("taflux", "gate", 1, 1.5, "taflux", "knowledge base in Git,", "editor, MCP endpoints,", "search")
    g.tile("idp", "idp", 2, 0, "Identity provider", "for example Keycloak, Rauthy")
    g.tile("models", "model", 2, 1, "Model servers", "embeddings, reranker,", "language model")
    g.tile("backup", "db", 2, 2, "Backup storage", "a folder, also S3")
    g.tile("reader", "program", 2, 3, "Other OKF readers", "read an export")
    g.link("people", "taflux", "use", "browser", bend=0.72)
    g.link("local", "taflux", "use", "MCP", bend=0.5)
    g.link("cloud", "taflux", "use", "MCP")
    g.link("portal", "taflux", "use", "MCP", bend=0.72)
    g.link("taflux", "idp", "sign_in", bend=0.3)
    g.link("taflux", "models", "use", bend=0.6)
    g.link("taflux", "backup", "data", bend=0.6)
    g.link("taflux", "reader", "data", bend=0.3)
    return g
