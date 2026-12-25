from taflux_diagrams import Sequence


def diagram():
    s = Sequence("How an agent gets access on behalf of a person",
                 "The agent app is refused, learns where to sign in, and sends the person to the identity provider. "
                 "It then calls the endpoint with a token. The endpoint checks the token itself.", gap=40)
    s.participant("person", "person", "Person")
    s.participant("app", "local_ai", "Agent app")
    s.participant("endpoint", "endpoint", "Endpoint", "mcp-server")
    s.participant("idp", "service", "Identity provider")
    s.message("app", "endpoint", "call without a token")
    s.message("endpoint", "app", "401, address for the sign-in", answer=True)
    s.message("app", "idp", "sign-in")
    s.message("person", "idp", "password or passkey")
    s.message("idp", "app", "token for this endpoint", answer=True)
    s.message("app", "endpoint", "call with the token")
    s.own("endpoint", "check the token,\nread person and groups")
    s.message("endpoint", "app", "answer", answer=True)
    return s
