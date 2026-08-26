<img width="1448" height="1086" alt="ai" src="https://github.com/user-attachments/assets/0d80373c-afe2-4f4c-ac18-29245bbbf78c" />

# Agentic Assembly Line

A post office does not hand one clerk a single letter and ask them to also sort it, route it, deliver it, and sign for its own receipt. Work moves down a line. Each station does one job, stamps it, and passes it to the next.

Most AI coding tools are that one overworked clerk wearing four hats: the same model writes the requirements, writes the code, reviews its own code, and signs off on its own tests. It grades its own homework at every window.

Agentic Assembly Line runs the post office instead. Drop a feature you want built into the intake slot. It moves station to station down the line, and some time later a parcel arrives at your door: working code, an independent QA review from a model that never touched the code, runnable acceptance tests, and a delivery summary. You sign for it -- PASS -- or you refuse delivery -- FAIL. That is the loop.

It is becoming the commercial version of that post office -- subscribe, get a delivery line of your own, and pay postage only for what the agents actually burn.

## Why separate providers, not just separate prompts

A single model reviewing its own work shares its own blind spots. Same training, same instincts, same confident mistakes -- twice. Telling one clerk to "now put on the inspector's hat" changes the hat, not the mind under it.

So every station on the line is staffed by a genuinely different model provider. The coder is Claude; the inspector is OpenAI; the intake clerk who takes your requirements is Gemini. Different providers fail in different directions, and that divergence is the whole point: the inspector catches what the coder could never see in itself.

The handoff between stations is a sealed envelope -- a file on disk -- on purpose. No in-process state crosses the counter. Nothing rides along inside: no shared context, no cached assumptions, no quiet bias smuggled from one station into the next. Each station meets the work cold, exactly as a stranger at the next window would.

## The line, drawn

```
Input AI (Gemini)  ->  Build AI (Claude)  ->  QA AI (OpenAI)  ->  UAT Package
```

Each station reads the sealed Handover envelope left for it, does its one job, and seals a fresh envelope for the next station down the line. The envelope is only the routing slip -- who goes next, and what to read. The actual work it carries (code, reports, test scripts) travels as separate Artifacts, each postmarked with a SHA so no one can swap the contents after the seal.

A thin Node.js orchestrator is the conveyor belt. It does no thinking of its own -- it watches for a sealed envelope, wakes the station it is addressed to, and moves the line forward one stop. The folder on disk is the counter every clerk shares; the envelope is how they speak across it.

## At the counter

You walk up with a rough idea, not a spec. The intake clerk does not take it and wave you off. It asks. What exactly should this do? What happens in this edge case? Who uses it, and what do they expect when it breaks? It keeps asking until your half-formed request is a real order -- complete enough to build from, sealed, and addressed to the next station.

You never sit down to write a requirements document. You have a conversation, and the clerk writes it down for you. When the questions run out, your idea has become the first envelope on the line.

## Behind the wall

The envelope slides past the counter and out of your sight. The builder opens it and fills the order -- creating only the files, folders, and structures the job actually calls for, nothing built on speculation. It works against your order, not its own idea of what you might have meant.

When the builder hits a question the order does not answer, it does not guess. It seals a slip and sends it back to intake, then waits for an answer before it carries on. A wrong assumption caught here is cheap; the same assumption shipped is not.

When the work is done, the builder seals it into a fresh envelope -- contents postmarked with a SHA so they cannot be quietly swapped -- and addresses it to an inspector it will never meet.

## The inspector's window

A clerk from a different company breaks the seal. It did not watch the parcel get built and does not take the builder's word for anything -- it checks the work against your order, not against the note the builder pinned to it.

It reads only what changed since it last looked, not the whole pile of history. That is what keeps it fast and sharp: a fresh stack of exactly the new work, nothing it has already cleared. It is hunting for what is wrong, not collecting reasons to wave the parcel through. A builder grading its own homework looks for a passing mark; this inspector looks for the failure the builder talked itself out of seeing.

Only what survives the inspection moves on. What does not goes back up the line with the problem written down.

## Sealed for delivery

The last station before you has no AI in it at all. It is a clerk that only packs, and that is the point -- you do not want a creative mind near the part that has to come out the same way every time.

It takes the inspector-cleared tests and the plain-language run plan, boxes them with the code into the parcel that actually leaves the building, and writes the label with your name on it. Deterministic, dull, reliable. The same inputs pack the same parcel, every run.

## Your name is called

The parcel is on the counter. You open it: working code, the inspector's report from a model that never touched the build, acceptance tests you run with your own hands, and a delivery summary that says in plain words what was done.

Now you do the one thing no station on the line can do for you. You sign for it -- PASS -- and the run closes. Or you refuse delivery -- FAIL -- and you say why: which tests failed, what you saw instead of what you expected, how badly it matters. That reason slip does not end the run; it reopens it. The order goes back up the line -- re-inspected, revised, rebuilt, re-checked, repacked -- and comes back around to your counter again.

Nothing ships on the line's say-so. The machine can build it, check it, and pack it, but only you can call it done.

## Postage

Every station runs on a paid provider, and the line counts every stamp. Each run keeps a ledger -- what intake's clerk cost, what the builder burned, what the inspector spent -- tallied as it goes. A cap rides on top: a run that starts spending like it will never stop is pulled off the line before it empties your wallet.

That ledger is what turns this from a workshop into a post office with a front desk. The line is becoming a commercial one -- subscribe and you get a standing counter of your own. Postage is the metered cost of what the agents actually burned on your order, passed through at the door. No flat fee for work you did not send, no markup on a parcel you refused.

Walk in with a request. Sign for what comes back. Pay for the stamps it took. That is the whole post office.

## Open your own counter

```bash
git clone <(https://github.com/jchildree/Agentic-Assembly-Line-System)>
cd "Agentic Assembly-Line System"
npm install
```

Put a provider key for each station in a local `.env` (Gemini for intake, Anthropic for the builder, OpenAI for the inspector). The file is gitignored -- keys never leave your machine. Then walk up to your own counter:

```bash
node cli/index.js start      # drop off a request, start a run
node cli/index.js status     # see which station holds it now
node cli/index.js uat-pass   # sign for the parcel
node cli/index.js uat-fail   # refuse delivery, with a reason
```

Node 20 or newer. `npm test` runs the line's own inspections.


[[HANDOFF]]