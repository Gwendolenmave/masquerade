# Masquerade

[简体中文](README.zh-CN.md)

**Find out which model can actually carry your persona — without seeing the names first.**

Masquerade is a small local web app for blind-comparing persona responses. Give it a persona, a conversation, and two or more real model connections. It turns useful user-authored turns into test scenes, freezes the same persona and context for each scene, hides the candidates behind masks, and waits until you have scored every successful answer before revealing who was who.

The public edition is ready to use out of the box: a public Artemis persona and a fictional You-and-Arti conversation are already selected. You can replace either one with your own files whenever you want to test the voice and history that actually matter to you.

> **Status: v0.2 public preview.** The full local workflow works today: prepare materials, select scenes, connect candidates, run, rate, reveal, and export. There is no hosted Masquerade service, built-in model, account system, telemetry, or published package. Clone the repository and run it locally.
>
> You bring the model access. Masquerade supports OpenAI-compatible Chat Completions endpoints and an optional local Codex/ChatGPT subscription adapter marked **Beta**.

The mask is part of the method, not just the theatre: candidate identities and transport evidence stay out of the browser's sealed session view until reveal. The cream-paper daylight theme and the black, oxblood, and antique-gold night theme present the same workflow; changing the theme never changes a prompt.

## The 90-second version

```text
public Artemis or your persona ─┐
                               ├─> local scene selection ─> frozen test cases
example chat or your chat ─────┘                              │
                                                             v
                                               2–8 real model candidates
                                                             │
                                                             v
                                             anonymous answers + your scores
                                                             │
                                                             v
                                                reveal + local JSON evidence
```

Masquerade is for questions such as:

- Which model keeps a familiar voice after several turns of context?
- Which one handles corrections, short messages, topic changes, practical help, or affection without losing the persona?
- Does a larger model actually feel better in the conversations you care about?
- Is a new prompt revision really better, or did the model name influence your judgment?

It is **not** an automated correctness benchmark, safety grader, public leaderboard, or statistically conclusive model ranking. You are the judge, and one response to one scene is still only one sample.

## Start from zero

Masquerade requires **Node.js 20 or newer**. It has no runtime package dependencies.

```sh
git clone https://github.com/Gwendolenmave/masquerade.git
cd masquerade
npm start
```

Open <http://127.0.0.1:4173>.

To use another loopback port:

```sh
MASQUERADE_PORT=4180 npm start
```

In PowerShell:

```powershell
$env:MASQUERADE_PORT=4180
npm start
```

The server always binds to `127.0.0.1`. Masquerade is a single-user local tool, not a remotely hosted web app, and it does not include remote authentication.

## Your first sitting needs no files

1. Leave **Use Artemis** and **Use the example** selected.
2. Review the ready-made scene pack. The ordinary `core` pack is selected by default.
3. Continue to the guest list.
4. Add two to eight real candidates using either API endpoints or the local Codex subscription adapter.
5. Begin the Masquerade, score every successful response, and reveal the identities.
6. Export the session JSON if you want a reproducible record.

The included example is fictional, ordinary, non-explicit, and safe to publish. Artemis is the only AI persona. `You` is the generic human participant, not a second persona.

## Bring your own materials

### Persona files

Import one or more Markdown or text files. Masquerade recognizes common filenames and lets you correct every inferred role in the interface.

| Role | Purpose | Included in |
| --- | --- | --- |
| `identity` | who the persona is | both profiles |
| `relationship` | how the persona relates to the user | both profiles |
| `response-style` | voice, rhythm, and response habits | both profiles |
| `core` | any additional general instruction block | both profiles |
| `intimacy` | optional adult closeness guidance | `core+intimacy` only |
| `memory-policy` | memory governance rather than reply content | deliberately excluded from prompts |

Compilation order is fixed: `identity`, `relationship`, `response-style`, general `core` files, then the optional `intimacy` block. Files within the same role are ordered by filename. The public edition supports exactly two profiles: `core` and `core+intimacy`; it does not ship a sensitive profile.

### Conversation files

Masquerade accepts:

- Telegram JSON exports;
- a JSON array of messages;
- a JSON object with a `messages` array;
- JSONL with one message object per line;
- plain text in `Name: message` form, with optional `[timestamp]` prefixes.

After import, choose which participant name is yours. Masquerade uses that participant's turns as user targets and the preceding turns as context. When there is an immediate reply from the other participant, it also keeps that reply as a private reference for your own comparison.

Media, reactions, tool calls, and platform-specific message objects are not reconstructed. Text is the evaluation unit.

## How scenes are selected

The default recommender is deterministic and runs entirely on your computer. It examines user-authored turns, attaches diagnostic tags, and builds diverse packs around ordinary conversation, technical help, correction, writing, compressed messages, longer context, topic switches, and optional intimacy.

No model is called for this step. Assistant wording may confirm recent continuity, but it cannot activate the optional intimacy profile by itself.

For an imported conversation, **AI deep curation** is optional. Masquerade first narrows the conversation locally to at most 24 candidate scenes — up to 12 for each public profile. Only that reduced slate is sent to the curator endpoint after you enter its connection details and tick the explicit consent box. Returned IDs must come from the supplied slate and stay in their original profile; invalid selections are rejected, and the local pack is always available as a fallback.

## Connect the guests

### OpenAI-compatible API

Enter an API root such as `https://provider.example/v1`, a model identifier, and an API key if the endpoint requires one. Masquerade appends `/chat/completions` unless the URL already ends with that path. It sends a non-streaming Chat Completions request with the frozen `messages`, requested temperature, and requested maximum tokens.

The response's `model` field is recorded as provider-reported evidence, but it does **not** independently verify which model the provider actually served.

### Local Codex subscription — Beta

Masquerade can also use a Codex installation on the same computer with a ChatGPT-managed subscription login:

1. Install or update the Codex CLI or Codex desktop app.
2. Sign in with ChatGPT through Codex, either beforehand with `codex login` or from Masquerade's guest-list page.
3. Choose **Check this computer**. Masquerade reads the models currently visible in Codex's model picker and lets you add available ones as guests.

Codex remains responsible for authentication. Masquerade never receives or stores the OAuth tokens, and it deliberately refuses to treat an API-key-authenticated Codex session as a subscription connection.

The adapter uses the official [Codex app-server protocol](https://developers.openai.com/codex/app-server) over local stdio. It currently opts into app-server's experimental API capability to create a tightly restricted ephemeral thread, which is why Masquerade labels this connection **Beta**. Available models and reasoning efforts are read from the signed-in account at runtime; the repository does not hard-code or promise a fixed model list.

On Windows, Masquerade looks for the Codex desktop executable first and then checks for `codex` on `PATH`. To choose an exact executable, set `MASQUERADE_CODEX_BIN` before starting the app.

### What a controlled comparison means here

Masquerade's core gives every candidate the same frozen persona, context, target, and case order. API candidates receive the same Chat Completions `messages` array and shared sampling controls. Codex candidates receive the same content through the app-server instruction-and-turn shape and share one reasoning-effort control.

The current Codex path does not expose controls equivalent to temperature and `max_tokens`. For the strictest A/B comparison, use the **same connection type** for every candidate. Mixing API and Codex candidates is still useful for human preference testing, but the transport layer is not byte-identical.

Candidate order is randomized once per session using cryptographic randomness. Before reveal, the browser receives only answer text or a generic failure placeholder — not labels, endpoints, requested models, provider-reported models, transport evidence, latency, usage, or provider-specific error details. The full non-secret evidence remains in the local session file.

Scores are exactly `5`, `4`, `3`, `2`, or `0`. Masquerade reserves `0` for a hard failure. Reveal unlocks only after every successful response has a score; failed calls do not need a synthetic rating. The summary sorts by fewer hard failures, then higher mean score, then more wins. Tied top scores each count as a win.

## Privacy boundary

Local-first does not mean every model call stays on your computer. The real boundary depends on the connection you choose.

| Action | What stays local | What may leave the computer |
| --- | --- | --- |
| Load the starter kit or import files | persona, conversation, parsing, local recommendations | nothing |
| Use AI curation | full imported conversation and local candidate generation | the reduced candidate slate, sent only after consent |
| Run an API candidate | local UI, session store, rating state | compiled persona, selected context, target, controls, and API request to that endpoint |
| Run a Codex candidate | Masquerade session data and an empty temporary work directory | evaluation content handled under the signed-in Codex/ChatGPT account boundary |
| Change theme | all benchmark data | nothing; only `masquerade-color-theme` is stored in browser local storage |

Additional guarantees:

- The HTTP server binds only to `127.0.0.1` and sends a restrictive Content Security Policy.
- API keys pass from the page to the local server only for the requested call. They are cleared from the live form afterward and are never written to session JSON, logs, URLs, browser storage, or exports.
- Provider calls go only to the base URLs entered for selected candidates or the explicitly selected curator.
- Codex launches in a fresh empty temporary directory with API override variables removed. Tools, apps, plugins, web search, workspace roots, and network access are disabled for comparison turns; threads are ephemeral.
- Session JSON is written atomically under `data/sessions/`, which is ignored by Git. The store requests owner-only file permissions where the operating system supports them.
- Session files and exports contain the exact assembled prompt messages for reproducibility. That includes persona and conversation content, so treat those files as private data.

Masquerade does not operate a proxy or cloud service. A remote model provider still receives the content sent to it and applies its own privacy, retention, training, billing, and account terms. Only an endpoint running entirely on your machine keeps the model request itself on your machine.

## Project map

```text
masquerade/
├── server.mjs                  loopback HTTP server and API routing
├── lib/
│   ├── importer.mjs            conversation normalization
│   ├── recommender.mjs         deterministic scene selection
│   ├── curator.mjs             optional consent-gated AI curation
│   ├── prompt.mjs              persona compilation and frozen messages
│   ├── benchmark.mjs           run, blind view, ratings, reveal, export
│   ├── provider.mjs            provider-neutral dispatch seam
│   ├── codex-subscription.mjs  restricted local Codex adapter
│   ├── session-store.mjs       atomic local JSON persistence
│   └── starter-kit.mjs         public first-run materials
├── public/                     dependency-free browser interface and themes
├── examples/                   synthetic public persona and conversation files
├── test/                       offline Node test suite
├── ARCHITECTURE.md             normative guide for maintainers and coding agents
├── SECURITY.md                 security and privacy reporting
└── LICENSE                     governing noncommercial licence
```

If you ask a local AI to modify or deploy Masquerade, give it [ARCHITECTURE.md](ARCHITECTURE.md) before it edits the code. That document defines the public/private boundary, stable data contracts, prompt parity rules, provider seams, blind-state rules, and release gates.

## Verify the source

```sh
npm run verify
```

This runs the offline test suite and the public-tree privacy scan. The tests use in-process response stubs and make no provider calls. They cover import formats, scene selection, persona compilation, provider behavior, Codex isolation configuration, blind-state identity sealing, ratings and reveal, starter materials, UI source controls, and both visual themes. The scanner checks the actual Git publication candidates, refuses an empty walk, and rejects runtime sessions, private machine markers, credential-bearing paths, and secret-like content.

For a release, also complete one local browser walkthrough:

```text
load materials -> choose scenes -> connect two test endpoints
-> run -> rate every successful answer -> reveal -> export
```

Do not use private persona or conversation material for a public screenshot, fixture, issue, or test.

## Honest limits in v0.2

- Single-user and loopback-only. There is no account system, remote authorization, multi-user isolation, or hosted deployment hardening.
- OpenAI-compatible providers must support the Chat Completions request and response shape used here.
- Codex subscription support depends on a compatible local Codex installation, a ChatGPT-managed login, account-visible models, and experimental app-server fields used by this adapter.
- Text only. Media, tools, function calls, and platform-specific chat features are not replayed.
- There is no automatic judge. Masquerade records your ratings; it does not claim an objective winner.
- There are no confidence intervals or significance tests. Re-run sittings when sampling variance matters.
- The mask keeps ordinary pre-reveal identity metadata out of the page, but it is not a security boundary against the computer owner reading local session files or modifying the source.
- A provider's answer can identify the model in its own prose. Masquerade does not rewrite candidate answers to hide self-identification.
- A session preserves a reproducible input record; it cannot guarantee that a nondeterministic provider will return the same text next time.

## Licence

Masquerade is source-available under the [PolyForm Noncommercial License 1.0.0](LICENSE). Personal use, study, modification, and noncommercial sharing are permitted under the licence. Commercial use requires separate permission.

PolyForm Noncommercial is **not** an OSI-approved open-source licence, and this project does not describe it as one. [Licence notes](LICENSE-NOTES.md) explain the practical boundary without changing the official terms.

The licensor and maintainer is **Gwendolen** (GitHub: [`@Gwendolenmave`](https://github.com/Gwendolenmave)). This project uses closed maintenance; see [Contributing](CONTRIBUTING.md) and [Security](SECURITY.md).

---

Built by Gwendolen with Amelia GPT and Amelia Claude.