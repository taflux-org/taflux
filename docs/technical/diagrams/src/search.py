from taflux_diagrams import Sequence


def diagram():
    s = Sequence("One search by an agent",
                 "The endpoint works out the readable bundles, gets a vector for the query, asks PostgreSQL twice, "
                 "combines both lists and returns hits. It reads no note file and changes nothing.", gap=40)
    s.participant("agent", "local_ai", "Agent app")
    s.participant("endpoint", "endpoint", "Endpoint", "mcp-server, retrieval")
    s.participant("models", "model", "Model server")
    s.participant("db", "db", "PostgreSQL", "search index")
    s.message("agent", "endpoint", "search_knowledge: query")
    s.own("endpoint", "which bundles may\nthis person read?")
    s.message("endpoint", "models", "query")
    s.message("models", "endpoint", "vector of the query", answer=True)
    s.message("endpoint", "db", "word search in these bundles")
    s.message("db", "endpoint", "at most 50 sections", answer=True)
    s.message("endpoint", "db", "vector search in these bundles")
    s.message("db", "endpoint", "at most 50 sections", answer=True)
    s.own("endpoint", "combine both lists,\nweight by bindingness")
    s.message("endpoint", "models", "only if the best results differ:\nrerank them")
    s.message("models", "endpoint", "new order", answer=True)
    s.message("endpoint", "agent", "hits", answer=True)
    return s
