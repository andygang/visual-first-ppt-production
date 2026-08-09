# Two-Level Source Index

## Locked registry and hydrated content

Treat source identity and content readiness as separate contracts:

1. The source registry locks the ordered original inputs by absolute path, type, size, mtime, and SHA-256. It may be recorded before a metadata-only PDF has text.
2. The hydrated source cache keeps exactly the same logical sources and fingerprints while adding complete content, indexes, integrity hashes, and extraction provenance.
3. Separate extracted text is never a second logical source. Bind it to the original source with `hydrate-source-index.js --map <map.json>`; map keys are registry source IDs and values are source IDs in the separately indexed extracted-text artifact.
4. `source-readiness` must pass before narrative context. It rejects missing cache files, cache hash changes, fingerprint changes, empty required content, incomplete decode state, or missing content-integrity hashes.

For directly decoded Markdown, TXT, structured text, CSV, and DOCX, registry recording and content hydration normally occur in the same `record-source-cache` command. For PDF and other metadata-only routed inputs, registry recording occurs first and hydration occurs after the authoritative one-time extraction.

Use three task-local artifacts with different loading rules:

1. **Machine source cache**: `<project>-source-index.json`, created once by `inspect-input-files.js`. It contains complete validated source text, metadata, headings, evidence candidates, presentation-type candidates, fingerprints, integrity records, and derived-context registry. Do not open this full JSON at the type or narrative stage.
2. **Narrative minimum context**: `<project>-narrative-context.json`, created by `build-narrative-context.js` after type approval. It is the only source artifact opened by default for narrative design.
3. **Full production index**: semantic fields appended to or stored beside the machine source cache during the content-storyboard stage. Complete it only after `narrative_approved`.

## Narrative minimum context

Execute the bundled script directly without first opening the machine source cache:

```text
node ../scripts/build-narrative-context.js --index "<project>-source-index.json" --output "<project>-narrative-context.json" --request "<original user request>"
```

`build-narrative-context.js` accepts only `visual-first-ppt-source-index/v2`. It verifies cached-content integrity and fails explicitly when the cache is absent, incomplete, corrupt, or incompatible. It never reads, stats, hashes, or extracts an original DOCX/PDF/source file and has no native-reader fallback.

The artifact contains only:

- `audience`
- `occasion`
- `decisionIntent`
- `requestedDeliverable`
- `explicitUserAnchors`
- `keyConclusions`
- `keyTensionsOrProblems`
- `keyEvidence`
- `majorLimitations`
- `requestedActionOrCallToAction`
- `narrativeRelevantSourceLocations`
- one deduplicated `entries` collection referenced by those fields

Default bounds are 28 source entries, 12,000 total characters including the user request, and 1,600 characters per complete source line. Preserve selected lines whole. Do not silently truncate an oversized line; record only its source location under `onDemandExpansion.oversizedCandidates`.

If the context reports missing core fields or cannot support a reliable narrative judgment, retrieve only named source ranges:

```text
node ../scripts/build-narrative-context.js --index "<project>-source-index.json" --output "<project>-narrative-fragment.json" --locations "S01:20-24,S03:8" --max-characters 6000
```

Open the bounded fragment together with the narrative context. Do not open the full machine source cache or reread all original inputs.

## Full production index

Complete these fields during the content-storyboard stage:

### Context

- audience, occasion, consumption mode, decision intent, expected duration or page range, aspect ratio;
- project scope, date scope, brand constraints, requested deliverables, explicit exclusions;
- every explicit user-specified type, style, narrative, emphasis, structure, density, visual reference, and design direction, marked as a binding user anchor.

### Source registry

| Source ID | File | Type | Encoding or native reader | Scope |
|---|---|---|---|---|

### Facts and evidence

| Evidence ID | Exact fact, metric, claim, or relationship | Source ID and location | Status | Qualification or limitation |
|---|---|---|---|---|

Use stable IDs such as `E01`, `E02`, and `E03`. Distinguish sourced facts, reproducible calculations, assumptions, proposed language, and missing information.

### Assets

Record all usable images, charts, tables, diagrams, brand assets, product names, quotations, and contact or action information with source locations.

### Terminology and units

Record approved names, abbreviations, translations, units, precision, periods, data time ranges, and sign conventions once.

### Gaps and constraints

Record missing data, unsupported claims, prohibited inferences, source limitations, and items requiring placeholders or user confirmation.

## Reuse rules

- Cache contract fields are: absolute source path, byte size, modification time, source SHA-256, decoder/native extraction method, decode status, index version, creation time, complete-content integrity status and SHA-256, cache status/invalidation reason, and versioned derived contexts.
- Build the machine source cache once from all supplied inputs. Before any rebuild, compare path, size, modification time, SHA-256, and cached-content integrity. All match means forced reuse; any mismatch records its reason and rebuilds.
- Carry binding user anchors forward unchanged.
- When a source changes, update only affected registry, evidence, asset, terminology, gap, narrative-context, and storyboard entries.
- Return control to the upstream inspector only when the cache is absent, validation fails, a source fingerprint changes, or the user explicitly requests verification of a named range. Narrative-context generation itself must never return to an original source.
- Hydration with unchanged fingerprints is not source replacement and does not invalidate explicit type approval. Any path, size, or SHA-256 change is replacement and must not inherit approval automatically.
