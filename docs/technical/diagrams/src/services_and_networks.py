from taflux_diagrams import Graph


def diagram():
    g = Graph("The services of Docker Compose and their networks",
              "People and agents reach only the gateways. One internal network holds taflux-cloud and its database, "
              "the other one taflux-editor, taflux-local and the database with all sections. "
              "Only the index service is in both.",
              gap_x=90, gap_y=60)
    g.tile("who", "person", 0, 1, "People, agents", "on this computer")
    g.tile("gate", "module", 1, 1, "Gateways", "8848, 8849, 8850")
    g.tile("cloud", "endpoint", 2, 0, "taflux-cloud", "MCP endpoint")
    g.tile("cloud_db", "db", 3, 0, "taflux_cloud", "admitted sections")
    g.tile("index", "service", 4, 1, "Index service", "in both networks")
    g.tile("inside", "endpoint", 2, 2, "taflux-editor", "and taflux-local")
    g.tile("closed", "db", 3, 2, "taflux_closed", "all sections")
    g.link("who", "gate", "use")
    g.link("gate", "cloud", "use")
    g.link("gate", "inside", "use")
    g.link("cloud_db", "cloud", "data")
    g.link("closed", "inside", "data")
    g.link("index", "cloud_db", "data", sides="tr")
    g.link("index", "closed", "data", sides="br")
    g.frame("Network dmz", "cloud", "cloud_db")
    g.frame("Network taflux (inside)", "inside", "closed")
    return g
