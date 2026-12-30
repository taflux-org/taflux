from taflux_diagrams import Graph


def diagram():
    g = Graph("Requesting an exception",
              "The project asks for an exception to a rule in another bundle. Until someone there approves, the rule "
              "applies. If one of the two texts changes later, the approval lapses and the request waits again.",
              gap_x=62, gap_y=46)
    g.tile("ask", "screen", 0, 0, "«Request an exception…»", "with a reason")
    g.tile("wait", "screen", 1, 0, "Request waits", "the rule applies")
    g.tile("dec", "decision", 2, 0, "Approve?", "whoever may confirm", "in the bundle of the rule")
    g.tile("ok", "ok", 3, 0, "Exception applies", "for exactly these two texts")
    g.tile("rej", "stop", 2, 1, "Rejected", "the rule applies")
    g.tile("change", "step", 3, 1, "One text changes", "the approval lapses")
    g.link("ask", "wait", "next")
    g.link("wait", "dec", "next")
    g.link("dec", "ok", "next", "yes")
    g.link("dec", "rej", "next", "no")
    g.link("ok", "change", "next")
    g.link("change", "wait", "next", sides="bb")
    return g
