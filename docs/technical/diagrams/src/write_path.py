from taflux_diagrams import Sequence


def diagram():
    s = Sequence("One write, from the tool call to the search",
                 "The endpoint takes the write lock, checks the rights, runs the rules, writes the files and commits. "
                 "The index service then reads the commit and updates the search databases.", gap=30)
    s.participant("client", "editor", "Editor or agent")
    s.participant("endpoint", "endpoint", "Endpoint", "mcp-server")
    s.participant("rules", "gate", "Rules", "knowledge-store")
    s.participant("git", "git", "Git repository")
    s.participant("index", "service", "Index service")
    s.participant("db", "db", "PostgreSQL")
    s.message("client", "endpoint", "tool call: create_section")
    s.section("While the endpoint holds the write lock")
    s.own("endpoint", "check reader groups,\nthen the role")
    s.message("endpoint", "git", "read the note and its bundle")
    s.message("endpoint", "rules", "new note, state before")
    s.message("rules", "endpoint", "accepted or refused", answer=True)
    s.message("endpoint", "git", "write the files, one commit")
    s.section("After the commit")
    s.message("endpoint", "index", "a commit happened")
    s.message("endpoint", "client", "result, with the commit", answer=True)
    s.message("index", "git", "read the changed notes")
    s.message("index", "db", "write the rows")
    return s
