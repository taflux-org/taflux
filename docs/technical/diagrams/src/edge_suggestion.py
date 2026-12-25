from taflux_diagrams import Sequence


def diagram():
    s = Sequence("From a changed text to an edge",
                 "The suggester finds a changed section, looks for similar sections, asks the language model and writes "
                 "the suggestion to a log. A person decides in the editor. Only an accepted edge becomes a commit.", gap=30)
    s.participant("git", "git", "Git", "main repository")
    s.participant("sug", "service", "Suggester", "taflux-suggester")
    s.participant("db", "db", "taflux_closed", "PostgreSQL")
    s.participant("llm", "model", "Language model")
    s.participant("log", "db", "Log", "files, not in Git")
    s.participant("editor", "endpoint", "taflux-editor", "for people")
    s.section("After a text has changed and 5 minutes without another change")
    s.message("git", "sug", "changed sections")
    s.message("sug", "db", "similar sections?")
    s.message("db", "sug", "at most 5", answer=True)
    s.message("sug", "llm", "texts and allowed kinds of edges")
    s.message("llm", "sug", "suggested edges", answer=True)
    s.own("sug", "check the answer")
    s.message("sug", "log", "suggestions that passed")
    s.section("When a person decides")
    s.message("log", "editor", "open suggestions")
    s.message("editor", "git", "accepted: the edge is committed")
    s.message("editor", "log", "accepted or rejected")
    return s
