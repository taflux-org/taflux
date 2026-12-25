from taflux_diagrams import Graph


def diagram():
    g = Graph("taflux and what it is connected to",
              "People and agents use taflux. What an agent or a program may do is a setting of its endpoint: read and "
              "write, only write, or only read. taflux itself uses an identity provider, model servers and a backup "
              "storage.",
              gap_x=110, gap_y=30)
    g.tile("people", "person", 0, 0, "People", "read, write, confirm")
    g.tile("agent", "local_ai", 0, 1, "Agent that reads and writes", "with any model you trust")
    g.tile("deliver", "program", 0, 2, "Agent or program that only writes", "for example a contact form")
    g.tile("read", "program", 0, 3, "Agent or program that only reads", "for example a customer portal")
    g.tile("taflux", "gate", 1, 1.5, "taflux", "knowledge base in Git,", "editor, MCP endpoints,", "search")
    g.tile("idp", "idp", 2, 0, "Identity provider", "for example Keycloak, Rauthy")
    g.tile("models", "model", 2, 1, "Model servers", "in-house or at a provider")
    g.tile("backup", "db", 2, 2, "Backup storage", "a folder, also S3")
    g.tile("reader", "program", 2, 3, "Other OKF readers", "read an export")
    g.link("people", "taflux", "use", bend=0.72)
    g.link("agent", "taflux", "use", bend=0.5)
    g.link("deliver", "taflux", "data", bend=0.5)
    g.link("taflux", "read", "data", bend=0.28)
    g.link("taflux", "idp", "sign_in", bend=0.3)
    g.link("taflux", "models", "use", bend=0.6)
    g.link("taflux", "backup", "data", bend=0.6)
    g.link("taflux", "reader", "data", bend=0.3)
    return g
