# Security policy

## Supported version

Security fixes target the current `main` branch and the latest published source release. Older snapshots are not promised separate maintenance.

## Report privately

Use GitHub's private vulnerability reporting for [`Gwendolenmave/masquerade`](https://github.com/Gwendolenmave/masquerade/security) when it is available. If that feature is unavailable, contact the maintainer through the [`Gwendolenmave`](https://github.com/Gwendolenmave) GitHub account and ask for a private reporting channel before sharing details.

Do not publish a proof of concept that contains a real API key, OAuth token, private endpoint, persona file, conversation, session export, account identifier, or machine path.

Useful reports include:

- credentials written to disk, logs, URLs, browser storage, exports, or error messages;
- conversation or persona content sent without an explicit selected run or curation consent;
- a route that becomes reachable beyond loopback;
- path traversal or arbitrary local file access;
- candidate labels, endpoints, model names, transport evidence, or provider-specific errors exposed before reveal;
- a Codex comparison turn gaining workspace, tool, plugin, app, web, or network access;
- a tracked fixture or asset derived from private material;
- integrity evidence that does not match the payload it claims to represent.

## Local threat model

Masquerade is a single-user local application. It binds to `127.0.0.1`, has no remote account system, and assumes the operating-system user running it controls the local session directory.

The candidate mask is an evaluation boundary, not protection against that computer owner. Someone who can read `data/sessions/`, inspect process memory, alter the source, or control the operating-system account can recover the mapping and private material.

Do not expose Masquerade through `0.0.0.0`, a LAN proxy, a public tunnel, or hosted infrastructure without designing and reviewing a new security model. Remote use would require at least authentication, authorization, CSRF protection, TLS, secret management, per-user storage isolation, request limits, audit policy, and explicit retention behavior.

## Provider boundary

Model providers are outside Masquerade's trust boundary. A selected remote endpoint receives the persona and scene content sent to it and may apply its own retention, training, billing, and abuse-monitoring rules. Provider-reported model identifiers are evidence, not attestation.

The optional Codex adapter leaves authentication with Codex and restricts comparison turns, but it still depends on the security and behavior of the installed Codex version and the signed-in ChatGPT account.
