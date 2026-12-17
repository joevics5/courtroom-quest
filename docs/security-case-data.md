# What case data is public, and what is not

The database is reachable with the public key, so anything a player's browser can read, anyone can read.

| Data | Who can read it |
|---|---|
| Case title, description, witnesses' names, backgrounds and statements, visible evidence | Everyone (published preset cases). The shareable `/case/<id>` page reads only these, through `get_public_case`. |
| `case_secrets`, `witness_secrets`, `evidence_secrets` (the AI case builder's secret layer) | Admins, and the owner of a custom case. Nobody else. |
| `cases.truth_state` | Only `{"defendant_name": ...}`. The secret story behind a case (actualEvents, hiddenFacts, keyEvidence) is moved to `case_truth_archive` (admins only). A trigger keeps it that way. |
| `evidence.ai_description`, `witnesses.knowledge_scope`, and hidden evidence rows | **Still readable by anyone with the public key.** See below. |

## The part that is still open

The game builds the AI's prompts in the player's browser (`src/lib/ai/trialAI.ts`, `src/lib/trial/trialEngine.ts`,
`src/lib/appealFlow.ts`). To do that it loads what each witness knows and hides, what the evidence really shows and
the hidden evidence, so a determined player can read them through the browser's network tab, or straight from the
database, and learn what a witness is holding back.

Hiding those columns from the database is not a fix: the game would break, and anyone can start a case for free
and read them anyway. The real fix is to build the AI context on the server, so the secret text never leaves it:

1. A server function takes (session id, who is speaking, the player's question) and builds the prompt itself,
   reading the secret columns with the service role.
2. The browser sends only the question and receives only the reply.
3. Then `ai_description`, `knowledge_scope` and hidden evidence can be locked to admins at the database.

This is a rewrite of the AI layer, not a patch, so it is tracked as its own piece of work.
