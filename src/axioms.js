/**
 * The OWL axiom IR shared by the extractor and the renderers.
 *
 * Class expressions, property expressions and axioms are tagged arrays whose
 * first element is the variant's index, so {@link compare} orders them
 * variant first and then field by field.  Output follows that order.
 *
 * @module
 */

/** Object property expressions: `[0, name]` or `[1, name]` (inverse). */
export const Prop = {
  named: (n) => [0, n],
  inverse: (n) => [1, n],
};

/** Class expressions. */
export const ClassExpr = {
  named: (n) => [0, n],
  thing: () => [1],
  union: (names) => [2, names],
  some: (p, filler) => [3, p, filler],
  all: (p, filler) => [4, p, filler],
  hasValue: (p, individual) => [5, p, individual],
};

/** Object property characteristics, in output order. */
export const Trait = {
  Functional: 0,
  InverseFunctional: 1,
  Transitive: 2,
  Symmetric: 3,
  Asymmetric: 4,
  Reflexive: 5,
  Irreflexive: 6,
};

/** OWL names of the {@link Trait} values, by index. */
export const TRAIT_NAMES = [
  "Functional",
  "InverseFunctional",
  "Transitive",
  "Symmetric",
  "Asymmetric",
  "Reflexive",
  "Irreflexive",
];

/** OWL 2 DL allows these characteristics only on simple properties. */
export function needsSimple(t) {
  return (
    t === Trait.Functional ||
    t === Trait.InverseFunctional ||
    t === Trait.Asymmetric ||
    t === Trait.Irreflexive
  );
}

/** RDFS annotation properties: `rdfs:label` and `rdfs:comment`. */
export const Ann = { Label: 0, Comment: 1 };

/** Local names of the {@link Ann} values, by index. */
export const ANN_NAMES = ["label", "comment"];

/** Axiom variant indices. */
export const Kind = {
  SubClassOf: 0,
  EquivalentClasses: 1,
  DisjointClasses: 2,
  DisjointUnion: 3,
  SubPropertyOf: 4,
  InverseProperties: 5,
  Domain: 6,
  Range: 7,
  Characteristic: 8,
  ClassAssertion: 9,
  PropertyAssertion: 10,
  Annotation: 11,
};

/** Axiom constructors over SUMO term names. */
export const Axiom = {
  subClassOf: (a, b) => [Kind.SubClassOf, a, b],
  equivalentClasses: (a, b) => [Kind.EquivalentClasses, a, b],
  disjointClasses: (names) => [Kind.DisjointClasses, names],
  disjointUnion: (c, names) => [Kind.DisjointUnion, c, names],
  subPropertyOf: (p, q) => [Kind.SubPropertyOf, p, q],
  inverseProperties: (p, q) => [Kind.InverseProperties, p, q],
  domain: (p, c) => [Kind.Domain, p, c],
  range: (p, c) => [Kind.Range, p, c],
  characteristic: (t, p) => [Kind.Characteristic, t, p],
  classAssertion: (c, i) => [Kind.ClassAssertion, c, i],
  propertyAssertion: (p, a, b) => [Kind.PropertyAssertion, p, a, b],
  /** `lang` is a BCP 47 tag or `null`. */
  annotation: (subject, prop, text, lang) => [
    Kind.Annotation,
    subject,
    prop,
    text,
    lang,
  ],
};

/**
 * Compare two strings by Unicode code point (the order of their UTF-8
 * bytes), not by UTF-16 code unit as `<` does.
 */
export function compareStrings(a, b) {
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) {
    let x = a.charCodeAt(i);
    let y = b.charCodeAt(i);
    if (x === y) continue;
    // Surrogates (U+D800-U+DFFF) encode code points above U+FFFF, so they
    // sort after U+E000-U+FFFF.
    if (x >= 0xd800) x += x <= 0xdfff ? 0x2000 : -0x800;
    if (y >= 0xd800) y += y <= 0xdfff ? 0x2000 : -0x800;
    return x - y;
  }
  return a.length - b.length;
}

/** Total order on IR values: `null` first, then numbers, strings and arrays. */
export function compare(a, b) {
  if (a === b) return 0;
  if (a === null) return -1;
  if (b === null) return 1;
  if (typeof a === "number") return a - b;
  if (typeof a === "string") return compareStrings(a, b);
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) {
    const c = compare(a[i], b[i]);
    if (c !== 0) return c;
  }
  return a.length - b.length;
}

/** The OWL ontology extracted from a KB, ready to render. */
export class Ontology {
  constructor(iri = "") {
    this.iri = iri;
    this.classes = new Set();
    this.properties = new Set();
    this.individuals = new Set();
    /** @type {Map<string, Array>} axioms keyed by their JSON form */
    this.axioms = new Map();
  }

  /** Insert `ax` unless an equal axiom is already present. */
  insert(ax) {
    const key = JSON.stringify(ax);
    if (!this.axioms.has(key)) this.axioms.set(key, ax);
  }

  /** Whether an axiom equal to `ax` is present. */
  has(ax) {
    return this.axioms.has(JSON.stringify(ax));
  }

  /** The axioms in output order. */
  sortedAxioms() {
    return [...this.axioms.values()].sort(compare);
  }
}

/** The members of `set` in output order. */
export function sorted(set) {
  return [...set].sort(compareStrings);
}
