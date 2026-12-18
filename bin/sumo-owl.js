#!/usr/bin/env node
/**
 * sumo-owl [options] PATH...: translate the KIF files (and directories of
 * `.kif` files) named by PATH to OWL 2 DL.
 */
import { writeFile } from "node:fs/promises";
import { parseArgs } from "node:util";

import { DEFAULT_ONTOLOGY_IRI, loadKb, summary, toOwl } from "../src/index.js";

const USAGE = `Usage: sumo-owl [options] PATH...

Translate the SUO-KIF files and directories of .kif files named by PATH to
the fragment of the KB that OWL 2 DL can express.

Options:
  -s, --syntax SYNTAX  rdfxml (default) or functional (OWL 2 Functional-Style)
  -i, --iri IRI        ontology IRI (default ${DEFAULT_ONTOLOGY_IRI})
  -o, --output FILE    write the ontology to FILE instead of stdout
  -q, --quiet          do not print load diagnostics
  -h, --help           show this help`;

function fail(message) {
  process.stderr.write(`sumo-owl: ${message}\n\n${USAGE}\n`);
  process.exit(2);
}

let parsed;
try {
  parsed = parseArgs({
    allowPositionals: true,
    options: {
      syntax: { type: "string", short: "s", default: "rdfxml" },
      iri: { type: "string", short: "i", default: DEFAULT_ONTOLOGY_IRI },
      output: { type: "string", short: "o" },
      quiet: { type: "boolean", short: "q", default: false },
      help: { type: "boolean", short: "h", default: false },
    },
  });
} catch (e) {
  fail(e.message);
}
const { values: opts, positionals: paths } = parsed;
if (opts.help) {
  process.stdout.write(`${USAGE}\n`);
  process.exit(0);
}
if (!["rdfxml", "functional"].includes(opts.syntax)) {
  fail(`unknown syntax '${opts.syntax}'`);
}
if (paths.length === 0) fail("no KIF files given");

const { kb, errors } = await loadKb(paths);
if (!opts.quiet) {
  for (const e of errors) process.stderr.write(`${e}\n`);
}
const { text, stats } = toOwl(kb, { syntax: opts.syntax, ontologyIri: opts.iri });
if (opts.output) await writeFile(opts.output, text);
else process.stdout.write(text);
process.stderr.write(`${summary(stats)}\n`);
