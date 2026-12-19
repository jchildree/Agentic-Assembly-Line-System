<img width="1448" height="1086" alt="ai" src="https://github.com/user-attachments/assets/0d80373c-afe2-4f4c-ac18-29245bbbf78c" />

# Agentic Assembly Line

A post office does not hand one clerk a single letter and ask them to also sort it, route it, deliver it, and sign for its own receipt. Work moves down a line. Each station does one job, stamps it, and passes it on.

Most AI coding tools are that one overworked clerk wearing four hats: the same model writes the requirements, writes the code, reviews its own code, and signs off on its own tests. It grades its own work with its own blind spots baked in twice.

Agentic Assembly Line runs the post office instead. Drop a feature you want built into the intake slot. It moves station to station down the line, and some time later a parcel arrives at your door: working code, a report from someone who never watched it get built, tests you run with your own hands, and a ledger that shows what it cost.

It is becoming the commercial version of that post office -- subscribe, get a delivery line of your own, and pay postage only for what the agents actually burn.

## Why separate providers, not just separate prompts

A single model reviewing its own work shares its own blind spots. Same training, same instincts, same confident mistakes -- twice. Telling one clerk to "now put on the inspector's hat" doesn't fix that.

So every station on the line is staffed by a genuinely different model provider. The coder is Claude; the inspector is OpenAI; the intake clerk who takes your requirements is Gemini. Different providers, different training, different instincts, different blind spots.

The handoff between stations is a sealed envelope -- a file on disk -- on purpose. No in-process state crosses the counter. Nothing rides along inside: no shared context, no cached assumptions, no history that could anchor bias. Each station starts fresh with only what's on the routing slip.

## The line, drawn

```
Input AI (Gemini)  ->  Build AI (Claude)  ->  QA AI (OpenAI)  ->  UAT Package
```

Each station reads the sealed Handover envelope left for it, does its one job, and seals a fresh envelope for the next station down the line. The envelope is only the routing slip -- who goes next, and here's what happened before.

A thin Node.js orchestrator is the conveyor belt. It does no thinking of its own -- it watches for a sealed envelope, wakes the station it is addressed to, and moves the line forward one stop. The orchestrator counts costs as it goes and keeps the ledger.

## At the counter

You walk up with a rough idea, not a spec. The intake clerk does not take it and wave you off. It asks questions: What exactly should this do? What happens in this edge case? Who uses it, and what do they expect?

You never sit down to write a requirements document. You have a conversation, and the clerk writes it down for you. When the questions run out, your idea has become the first envelope on the line.

## Behind the wall

The envelope slides past the counter and out of your sight. The builder opens it and fills the order -- creating only the files, folders, and structures the job actually calls for, nothing built on assumption.

When the builder hits a question the order does not answer, it does not guess. It seals a slip and sends it back to intake, then waits for an answer before it carries on. A wrong assumption caught early is cheaper than code that has to be thrown away.

When the work is done, the builder seals it into a fresh envelope -- contents postmarked with a SHA so they cannot be quietly swapped -- and addresses it to an inspector it will never meet.

## The inspector's window

A clerk from a different company breaks the seal. It did not watch the parcel get built and does not take the builder's word for anything -- it checks the work against your order, not against the builder's intent.

It reads only what changed since it last looked, not the whole pile of history. That is what keeps it fast and sharp: a fresh stack of exactly the new work, nothing it has already cleared. It is hostile toward assumptions and accepts nothing on faith.

Only what survives the inspection moves on. What does not goes back up the line with the problem written down.

## Sealed for delivery

The last station before you has no AI in it at all. It is a clerk that only packs, and that is the point -- you do not want a creative mind near the part that has to come out the same way every time.

It takes the inspector-cleared tests and the plain-language run plan, boxes them with the code into the parcel that actually leaves the building, and writes the label with your name on it. Deterministic work: read the checklist, check the box, seal the parcel.

## Your name is called

The parcel is on the counter. You open it: working code, the inspector's report from a model that never touched the build, acceptance tests you run with your own hands, and a delivery summary that tells you who did what and what they spent.

Now you do the one thing no station on the line can do for you. You sign for it -- PASS -- and the run closes. Or you refuse delivery -- FAIL -- and you say why: which tests failed, what you saw that wasn't right, what needs to change.

Nothing ships on the line's say-so. The machine can build it, check it, and pack it, but only you can call it done.

## Postage

Every station runs on a paid provider, and the line counts every stamp. Each run keeps a ledger -- what intake's clerk cost, what the builder burned, what the inspector spent -- tallied as it goes and sealed into the parcel.

That ledger is what turns this from a workshop into a post office with a front desk. The line is becoming a commercial one -- subscribe and you get a standing counter of your own. Postage is the only bill you pay.

Walk in with a request. Sign for what comes back. Pay for the stamps it took. That is the whole post office.

## Installation

### Requirements

- **Node.js** 20 or newer
- API keys for each provider:
  - **Google Gemini** (for Input AI)
  - **Anthropic Claude** (for Build AI)
  - **OpenAI** (for QA AI)

### Setup

1. **Clone the repository:**

```bash
git clone https://github.com/jchildree/Agentic-Assembly-Line-System.git
cd Agentic-Assembly-Line-System
```

2. **Install dependencies:**

```bash
npm install
```

3. **Create a `.env` file** in the root directory with your provider API keys:

```bash
GEMINI_API_KEY=your_gemini_api_key
ANTHROPIC_API_KEY=your_anthropic_api_key
OPENAI_API_KEY=your_openai_api_key
```

The `.env` file is gitignored — keys never leave your machine.

## Usage

### Desktop App (Recommended)

The desktop app provides a graphical interface to manage your assembly line runs.

**Start the app:**

```bash
npm run app
```

This will build and launch the Electron desktop application. The app provides:
- Visual status tracking for your runs
- Interactive request intake
- Real-time delivery parcel inspection
- Cost ledger and run analytics

**Development mode** (with hot reload):

```bash
npm run app:dev
```

### Command Line Interface

If you prefer working from the terminal, use the CLI:

```bash
node cli/index.js start      # Drop off a request, start a run
node cli/index.js status     # See which station holds the parcel now
node cli/index.js uat-pass   # Sign for delivery (accept the parcel)
node cli/index.js uat-fail   # Refuse delivery (reject with a reason)
```

## Development

### Run Tests

```bash
npm test
```

Tests validate:
- Handover envelope protocol compliance
- Vault access control enforcement
- State machine transitions
- Cost tracking accuracy

### Test Wire Proofs

```bash
npm run test:wire
```

### Validate Handovers

```bash
npm run validate:handover
```

### Check Vault ACL

```bash
npm run validate:acl
```

### Check SHA Pins

```bash
npm run check:pins
```

## Project Structure

```
.audit/                  Skill audit pipeline
.claude/                 Claude Code project config and skills
adapters/                Multi-provider chat adapters
cli/                     Command-line entry point
app/                     Electron desktop application
orchestrator/            State machine and agent loops
schemas/                 Handover and project schemas
docs/                    Architecture specifications and ADRs
CONTEXT.md               Domain vocabulary and naming conventions
```

## Architecture Overview

The system consists of four specialized agents:

| Agent | Provider | Role |
|-------|----------|------|
| Input AI | Gemini | Requirements gathering through conversational intake |
| Build AI | Claude | Implementation with lazy scaffolding |
| QA AI | OpenAI | Independent skeptical review |
| UAT Create | Deterministic | Test packaging (no inference) |

Each agent works independently with sealed Handover envelopes (YAML+Markdown files) that contain:
- SHA256-pinned artifact references
- Routing metadata
- JSON signals for state transitions

For detailed architecture information, see `docs/` and `CONTEXT.md`.

## Cost Tracking

The system automatically tracks and reports costs for all LLM provider usage. Costs are calculated per token and included in every parcel's delivery summary — you pay only for what the agents actually burn.

## License

See LICENSE file for details.
