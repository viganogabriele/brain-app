// A stand-in for Pocket ID in the local deployment test (docs/deploy.md, "Rehearse locally"). It signs in
// anyone who asks as subject `johndoe` in group `brain`, without a password: never expose it.
import { OAuth2Server, Events } from "oauth2-mock-server";

const server = new OAuth2Server();

await server.issuer.keys.generate("RS256");

server.issuer.url = process.env.ISSUER ?? "https://id.localhost:8443";

server.service.on(Events.BeforeTokenSigning, (token) => {
  Object.assign(token.payload, {
    name: "Ada Lovelace",
    email: "ada@example.test",
    email_verified: true,
    groups: [process.env.GROUP ?? "brain"],
  });
});

await server.start(8080, "0.0.0.0");

console.info(`Fake OIDC provider for ${server.issuer.url}`);
