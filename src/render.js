/**
 * {@link Ontology} -> OWL 2 Functional-Style Syntax and RDF/XML.
 *
 * RDF/XML follows the W3C "OWL 2 Mapping to RDF Graphs" (table 1 for
 * expressions, table 2 for axioms): each axiom becomes its triples, which are
 * then grouped by subject into `rdf:Description` elements.
 *
 * @module
 */

import { ANN_NAMES, Kind, TRAIT_NAMES, sorted } from "./axioms.js";

const OWL = "http://www.w3.org/2002/07/owl#";
const RDF = "http://www.w3.org/1999/02/22-rdf-syntax-ns#";
const RDFS = "http://www.w3.org/2000/01/rdf-schema#";
const XSD = "http://www.w3.org/2001/XMLSchema#";
const PREFIXES = [
  ["owl", OWL],
  ["rdf", RDF],
  ["rdfs", RDFS],
  ["xsd", XSD],
];

const ONTOLOGY_COMMENT =
  "The fragment of SUMO expressible in OWL 2 DL, translated from SUO-KIF " +
  "by sumo-owl with sigmakee-rs.  The SUO-KIF source at " +
  "www.ontologyportal.org is authoritative; axioms with no OWL 2 DL " +
  "counterpart are omitted.";

/** `s` without the characters XML 1.0 cannot carry at all. */
function xmlChars(s) {
  let out = "";
  for (const c of s) {
    if (c >= " " || c === "\t" || c === "\n" || c === "\r") out += c;
  }
  return out;
}

function xmlEscape(s) {
  return xmlChars(s).replace(/[&<>"\r]/g, (c) => {
    switch (c) {
      case "&":
        return "&amp;";
      case "<":
        return "&lt;";
      case ">":
        return "&gt;";
      case '"':
        return "&quot;";
      default:
        return "&#13;";
    }
  });
}

function declarations(o) {
  return [
    ["Class", sorted(o.classes)],
    ["ObjectProperty", sorted(o.properties)],
    ["NamedIndividual", sorted(o.individuals)],
  ];
}

// -- Functional-Style Syntax --------------------------------------------------

function fsLiteral(text, lang) {
  const body = xmlChars(text).replace(/["\\]/g, (c) => `\\${c}`);
  return lang === null ? `"${body}"` : `"${body}"@${lang}`;
}

function fsProp([inverse, n]) {
  return inverse ? `ObjectInverseOf(:${n})` : `:${n}`;
}

function fsNames(names) {
  return names.map((n) => `:${n}`).join(" ");
}

function fsClass(ce) {
  switch (ce[0]) {
    case 0:
      return `:${ce[1]}`;
    case 1:
      return "owl:Thing";
    case 2:
      return `ObjectUnionOf(${fsNames(ce[1])})`;
    case 3:
      return `ObjectSomeValuesFrom(${fsProp(ce[1])} ${fsClass(ce[2])})`;
    case 4:
      return `ObjectAllValuesFrom(${fsProp(ce[1])} ${fsClass(ce[2])})`;
    default:
      return `ObjectHasValue(${fsProp(ce[1])} :${ce[2]})`;
  }
}

function fsAxiom(ax) {
  switch (ax[0]) {
    case Kind.SubClassOf:
      return `SubClassOf(${fsClass(ax[1])} ${fsClass(ax[2])})`;
    case Kind.EquivalentClasses:
      return `EquivalentClasses(${fsClass(ax[1])} ${fsClass(ax[2])})`;
    case Kind.DisjointClasses:
      return `DisjointClasses(${fsNames(ax[1])})`;
    case Kind.DisjointUnion:
      return `DisjointUnion(:${ax[1]} ${fsNames(ax[2])})`;
    case Kind.SubPropertyOf:
      return `SubObjectPropertyOf(:${ax[1]} :${ax[2]})`;
    case Kind.InverseProperties:
      return `InverseObjectProperties(:${ax[1]} :${ax[2]})`;
    case Kind.Domain:
      return `ObjectPropertyDomain(:${ax[1]} :${ax[2]})`;
    case Kind.Range:
      return `ObjectPropertyRange(:${ax[1]} :${ax[2]})`;
    case Kind.Characteristic:
      return `${TRAIT_NAMES[ax[1]]}ObjectProperty(:${ax[2]})`;
    case Kind.ClassAssertion:
      return `ClassAssertion(:${ax[1]} :${ax[2]})`;
    case Kind.PropertyAssertion:
      return `ObjectPropertyAssertion(:${ax[1]} :${ax[2]} :${ax[3]})`;
    default:
      return `AnnotationAssertion(rdfs:${ANN_NAMES[ax[2]]} :${ax[1]} ${fsLiteral(ax[3], ax[4])})`;
  }
}

/** Render `o` in OWL 2 Functional-Style Syntax. */
export function functional(o) {
  const out = [`Prefix(:=<${o.iri}#>)`];
  for (const [p, iri] of PREFIXES) out.push(`Prefix(${p}:=<${iri}>)`);
  out.push("", `Ontology(<${o.iri}>`);
  out.push(`Annotation(rdfs:comment ${fsLiteral(ONTOLOGY_COMMENT, "en")})`, "");
  for (const [kind, names] of declarations(o)) {
    for (const n of names) out.push(`Declaration(${kind}(:${n}))`);
  }
  out.push("");
  for (const ax of o.sortedAxioms()) out.push(fsAxiom(ax));
  out.push(")", "");
  return out.join("\n");
}

// -- RDF/XML ------------------------------------------------------------------

/** Triples under construction, grouped by subject in first-use order.
 *  Nodes are IRIs (strings) or blank nodes (`{ blank: n }`). */
class Graph {
  constructor(base) {
    this.base = base;
    /** subject key -> { node, props: [predicate, object][] } */
    this.subjects = new Map();
    this.blanks = 0;
    /** Blocks already serialized by {@link Graph#flush}. */
    this.body = [];
  }

  term(name) {
    return `${this.base}#${name}`;
  }

  blank() {
    this.blanks += 1;
    return { blank: this.blanks };
  }

  add(s, p, o) {
    const key = typeof s === "string" ? `<${s}` : `_${s.blank}`;
    let entry = this.subjects.get(key);
    if (!entry) {
      entry = { node: s, props: [] };
      this.subjects.set(key, entry);
    }
    entry.props.push([p, o]);
  }

  link(s, p, o) {
    this.add(s, p, { node: o });
  }

  typed(s, owlClass) {
    this.link(s, "rdf:type", `${OWL}${owlClass}`);
  }

  list(items) {
    let rest = `${RDF}nil`;
    for (const item of [...items].reverse()) {
      const cell = this.blank();
      this.link(cell, "rdf:first", item);
      this.link(cell, "rdf:rest", rest);
      rest = cell;
    }
    return rest;
  }

  names(names) {
    return this.list(names.map((n) => this.term(n)));
  }

  prop([inverse, n]) {
    if (!inverse) return this.term(n);
    const x = this.blank();
    this.typed(x, "ObjectProperty");
    this.link(x, "owl:inverseOf", this.term(n));
    return x;
  }

  restriction(p, key, filler) {
    // The `owl:Class` typing is redundant (every restriction is a class) but
    // the OWL API's strict RDF parser requires it.
    const x = this.blank();
    this.typed(x, "Restriction");
    this.typed(x, "Class");
    const prop = this.prop(p);
    this.link(x, "owl:onProperty", prop);
    this.link(x, key, filler);
    return x;
  }

  class(ce) {
    switch (ce[0]) {
      case 0:
        return this.term(ce[1]);
      case 1:
        return `${OWL}Thing`;
      case 2: {
        const x = this.blank();
        this.typed(x, "Class");
        this.link(x, "owl:unionOf", this.names(ce[1]));
        return x;
      }
      case 3:
        return this.restriction(ce[1], "owl:someValuesFrom", this.class(ce[2]));
      case 4:
        return this.restriction(ce[1], "owl:allValuesFrom", this.class(ce[2]));
      default:
        return this.restriction(ce[1], "owl:hasValue", this.term(ce[2]));
    }
  }

  axiom(ax) {
    switch (ax[0]) {
      case Kind.SubClassOf: {
        const a = this.class(ax[1]);
        this.link(a, "rdfs:subClassOf", this.class(ax[2]));
        break;
      }
      case Kind.EquivalentClasses: {
        const a = this.class(ax[1]);
        this.link(a, "owl:equivalentClass", this.class(ax[2]));
        break;
      }
      case Kind.DisjointClasses:
        if (ax[1].length === 2) {
          this.link(this.term(ax[1][0]), "owl:disjointWith", this.term(ax[1][1]));
        } else {
          const x = this.blank();
          this.typed(x, "AllDisjointClasses");
          this.link(x, "owl:members", this.names(ax[1]));
        }
        break;
      case Kind.DisjointUnion:
        this.link(this.term(ax[1]), "owl:disjointUnionOf", this.names(ax[2]));
        break;
      case Kind.SubPropertyOf:
        this.link(this.term(ax[1]), "rdfs:subPropertyOf", this.term(ax[2]));
        break;
      case Kind.InverseProperties:
        this.link(this.term(ax[1]), "owl:inverseOf", this.term(ax[2]));
        break;
      case Kind.Domain:
        this.link(this.term(ax[1]), "rdfs:domain", this.term(ax[2]));
        break;
      case Kind.Range:
        this.link(this.term(ax[1]), "rdfs:range", this.term(ax[2]));
        break;
      case Kind.Characteristic:
        this.typed(this.term(ax[2]), `${TRAIT_NAMES[ax[1]]}Property`);
        break;
      case Kind.ClassAssertion:
        this.link(this.term(ax[2]), "rdf:type", this.term(ax[1]));
        break;
      case Kind.PropertyAssertion:
        this.link(this.term(ax[2]), `sumo:${ax[1]}`, this.term(ax[3]));
        break;
      default:
        this.add(this.term(ax[1]), `rdfs:${ANN_NAMES[ax[2]]}`, {
          text: ax[3],
          lang: ax[4],
        });
    }
  }

  /** Serialize the triples so far as `rdf:Description` blocks and start new
   *  blocks for any later triples, even about the same subjects. */
  flush() {
    for (const { node, props } of this.subjects.values()) {
      this.body.push(`  <rdf:Description ${nodeAttr("about", node)}>`);
      for (const [p, o] of props) {
        if ("node" in o) {
          this.body.push(`    <${p} ${nodeAttr("resource", o.node)}/>`);
        } else {
          const lang = o.lang === null ? "" : ` xml:lang="${o.lang}"`;
          this.body.push(`    <${p}${lang}>${xmlEscape(o.text)}</${p}>`);
        }
      }
      this.body.push("  </rdf:Description>");
    }
    this.subjects.clear();
  }

  write() {
    this.flush();
    const base = xmlEscape(this.base);
    const head = [
      '<?xml version="1.0" encoding="UTF-8"?>',
      `<rdf:RDF xmlns="${base}#"`,
      `     xml:base="${base}"`,
      `     xmlns:sumo="${base}#"`,
      ...PREFIXES.map(([p, iri]) => `     xmlns:${p}="${iri}"`),
    ];
    head[head.length - 1] += ">";
    return [...head, ...this.body, "</rdf:RDF>", ""].join("\n");
  }
}

function nodeAttr(attr, n) {
  return typeof n === "string"
    ? `rdf:${attr}="${xmlEscape(n)}"`
    : `rdf:nodeID="b${n.blank}"`;
}

/** Render `o` as RDF/XML. */
export function rdfXml(o) {
  const g = new Graph(o.iri);
  g.typed(o.iri, "Ontology");
  g.add(o.iri, "rdfs:comment", { text: ONTOLOGY_COMMENT, lang: "en" });
  for (const [kind, names] of declarations(o)) {
    for (const n of names) g.typed(g.term(n), kind);
  }
  // Declarations precede every use, so a streaming or strict parser never
  // meets an untyped IRI.
  g.flush();
  for (const ax of o.sortedAxioms()) g.axiom(ax);
  return g.write();
}
