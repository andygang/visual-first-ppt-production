# Narrative Logic

Use only the bounded narrative context created under `source-index-requirements.md`. A narrative is the deck's cause-and-effect progression, not a renamed table of contents or a page plan.

Before narrative design:

1. Confirm workflow state is `type_approved`.
2. Inherit the approved presentation type, audience, occasion, reading mode, and density tendency. Do not reassess them.
3. Execute `build-narrative-context.js` without opening the full machine source cache or any original source.
4. Record and open `<project>-narrative-context.json`.
5. Use targeted cached-range expansion only when the artifact reports missing core fields or a named claim needs qualification.
6. Do not complete the full production index, asset inventory, terminology register, evidence-ID system, chart inventory, or storyboard at this gate.

## Required narrative decision inputs

Resolve only the causal organization:

- presentation goal, decision intent, and requested action;
- explicit user narrative anchors and content emphasis;
- key conclusions;
- key tensions, problems, or causal conflicts;
- decisive evidence and its source locations;
- major limitations and unsupported areas.

Never invent a fact, number, source, causal relationship, or user requirement. Retain qualifications attached to selected evidence.

## Fast path: user supplied the narrative

Use this path when the user specified a narrative direction, content order, emphasis, core conclusion, or causal sequence.

1. Treat the supplied direction as a binding anchor.
2. Validate only whether the bounded context supports that direction.
3. Extract the decisive supporting evidence and limitations.
4. Extend the supplied direction into one coherent causal chain of 3–6 stages.
5. State execution emphasis, de-emphasis, and approximate page allocation only at section level.
6. Do not generate alternatives.
7. Do not classify unrelated evidence or inventory all assets.
8. Present one independently approvable decision packet and wait for explicit approval.

Use the fast-path narrative packet defined in `approval-output.md`.

## Standard path: user did not supply the narrative

Use this path only when no binding narrative direction exists.

1. Generate 2–4 genuinely different causal narratives supported by the bounded context.
2. Put the recommended option first.
3. Compare them in one compact table:

| Narrative | Causal throughline and 3–6 stages | Emphasis and de-emphasis | Strength, tradeoff, and approximate section allocation | Indexed evidence fit |
|---|---|---|---|---|

4. Distinguish options by causal interpretation and decision path, not by renaming the same chapter sequence.
5. Do not generate slide titles, a page inventory, page-by-page copy, visual direction, or production plan.
6. Present the standard-path narrative packet defined in `approval-output.md` and wait for explicit approval.

## Common supported patterns

- Speaker-led: proposition -> tension -> evidence -> synthesis -> action.
- Problem solving: problem -> causes -> solution framework -> proof -> action.
- Transformation: prior state -> inflection -> current impact -> future state.
- Reading-led: executive conclusion -> evidence -> analysis -> implications -> risks.
- Management review: headline status -> outcomes or gaps -> causes -> actions -> decisions.
- Persuasive: audience problem -> insight -> solution -> value -> proof -> next step.

Use only patterns supported by the bounded context. Mark limitations instead of filling structural gaps.

Follow `approval-output.md` for the fixed heading and output validation. Record `narrative_approved` only after the user's explicit current-stage approval.
