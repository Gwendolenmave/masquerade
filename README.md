# Masquerade

[简体中文](README.zh-CN.md)

**Find out which model can actually carry your persona — without seeing the names first.**

Masquerade is a small local web app for blind-comparing persona responses. Give it a persona, a conversation, and two or more real model connections. It turns useful user-authored turns into test scenes, freezes the same input for every candidate in a scene, hides the model identities behind masks, and reveals them only after you have finished scoring.

The public edition is ready to use out of the box with a public Artemis persona and a fictional You-and-Arti conversation. You can replace either one with your own files whenever you want to test the voice and history that actually matter to you.

> **Status: v0.2 public preview.** The full local workflow works today: prepare materials, choose scenes, connect candidates, run, rate, reveal, and export. There is no hosted Masquerade service, built-in model, account system, telemetry, or published package.
>
> You bring the model access. Masquerade supports OpenAI-compatible Chat Completions endpoints and an optional local Codex/ChatGPT subscription adapter marked **Beta**.

The mask is part of the method, not just the theatre: candidate identities stay out of the browser's sealed session view until reveal. The cream-paper daylight theme and the black, oxblood, and antique-gold night theme change only the presentation, never the prompt.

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

Masquerade is useful when you want to ask things like:

- Which model keeps a familiar voice after several turns of context?
- Which one handles corrections, short messages, topic changes, practical help, or affection without losing the persona?
- Does a larger model actually feel better in the conversations you care about?
- Is a new prompt revision really better, or did the model name influence your judgment?

It is not an automatic correctness benchmark or a public leaderboard. You are the judge, and one response to one scene is still only one sample.

## Start in three lines

Masquerade requires **Node.js 20 or newer** and has no runtime package dependencies.

```sh
git clone https://github.com/Gwendolenmave/masquerade.git
cd masquerade
npm start
```

Open <http://127.0.0.1:4173>.

The server always binds to `127.0.0.1`. To use another loopback port, set `MASQUERADE_PORT` before starting the app.

## One sitting, from start to reveal

1. Start with the included Artemis persona and example chat, or import your own materials.
2. Let Masquerade suggest test scenes from the conversation, then keep the pack you like or fine-tune the individual scenes.
3. Add **2–8** real model candidates.
4. Begin the Masquerade. Every candidate answers the same frozen scene input for its connection type.
5. Score each successful answer with `5`, `4`, `3`, `2`, or `0`. `0` is reserved for a hard failure. You can also leave an optional private note for any candidate.
6. When every successful answer has been scored, choose **Unmask the Ballroom**. Masquerade reveals the candidate identities and lets you export the full session JSON.

Failed provider calls do not need a synthetic score. In the summary, rated hard failures are considered first, then mean score, then scene wins; tied top scores each count as a win.

## Bring your own persona and conversation

### Persona files

Masquerade accepts one or more Markdown or plain-text persona files. **It does not require a particular prompt architecture.** A single prompt file is enough; if you already keep your persona in several files, you can import those instead.

The included Artemis starter kit happens to split its prompt into `identity`, `relationship`, `response-style`, and an optional `intimacy` block because that is how our public Delos persona is organised. That is an example, not a universal schema other users need to copy.

Inside Masquerade, imported files are mapped to a small set of roles so the same prompt can be compiled reproducibly for every candidate:

| Masquerade role | What it means inside the app | Used in |
| --- | --- | --- |
| `identity` | optional base identity block | both profiles |
| `relationship` | optional relationship block | both profiles |
| `response-style` | optional voice / response-style block | both profiles |
| `core` | general instructions or any file that does not need a more specific role | both profiles |
| `intimacy` | optional adult closeness block | `core+intimacy` only |

Masquerade recognises common filenames automatically, and you can correct the inferred role in the interface. Unrecognised files fall back to `core`.

For reproducibility, Masquerade compiles the base roles in a fixed internal order: `identity` → `relationship` → `response-style` → `core`, with files in the same role ordered by filename. The `core+intimacy` profile adds `intimacy` at the end. **This is Masquerade's compilation rule, not a recommendation for how you should design your own persona.**

If you notice `memory-policy` in the role selector, it is only an exclusion marker for prompt packs that also contain memory-governance notes. Files assigned that role are deliberately left out of candidate prompts. Most users can ignore it completely.

The public edition has two prompt profiles: `core` and `core+intimacy`.

### Conversation files

Masquerade accepts:

- Telegram JSON exports;
- a JSON array of messages;
- a JSON object with a `messages` array;
- JSONL with one message object per line;
- plain text in `Name: message` form, with optional `[timestamp]` prefixes.

After import, choose which participant name is yours. Masquerade uses that participant's turns as test targets and keeps up to the preceding ten turns as context. When the next message is an immediate reply from the other participant, it can also keep that reply as a private reference for your own comparison.

Media, reactions, tool calls, and platform-specific message objects are not reconstructed. The public edition evaluates text turns.

### Scene selection

The default recommender uses deterministic local rules and does not call a model. It looks for a diverse mix of ordinary conversation, technical help, correction, writing, compressed messages, longer context, topic switches, and optional intimacy.

For imported conversations, **AI deep curation** is optional. Masquerade first reduces the chat locally to at most 24 candidate scenes — up to 12 per public profile. Only that reduced slate is sent to the curator endpoint after you enter its connection details and explicitly consent. The curator can select supplied case IDs, but it cannot rewrite a scene or move it into another profile. The local pack remains available as a fallback.

## Connect the guests

### OpenAI-compatible API

Enter an API root such as `https://provider.example/v1`, a model ID, and an API key if the endpoint requires one. Masquerade appends `/chat/completions` unless the URL already ends with that path, then sends a non-streaming Chat Completions request with the frozen `messages`, temperature, and maximum-token setting.

The provider's returned `model` field is saved as provider-reported evidence. It is useful at reveal time, but it is not independent proof of which model was actually served.

### Local Codex subscription — Beta

Masquerade can also use a Codex installation on the same computer with a ChatGPT-managed subscription login.

1. Install or update the Codex CLI or Codex desktop app and sign in with ChatGPT.
2. In Masquerade, choose **Check this computer**.
3. Pick from the models currently visible to that Codex account.

Authentication stays with Codex: Masquerade does not read or store its OAuth tokens. This adapter uses the official Codex app-server over local stdio and currently relies on experimental app-server fields, so the connection is labelled **Beta**. Models and reasoning efforts are discovered at runtime rather than hard-coded.

On Windows, Masquerade checks for the Codex desktop executable and then `codex` on `PATH`. You can set `MASQUERADE_CODEX_BIN` to choose an exact executable.

## What the blind comparison actually controls

For each scene, Masquerade freezes one persona, context, target, and case order before candidates run. API candidates receive the same Chat Completions `messages` array and shared sampling controls. Codex candidates receive the same logical content through the app-server transport.

Because the current Codex path does not expose controls equivalent to temperature and `max_tokens`, the strictest A/B comparison uses the **same connection type** for every candidate. Mixing API and Codex candidates is still useful as a human preference test, but it is not byte-identical at the transport layer.

Candidate order is shuffled once per session. Before reveal, the browser gets the anonymous candidate ID, answer text, score state, and only a generic failure placeholder when a call fails. Model names, endpoints, provider-reported models, transport details, latency, usage, and provider-specific errors stay out of the sealed browser view until reveal.

## Privacy boundary

Local-first means Masquerade itself runs locally. It does **not** mean every remote model request stays on your computer.

| Action | Stays on your computer | May leave your computer |
| --- | --- | --- |
| Load the starter kit or import files | persona, conversation, parsing, local recommendations | nothing |
| Use AI curation | full imported conversation and local candidate generation | the reduced candidate slate, only after consent |
| Run an API candidate | UI, session store, ratings | compiled persona, selected context, target, controls, and the request sent to that endpoint |
| Run a Codex candidate | Masquerade session data and an empty temporary work directory | evaluation content handled under the signed-in Codex/ChatGPT account boundary |
| Change theme | all benchmark data | nothing; only `masquerade-color-theme` is stored in browser local storage |

A few practical guarantees:

- The HTTP server binds only to `127.0.0.1`.
- API keys are used only for the requested call, cleared from the live form afterward, and never written to session JSON, logs, URLs, browser storage, or exports.
- Session JSON and exports include the exact assembled prompt messages for reproducibility. That means they can contain your persona and conversation, so treat them as private files.

Remote providers still receive whatever you send to them and apply their own privacy, retention, training, billing, and account terms. See [Security](SECURITY.md) for the detailed local and Codex isolation boundaries.

## Limits in v0.2

- Masquerade is single-user and loopback-only. It has no hosted mode, remote authentication, or multi-user isolation.
- The public edition is text-only: media, tools, function calls, and platform-specific chat features are not replayed.
- There is no automatic judge or claim of statistical significance. Masquerade records your ratings; repeated runs are still useful when sampling variance matters.
- Providers can change behaviour, return nondeterministic text, fail a call, or identify themselves in their own prose. Masquerade preserves the original answer rather than rewriting it to protect the mask.

## Development and maintenance

For local verification:

```sh
npm run verify
```

This runs the offline Node test suite and the public-tree privacy scan; it does not call real model providers.

For implementation details and maintenance rules:

- [ARCHITECTURE.md](ARCHITECTURE.md) — runtime boundaries, prompt parity, provider seams, blind-state rules, and release gates;
- [SECURITY.md](SECURITY.md) — credentials, local storage, Codex isolation, and reporting;
- [CONTRIBUTING.md](CONTRIBUTING.md) — maintenance policy;
- [examples/couple/README.md](examples/couple/README.md) — the public Artemis / You-and-Arti starter example.

If you ask a local coding agent to modify Masquerade, give it `ARCHITECTURE.md` before it edits the code.

## Licence

Masquerade is source-available under the [PolyForm Noncommercial License 1.0.0](LICENSE.md). Personal use, study, modification, and noncommercial sharing are permitted under the licence. Commercial use requires separate permission.

PolyForm Noncommercial is **not** an OSI-approved open-source licence, and this project does not describe it as one. [Licence notes](LICENSE-NOTES.md) explain the practical boundary without changing the official terms.

The licensor and maintainer is **Gwendolen** (GitHub: [`@Gwendolenmave`](https://github.com/Gwendolenmave)). This project uses closed maintenance; see [Contributing](CONTRIBUTING.md) and [Security](SECURITY.md).

---

Built by Gwendolen with Amelia GPT and Amelia Claude.
