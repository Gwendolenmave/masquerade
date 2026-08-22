# Masquerade architecture

## Audience and authority

This is the normative orientation document for maintainers and coding agents modifying Masquerade.

The READMEs explain the product to people. This file defines ownership boundaries, dependency direction, stable runtime contracts, privacy rules, comparison invariants, and release gates. If prose and implementation disagree, stop and inspect the source and tests before changing either one. Do not silently make the documentation sound stronger than the implementation.

Masquerade is a **single-user, loopback-only, local comparison tool**. Turning it into a remotely reachable or multi-user service is a new security architecture, not a deployment toggle.

## Product boundary

Masquerade owns:

- importing and normalizing persona and conversation files;
- recommending diagnostic user-authored scenes;
- optionally asking a user-selected model to curate a locally reduced scene slate;
- compiling a deterministic persona prompt for one of the supported public profiles;
- freezing one evaluation payload per scene;
- dispatching that payload through narrow provider adapters;
- assigning random candidate masks;
- withholding candidate and transport identity until ratings are complete;
- recording ratings, reveal evidence, hashes, and local exports.

Masquerade does not own:

- a hosted service, model, account, proxy, billing relationship, or telemetry pipeline;
- provider credentials or the Codex authentication lifecycle;
- an objective or automated model judge;
- statistical significance, repeated sampling, or leaderboard governance;
- remote authentication, multi-user isolation, or LAN exposure;
- persistent memory for the persona;
- a sensitive profile in the public edition.

## Runtime topology

```text
Browser UI
  public/index.html + app.js + theme.js
           │
           │ same-origin HTTP on 127.0.0.1
           ▼
server.mjs ───────────────────────────────────────────────┐
  │                                                      │
  ├─ starter-kit.mjs                                     │
  ├─ importer.mjs                                        │
  ├─ recommender.mjs                                     │
  ├─ curator.mjs ───────────────> user-selected API      │
  └─ benchmark.mjs                                       │
       │                                                 │
       ├─ prompt.mjs                                     │
       ├─ provider.mjs ─────────> OpenAI-compatible API  │
       │        └────────────────> Codex app-server stdio │
       └─ session-store.mjs ─────> data/sessions/*.json  │
                                                          │
All HTTP ingress remains on loopback <────────────────────┘
```

The browser never calls model providers directly. It sends credentials and material to the loopback server for the current operation. The server calls only the explicitly configured endpoint or the local Codex process.

## Dependency direction

The intended dependency direction is:

```text
UI -> HTTP routes -> use-case modules -> pure core helpers -> platform APIs
                                      -> provider adapters at the edge
                                      -> session store at the edge
```

Core import, recommendation, prompt compilation, masking, rating, and summarization must not depend on a vendor SDK or provider-specific response type. `provider.mjs` is the dispatch seam. `codex-subscription.mjs` is an edge adapter, not a second benchmark engine.

No module may import persona or conversation material from a sibling checkout, a user directory, a memory store, or a private Delos installation. Public starter material must live inside this repository under `examples/` and be obviously synthetic.

## End-to-end state flow

### 1. Load materials

`starter-kit.mjs` reads the public files under `examples/couple/`, imports the included conversation, and computes its local recommendations at process start.

The UI may instead send an imported conversation to `POST /api/import` and hold imported persona file contents in page memory. Importing a conversation never calls a model.

### 2. Normalize a conversation

`importer.mjs` accepts Telegram JSON, a generic JSON array, a JSON object with `messages`, JSONL, or plain `Name: message` text. Every usable message is normalized to:

```js
{
  id: string,
  author: string,
  text: string,
  timestamp: string | null
}
```

At least two usable messages and two distinct participants are required. The user explicitly identifies their participant name for imported material.

### 3. Recommend scenes

`recommender.mjs` considers only messages authored by the selected user as targets. For each target it stores at most the preceding ten turns as context, maps authors to `user` or `assistant`, and keeps the immediately following non-user reply as an optional reference.

The public profile set is closed:

```js
core
core+intimacy
```

Profile activation is conservative. Assistant text alone cannot activate intimacy. Topic-ending language disables it for the current target. The recommender generates diagnostic tags and selects up to eight diverse scenes per profile for the default packs.

### 4. Optionally curate the local slate

`curator.mjs` always starts from local recommendations. It builds a slate of at most 24 scenes: up to 12 for each public profile. Each item contains a target truncated to 400 characters, the last two context entries truncated to 240 characters each, an optional reference truncated to 400 characters, tags, profile, and case ID.

The UI exposes this path only for imported conversations and requires explicit egress consent. The selected model must return JSON containing case IDs from the supplied slate. Unknown IDs, profile movement, and empty selections fail closed. AI curation never rewrites a scene.

### 5. Compile and freeze cases

`prompt.mjs` recognizes these persona roles:

```text
identity
relationship
response-style
core
intimacy
memory-policy
```

`memory-policy` is excluded from response prompts. Supported profiles choose and order sections as follows:

```text
core:
  identity -> relationship -> response-style -> core

core+intimacy:
  identity -> relationship -> response-style -> core -> intimacy
```

Files in the same role are ordered by filename. Each selected file is wrapped in a `<persona-section>` element. A case becomes the following logical message array:

```js
[
  { role: "system", content: compiledPersona },
  ...lastTenContextTurns,
  { role: "user", content: target }
]
```

The compiled prompt, section contents, complete message array, and normalized case set receive SHA-256 evidence. Do not compute hashes from display labels or unstable serialization; use `stableStringify` where the current code does.

### 6. Mask candidates and run

`benchmark.mjs` accepts two to eight candidates and one to thirty cases. It clamps runtime controls to:

| Control | Range | Default |
| --- | --- | --- |
| temperature | 0–2 | 0.7 |
| maximum tokens | 32–8192 | 700 |
| timeout | 1–180 seconds | 60 seconds |
| general concurrency | 1–8 | 4 |
| Codex reasoning | `minimal`, `low`, `medium`, `high`, `xhigh` | `low` |

Candidate configuration order is shuffled once with `node:crypto` randomness. Public IDs are assigned after shuffling as `candidate-01`, `candidate-02`, and so on. The secret mapping is stored in the local session but omitted from the sealed browser view.

Every task receives the same already-assembled logical messages for its scene. The general worker pool limits simultaneous tasks; the Codex adapter applies a second queue, defaulting to two concurrent Codex turns and clamped to one through four by `MASQUERADE_CODEX_CONCURRENCY`.

### 7. Rate, reveal, and export

The session starts as `sealed`. Valid scores are exactly:

```text
5, 4, 3, 2, 0
```

Only successful responses can be rated. A comment is optional and truncated to 2,000 characters. Reveal is allowed when every successful response has a valid score. A session then becomes `revealed`; it cannot accept further ratings.

Summary order is:

1. fewer zero scores;
2. higher arithmetic mean;
3. more scene wins.

A positive score tied for the highest score in a scene counts as a win for every tied candidate. Export is available only after reveal and returns the full stored session.

## Provider contracts

### Shared adapter result

Every provider adapter returns a normalized result with this conceptual shape:

```js
{
  status: "success" | "error",
  text: string,
  latencyMs: number,
  requestedModel: string,
  providerReportedModel: string | null,
  modelEvidence: string,
  servedModelVerified: boolean,
  finishReason: string | null,
  usage: object | null,
  error: string | null
}
```

Credentials must never appear in this object. Error paths use `publicError` to redact a credential echoed by a provider and limit public error length.

### OpenAI-compatible Chat Completions

`provider.mjs` appends `/chat/completions` to a normalized API root unless the configured URL already ends with that path. It sends:

```js
{
  model,
  messages,
  temperature,
  max_tokens,
  stream: false
}
```

An API key, when non-empty, is sent as a bearer token. The adapter reads `choices[0].message.content`, `choices[0].finish_reason`, and conventional usage fields.

The response `model` field is provider-reported evidence only. `servedModelVerified` must remain `false`; client-visible metadata is not provider attestation.

### Codex subscription adapter

`codex-subscription.mjs` locates a binary in this order:

1. `MASQUERADE_CODEX_BIN`;
2. recent Codex desktop executables on Windows;
3. `codex` on `PATH` (plus `codex.cmd` on Windows).

It starts `codex app-server --listen stdio://` in an empty temporary directory using newline-delimited JSON-RPC. The adapter:

- removes OpenAI and Codex API key, project, organization, and base-URL overrides from the child environment;
- initializes with `experimentalApi: true` and no attestation request;
- accepts only an account reported as ChatGPT-managed;
- discovers picker-visible models with `model/list` rather than hard-coding names;
- rejects a requested model or effort not listed for the active account;
- starts an ephemeral thread with no provider fallback;
- uses the compiled persona as base instructions;
- serializes dialogue context and the final user target into a bounded evaluation-scene turn;
- disables tools, apps, plugins, hooks, multi-agent features, browser/computer use, image generation, goals, skills, web search, MCP servers, workspace roots, and environment injection;
- sets approval to never, filesystem sandboxing to read-only, and turn network access to false;
- interrupts a timed-out turn and removes the temporary directory on close.

The adapter may mark a model receipt verified only when app-server reports a served model matching the requested model and, when present, a served effort matching the requested effort. Absence of a served-model receipt is not verification.

This path is labeled **Beta** because the current adapter opts into experimental app-server fields. Preserve the OpenAI-compatible API path as the non-subscription fallback.

## Transport parity

The frozen logical evaluation input is provider-neutral. Transport encoding is not always identical:

- API candidates receive the frozen `messages` array directly.
- Codex candidates receive the same system content as base instructions and the same non-system turns in the app-server evaluation-scene format.
- API candidates share temperature and `max_tokens`.
- Codex candidates share reasoning effort and do not expose equivalent temperature or maximum-token controls in this adapter.

Therefore, a strict A/B comparison should use one connection type for all candidates. Never describe a mixed API/Codex run as byte-identical at the transport layer.

## Blind-state contract

The local stored session contains full evidence. The browser's sealed view deliberately does not.

Before reveal, the browser may receive:

- session ID, creation time, status, public controls, and persona filenames/roles/hashes;
- public candidate IDs;
- scene target, context, profile, tags, and hashes;
- for each candidate: candidate ID, success/error status, successful answer text, or one generic failure message;
- ratings and completion progress.

Before reveal, the browser must not receive:

- the candidate map, labels, endpoints, or requested models;
- provider-reported model names;
- transport kind or transport evidence;
- served-model verification state;
- latency, token usage, finish reason, or provider-specific error details.

Any new response metadata belongs in the stored session first. Add it to the sealed view only if it cannot identify or strongly fingerprint a candidate, and add a regression test explaining why.

The mask is an evaluation boundary, not a hostile-owner security boundary. The computer owner can read `data/sessions`, alter the source, or inspect server memory. Candidate prose may also self-identify. Do not claim otherwise.

## Session persistence

`session-store.mjs` accepts only IDs matching `session_[A-Za-z0-9_-]{8,80}`. It writes a complete JSON document to `<id>.json.tmp`, requests mode `0600`, then renames it over the target. `data/sessions/*.json` is ignored by Git.

The canonical session schema identifier is:

```text
masquerade-session/v1
```

Top-level stored fields are:

```js
{
  schemaVersion,
  id,
  createdAt,
  updatedAt,
  revealedAt?,
  status,
  controls,
  persona,
  candidateIds,
  candidateMap,
  cases,
  integrity,
  summary?
}
```

Each stored case includes the original normalized case fields, prompt-section hashes, complete assembled messages, response evidence, and ratings. The following hashes are recorded:

- `promptSha256`: compiled system prompt for the scene profile;
- `messagesSha256`: complete logical message array;
- `sourceSha256`: imported target/context/reference source snapshot when available;
- `caseSetSha256`: normalized target/context/profile set;
- `candidateConfigSha256`: endpoint and requested-model configuration without keys;
- `runPayloadSha256`: prepared messages and prompt hashes for the run.

Session files are private runtime data. Never commit, upload, attach to an issue, or use one as a public fixture unless it was created entirely from unmistakably synthetic inputs.

## Credential and egress rules

These are hard invariants:

1. API keys may exist only in the live page field, the loopback request body, and call memory.
2. Keys must not enter session objects, files, logs, URLs, browser storage, exports, test snapshots, or thrown errors.
3. Codex tokens remain owned by Codex. Masquerade may inspect account mode but must not read token files or accept token strings.
4. Conversation or persona content leaves the computer only for an explicitly selected candidate run or consented AI curation.
5. The theme preference is the only Masquerade value written to browser local storage.
6. The server must remain on `127.0.0.1`. A change to `0.0.0.0`, LAN binding, tunneling, or hosted deployment requires authentication, CSRF analysis, transport security, per-user storage, rate limiting, secret management, and a new threat model.

## HTTP API

All responses are JSON with `cache-control: no-store`, except static assets. Request bodies are capped at 30 MiB.

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/api/health` | loopback health and service identity |
| `GET` | `/api/starter-kit` | public persona, example conversation, and recommendations |
| `GET` | `/api/codex/status` | local Codex availability, account mode, and model catalog |
| `POST` | `/api/codex/login` | begin Codex-owned ChatGPT browser login |
| `POST` | `/api/import` | normalize a conversation file |
| `POST` | `/api/recommend` | build deterministic local scene candidates and packs |
| `POST` | `/api/curate` | run optional consent-gated AI scene curation |
| `POST` | `/api/run` | freeze and execute a session; return a sealed view |
| `GET` | `/api/sessions/:id` | reload a sealed or revealed local session view |
| `POST` | `/api/sessions/:id/ratings` | write one score and optional comment |
| `POST` | `/api/sessions/:id/reveal` | reveal after all successful responses are rated |
| `GET` | `/api/sessions/:id/export` | export the full revealed session |

Do not add a generic file-read route, arbitrary URL fetcher, or credential-inspection endpoint.

## File ownership map

| Path | Owns | Must not own |
| --- | --- | --- |
| `server.mjs` | loopback HTTP, body limits, CSP, route composition, shutdown | prompt policy or provider-specific business logic |
| `lib/importer.mjs` | supported chat formats and normalized messages | scene ranking or network access |
| `lib/recommender.mjs` | local diagnostic classification and pack selection | model calls or persona compilation |
| `lib/curator.mjs` | reduced slate, curator prompt, result validation | silent egress or full-transcript upload |
| `lib/prompt.mjs` | role inference, profile selection, section order, message assembly | credentials or provider request shapes |
| `lib/benchmark.mjs` | masks, run coordination, session evidence, ratings, reveal | vendor SDKs or UI rendering |
| `lib/provider.mjs` | narrow dispatch and normalized results | storage or rating policy |
| `lib/codex-subscription.mjs` | local Codex discovery, auth-mode check, restricted app-server transport | direct token access or general agent behavior |
| `lib/session-store.mjs` | validated IDs and atomic JSON persistence | network sync or credential storage |
| `lib/starter-kit.mjs` | public synthetic first-run materials | machine-local or private auto-discovery |
| `public/app.js` | browser state and workflow rendering | durable secrets or benchmark authority |
| `public/theme.js` | light/dark preference only | prompt or session semantics |
| `public/ui-copy.js` | decorative human-facing theatre language | machine IDs or prompt instructions |
| `examples/` | public synthetic source snapshots | private or lightly redacted conversation data |
| `test/` | offline regression evidence | real provider calls or real credentials |

## Safe extension points

### Add an import format

Keep parsing inside `importer.mjs`, normalize to the existing message shape, reject ambiguous data, and add offline fixtures and tests. Do not leak platform-specific objects into recommendation or session code.

### Add a persona role or profile

Change `prompt.mjs`, the UI role selector, benchmark validation, recommender profile logic, starter-kit expectations, and tests together. Document the exact compilation order. Never allow assistant text alone to activate an optional higher-sensitivity profile.

### Add a provider

Implement it behind `provider.mjs` or a dedicated edge adapter that returns the normalized result contract. Keep provider credentials in memory, preserve the frozen logical payload, distinguish reported identity from verified identity, and document any control mismatch.

### Add response metadata

Store it in the full session first. Treat the sealed browser view as a deny-by-default projection. Consider whether latency, token shape, error wording, or evidence type fingerprints a candidate.

### Change persistence

Preserve local ownership, validated identifiers, atomic writes, private-by-default permissions, Git exclusion, and exact reproducibility evidence. A database is not justified merely because one could be added.

## Public repository boundary

The tracked repository may contain:

- source code, tests, documentation, schemas, and public design assets;
- unmistakably synthetic persona and conversation fixtures;
- empty runtime directories represented by `.gitkeep` when useful.

It must not contain:

- real API keys, OAuth tokens, account identifiers, or provider receipts tied to a person;
- session JSON, imported conversations, private prompts, personal memories, logs, or model outputs;
- absolute machine paths or private repository coordinates;
- fixtures derived from private conversations by superficial renaming;
- code that automatically discovers private Delos or persona files on the machine;
- a sensitive profile or promotional language about one.

Public Masquerade must stand alone. Do not import code or content at runtime from Public Delos, private Delos, Mnemosyne, or any sibling checkout.

## Verification and release gates

Run the complete offline suite and public-tree scanner after any change:

```sh
npm run verify
```

At minimum, regression tests must protect:

- every supported import format;
- persona role inference, compilation order, and memory-policy exclusion;
- public profile classification and assistant-only non-activation;
- local and AI-curated scene constraints;
- frozen message parity for candidates using the same transport;
- absence of keys from errors and persisted sessions;
- absence of identity and transport evidence from sealed views;
- rating values, reveal gate, ranking, and export gate;
- Codex environment sanitization, account-mode restriction, model/effort validation, and no-tools configuration;
- public starter material and light/dark theme separation.

Before publication:

1. Review the exact Git diff and repository file list.
2. Confirm `data/sessions/*.json`, temporary files, and local logs are excluded.
3. Search tracked content for credentials, absolute user paths, private names, private repository coordinates, and non-synthetic conversations.
4. Verify README links and the English/Chinese cross-links.
5. Verify `LICENSE.md` is byte-identical to the official unmodified PolyForm Noncommercial 1.0.0 text used by Public Delos.
6. Start the server and confirm `/api/health` reports `loopbackOnly: true`.
7. Complete the browser path with synthetic or disposable test endpoints: import or preset -> recommend -> run -> rate -> reveal -> export.
8. Confirm the sealed API response contains no candidate map, model identity, transport evidence, latency, usage, or provider-specific error.
9. Stop the server cleanly and report any step that was not exercised with a real provider.

Do not call the repository ready merely because the unit suite is green. Publication requires source, privacy, documentation, and runtime evidence together.

## Known limitations that architecture must preserve honestly

- A single sample does not establish model superiority.
- Remote providers can change behavior without a repository change.
- OpenAI-compatible is a protocol claim, not a promise that every provider implements the same optional fields.
- The Codex path uses experimental API capability and may require adapter maintenance after Codex updates.
- Mixed connection types do not have identical sampling controls or transport encoding.
- Provider text can self-identify a model.
- Owner-only file mode is requested but depends on filesystem semantics.
- Loopback prevents ordinary remote access; it does not protect against another process running as the same operating-system user.
- Hashes demonstrate payload equality and later modification; they do not prove how a remote provider processed the request.

Keep these limits visible. The project's credibility depends on saying exactly what the evidence establishes — and nothing more.
