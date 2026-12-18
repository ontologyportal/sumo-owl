/**
 * The OWL 2 DL fragment of a SUMO knowledge base held by a `sigmakee/sdk`
 * `Session`.
 *
 * {@link toOwl} keeps only the sentences with an exact OWL 2 DL counterpart
 * (everything else is counted in `stats.skipped`) and renders them as RDF/XML
 * or OWL 2 Functional-Style Syntax.  Entity IRIs are
 * `<ontology IRI>#<SUMO term>`.
 *
 * @module
 */

import { readFile, readdir, stat } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { init, Session, Source } from "sigmakee/sdk";

import { build } from "./extract.js";
import { functional, rdfXml } from "./render.js";

/** The ontology IRI used when none is given. */
export const DEFAULT_ONTOLOGY_IRI = "http://www.ontologyportal.org/SUMO.owl";

/**
 * Export the fragment of `kb` that OWL 2 DL can express.
 *
 * Taxonomy, domain/range, disjointness and decomposition facts, property
 * characteristics, ground binary facts, `documentation` / `termFormat`
 * strings, and the `=>` rule shapes that are class restrictions are
 * translated.  Property characteristics OWL 2 DL forbids on non-simple
 * properties are dropped, so the result is always in the OWL 2 DL profile.
 *
 * @param {Session} kb a session with the KB's files ingested and promoted
 * @param {{ syntax?: "rdfxml" | "functional", ontologyIri?: string }} [opts]
 * @returns {{ text: string, stats: import("./extract.js").OwlStats }}
 */
export function toOwl(kb, { syntax = "rdfxml", ontologyIri = DEFAULT_ONTOLOGY_IRI } = {}) {
  if (typeof kb.rootSentences !== "function" || typeof kb.hasAncestor !== "function") {
    throw new Error(
      "this sigmakee has no Session.rootSentences()/symbolKinds()/hasAncestor(); " +
        "sumo-owl needs a newer sigmakee",
    );
  }
  const { onto, stats } = build(kb, ontologyIri);
  return { text: syntax === "functional" ? functional(onto) : rdfXml(onto), stats };
}

/** The `.kif` files `paths` name: files as given, directories' `*.kif`
 *  files in name order. */
async function kifFiles(paths) {
  const files = [];
  for (const p of paths) {
    if ((await stat(p)).isDirectory()) {
      const names = (await readdir(p)).filter((n) => n.endsWith(".kif")).sort();
      files.push(...names.map((n) => join(p, n)));
    } else {
      files.push(p);
    }
  }
  return files;
}

/**
 * A new session with the KIF files and directories in `paths` loaded.
 *
 * @param {string[]} paths
 * @returns {Promise<{ kb: Session, errors: string[] }>} the session and the
 *   parse and validation diagnostics of the load
 */
export async function loadKb(paths) {
  const wasm = fileURLToPath(import.meta.resolve("sigmakee/engine_bg.wasm"));
  await init({ module_or_path: await readFile(wasm) });
  const kb = new Session();
  const errors = [];
  const tags = [];
  for (const file of await kifFiles(paths)) {
    const report = await kb.ingest(Source.kif(await readFile(file, "utf8"), file), {
      promote: false,
    });
    errors.push(...report.errors);
    tags.push(...report.files);
  }
  errors.push(...kb.promoteAll(tags));
  return { kb, errors };
}

/** The one-line summary of `stats` the CLI logs. */
export function summary(s) {
  return (
    `OWL: ${s.translated} of ${s.sentences} sentences translated (${s.rules} rules), ` +
    `${s.skipped} skipped; ${s.classes} classes, ${s.objectProperties} object properties, ` +
    `${s.individuals} individuals, ${s.axioms} axioms; ${s.characteristicsDropped} ` +
    "property characteristics dropped for OWL 2 DL"
  );
}
