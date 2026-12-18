/**
 * KB -> {@link Ontology}: picks out the sentences with an exact OWL 2 DL
 * counterpart and enforces the OWL 2 DL global restrictions on what is
 * emitted.
 *
 * The KB is a `sigmakee/sdk` `Session`; sentences come from its
 * `rootSentences()` term trees, and class, predicate, function and ancestor
 * questions go to its `symbolKinds()` and `hasAncestor()`.
 *
 * @module
 */

import {
  Ann,
  Axiom,
  ClassExpr,
  Kind,
  Ontology,
  Prop,
  Trait,
  compare,
  compareStrings,
  needsSimple,
} from "./axioms.js";

/** SUMO's root class, equated with `owl:Thing`. */
const ROOT_SYMBOL = "Entity";
const TRANSITIVE_RELATION_CLASS = "TransitiveRelation";
/** Ancestor class of every two-place relation (and so of every one-place
 *  function, whose last place is its value). */
const BINARY_RELATION_CLASS = "BinaryRelation";
const DOC_RELATION = "documentation";
const TERM_RELATION = "termFormat";

/** Relations rendered as OWL constructs rather than object properties. */
const STRUCTURAL_RELATIONS = new Set([
  "instance",
  "subclass",
  "subrelation",
  "domain",
  "range",
  "domainSubclass",
  "rangeSubclass",
  "disjoint",
  "partition",
  "disjointDecomposition",
  "exhaustiveDecomposition",
  "inverse",
  DOC_RELATION,
  TERM_RELATION,
  "format",
]);

/** Relation classes whose instances get an OWL property characteristic.
 *  Transitivity is keyed off `TRANSITIVE_RELATION_CLASS` instead. */
const CHARACTERISTIC_CLASSES = [
  ["SymmetricRelation", Trait.Symmetric],
  ["AsymmetricRelation", Trait.Asymmetric],
  ["ReflexiveRelation", Trait.Reflexive],
  ["IrreflexiveRelation", Trait.Irreflexive],
  ["SingleValuedRelation", Trait.Functional],
  ["OneToOneFunction", Trait.InverseFunctional],
];

/** SUMO language-instance stems mapped to BCP 47 tags.  A language term is
 *  looked up after removing its `WrittenLanguage` / `Language` / `Writing`
 *  suffix; unknown languages get untagged literals. */
const LANGUAGE_TAGS = new Map([
  ["English", "en"],
  ["French", "fr"],
  ["German", "de"],
  ["Spanish", "es"],
  ["Italian", "it"],
  ["Portuguese", "pt"],
  ["Dutch", "nl"],
  ["Swedish", "sv"],
  ["Finnish", "fi"],
  ["Polish", "pl"],
  ["Czech", "cs"],
  ["Russian", "ru"],
  ["Greek", "el"],
  ["Turkish", "tr"],
  ["Arabic", "ar"],
  ["Hebrew", "he"],
  ["Hindi", "hi"],
  ["Japanese", "ja"],
  ["Korean", "ko"],
  ["Vietnamese", "vi"],
  ["Indonesian", "id"],
  ["Chinese", "zh"],
  ["ChineseTraditional", "zh-Hant"],
  ["ChineseSimplified", "zh-Hans"],
  ["ChinesePinyin", "zh-Latn-pinyin"],
]);

/**
 * `true` when `name` can be used both as an IRI fragment and as the local
 * part of an RDF/XML property element or a Functional Syntax prefixed name
 * (an ASCII XML NCName that does not end in `.`).
 */
export function isNcname(name) {
  return /^[A-Za-z_][A-Za-z0-9_.-]*$/.test(name) && !name.endsWith(".");
}

/** BCP 47 tag for a SUMO language instance, or `null` if unknown. */
export function languageTag(lang) {
  const suffix = ["WrittenLanguage", "Language", "Writing"].find((s) =>
    lang.endsWith(s),
  );
  const stem = suffix === undefined ? lang : lang.slice(0, -suffix.length);
  return LANGUAGE_TAGS.get(stem) ?? null;
}

/** Characters Rust's `char::is_whitespace` accepts (Unicode White_Space). */
const WS = "\\t\\n\\v\\f\\r \\u0085\\u00a0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000";
const TRIM = new RegExp(`^[${WS}]+|[${WS}]+$`, "g");

/**
 * Documentation text with its `&%Term` links as plain names: every `&%`
 * directly followed by an identifier character (ASCII alphanumeric or `_`)
 * is removed, as sigmakee's `parse_doc_spans` reads the markup.
 */
export function docText(text) {
  return text.replace(/&%(?=[A-Za-z0-9_])/g, "");
}

/** Annotation text of a string literal term: without its quotes, with
 *  `&%` term links as plain names, trimmed; `null` for any other term. */
export function annotationText(term) {
  if (!term || typeof term.Str !== "string") return null;
  const s = term.Str;
  const inner = s.startsWith('"') && s.length >= 2 && s.endsWith('"') ? s.slice(1, -1) : s;
  return docText(inner).replace(TRIM, "");
}

/** The index of a non-row variable term, else `null`. */
function variable(term) {
  return term && term.Var && !term.Var.row ? term.Var.index : null;
}

/** The elements of a sentence term, or `null` for any other term. */
function elements(term) {
  return term && Array.isArray(term.List) ? term.List : null;
}

function op(s) {
  const first = s.List[0];
  return first && typeof first.Op === "string" ? first.Op : null;
}

function headSymbol(s) {
  const first = s.List[0];
  return first && typeof first.Sym === "string" ? first.Sym : null;
}

function arity(s) {
  return Math.max(s.List.length - 1, 0);
}

function sub(term) {
  return elements(term) ? term : null;
}

/** Reads KIF term trees and the KB's taxonomy into an {@link Ontology}. */
class Extractor {
  /** @param {import("sigmakee/sdk").Session} kb */
  constructor(kb) {
    this.kb = kb;
    this.onto = new Ontology();
    this.kindCache = new Map();
    this.ancestorCache = new Map();
  }

  kinds(name) {
    let k = this.kindCache.get(name);
    if (k === undefined) {
      k = new Set(this.kb.symbolKinds(name));
      this.kindCache.set(name, k);
    }
    return k;
  }

  isClass(name) {
    return this.kinds(name).has("class");
  }

  isPredicate(name) {
    return this.kinds(name).has("predicate");
  }

  isFunction(name) {
    return this.kinds(name).has("function");
  }

  hasAncestor(name, ancestor) {
    const key = `${name}\u0000${ancestor}`;
    let r = this.ancestorCache.get(key);
    if (r === undefined) {
      r = this.kb.hasAncestor(name, ancestor);
      this.ancestorCache.set(key, r);
    }
    return r;
  }

  symbol(term) {
    return term && typeof term.Sym === "string" && isNcname(term.Sym) ? term.Sym : null;
  }

  individual(term) {
    return this.symbol(term);
  }

  class(term) {
    const n = this.symbol(term);
    return n !== null && this.isClass(n) ? n : null;
  }

  /** Binary predicates and unary functions are object properties. */
  isProperty(name) {
    if (STRUCTURAL_RELATIONS.has(name)) return false;
    return (
      this.hasAncestor(name, BINARY_RELATION_CLASS) &&
      (this.isPredicate(name) || this.isFunction(name))
    );
  }

  property(term) {
    const n = this.symbol(term);
    return n !== null && this.isProperty(n) ? n : null;
  }

  /** The axioms one root sentence translates to (possibly none). */
  translate(s) {
    if (op(s) !== null) {
      const r = this.rule(s);
      return r ? [r] : [];
    }
    const head = headSymbol(s);
    if (head === null) return [];
    const args = s.List.slice(1);
    const classes = () => {
      const out = [];
      for (const e of args) {
        const c = this.class(e);
        if (c === null) return null;
        out.push(c);
      }
      return out;
    };

    if (args.length === 2) {
      let ax = null;
      if (head === "instance") {
        const c = this.class(args[1]);
        const i = this.individual(args[0]);
        if (c !== null && i !== null) ax = Axiom.classAssertion(c, i);
      } else if (head === "subclass") {
        const a = this.class(args[0]);
        const b = this.class(args[1]);
        if (a !== null && b !== null) {
          ax = Axiom.subClassOf(ClassExpr.named(a), ClassExpr.named(b));
        }
      } else if (head === "subrelation") {
        const p = this.property(args[0]);
        const q = this.property(args[1]);
        if (p !== null && q !== null) ax = Axiom.subPropertyOf(p, q);
      }
      if (ax) return [ax];
    }

    if (head === "domain" && args.length === 3) {
      const ax = this.domain(args[0], args[1], args[2]);
      return ax ? [ax] : [];
    }
    if (head === "range" && args.length === 2) {
      const f = this.symbol(args[0]);
      const c = this.class(args[1]);
      if (f !== null && this.isProperty(f) && this.isFunction(f) && c !== null) {
        return [Axiom.range(f, c)];
      }
      return [];
    }
    if (head === "disjoint" && args.length === 2) {
      const cs = classes();
      if (cs === null || cs[0] === cs[1]) return [];
      return [Axiom.disjointClasses(cs.sort(compareStrings))];
    }
    if (head === "inverse" && args.length === 2) {
      const p = this.property(args[0]);
      const q = this.property(args[1]);
      return p !== null && q !== null ? [Axiom.inverseProperties(p, q)] : [];
    }
    if (
      head === "partition" ||
      head === "disjointDecomposition" ||
      head === "exhaustiveDecomposition"
    ) {
      const cs = classes();
      return cs === null ? [] : this.decomposition(head, cs);
    }
    if (head === DOC_RELATION && args.length === 3) {
      const ax = this.annotation(args[0], args[1], args[2], Ann.Comment);
      return ax ? [ax] : [];
    }
    if (head === TERM_RELATION && args.length === 3) {
      const ax = this.annotation(args[1], args[0], args[2], Ann.Label);
      return ax ? [ax] : [];
    }
    if (args.length === 2 && this.isProperty(head)) {
      const p = this.property(s.List[0]);
      const a = this.individual(args[0]);
      const b = this.individual(args[1]);
      return p !== null && a !== null && b !== null
        ? [Axiom.propertyAssertion(p, a, b)]
        : [];
    }
    return [];
  }

  /** `(domain r n C)`: argument 1 is the OWL domain, argument 2 of a
   *  binary predicate the OWL range. */
  domain(rel, n, cls) {
    const name = this.symbol(rel);
    if (name === null || !this.isProperty(name)) return null;
    const c = this.class(cls);
    if (c === null) return null;
    if (n && n.Num === "1") return Axiom.domain(name, c);
    if (n && n.Num === "2" && this.isPredicate(name)) return Axiom.range(name, c);
    return null;
  }

  /** `(partition A B ...)`, `(disjointDecomposition A B ...)` and
   *  `(exhaustiveDecomposition A B ...)`. */
  decomposition(head, classes) {
    if (classes.length < 2) return [];
    const whole = classes[0];
    const parts = [...new Set(classes.slice(1))].sort(compareStrings);
    const disjoint = head !== "exhaustiveDecomposition";
    const exhaustive = head !== "disjointDecomposition";
    if (parts.includes(whole)) return [];
    if (parts.length === 1) {
      return exhaustive
        ? [Axiom.subClassOf(ClassExpr.named(whole), ClassExpr.named(parts[0]))]
        : [];
    }
    if (disjoint && exhaustive) return [Axiom.disjointUnion(whole, parts)];
    if (disjoint) return [Axiom.disjointClasses(parts)];
    return [Axiom.subClassOf(ClassExpr.named(whole), ClassExpr.union(parts))];
  }

  annotation(subject, lang, text, prop) {
    const s = this.individual(subject);
    if (s === null) return null;
    const l = this.symbol(lang);
    if (l === null) return null;
    const t = annotationText(text);
    if (t === null || t === "") return null;
    return Axiom.annotation(s, prop, t, languageTag(l));
  }

  /** `(instance ?X C)` with `C` a class: `[x, C]`. */
  instanceOfVar(s) {
    if (headSymbol(s) !== "instance" || arity(s) !== 2) return null;
    const x = variable(s.List[1]);
    const c = this.class(s.List[2]);
    return x !== null && c !== null ? [x, c] : null;
  }

  /** `(r ?X t)` or `(r t ?X)` with `r` an object property: the property
   *  expression read from `?X`, and `t`. */
  roleAtom(s, x) {
    if (arity(s) !== 2) return null;
    const p = this.property(s.List[0]);
    if (p === null) return null;
    const [, a, b] = s.List;
    const ax = variable(a) === x;
    const bx = variable(b) === x;
    if (ax && !bx) return [Prop.named(p), b];
    if (!ax && bx) return [Prop.inverse(p), a];
    return null;
  }

  conjuncts(s) {
    if (op(s) !== "and") return [s];
    const out = [];
    for (const e of s.List.slice(1)) {
      const c = sub(e);
      if (c === null) return null;
      out.push(c);
    }
    return out;
  }

  /**
   * Recognized rule shapes, each a `SubClassOf` axiom on `A`:
   *
   * - `(=> (instance ?X A) (instance ?X B))` -> `B`
   * - `(=> (instance ?X A) (r ?X i))` -> `r value i`
   * - `(=> (instance ?X A) (exists (?Y) (and (instance ?Y B) (r ?X ?Y))))`
   *   -> `r some B`
   * - `(=> (and (instance ?X A) (r ?X ?Y)) (instance ?Y B))` -> `r only B`
   *
   * with `(r ?Y ?X)` read as the inverse of `r` throughout.
   */
  rule(s) {
    if (op(s) !== "=>" || arity(s) !== 2) return null;
    const ante = sub(s.List[1]);
    const cons = sub(s.List[2]);
    if (ante === null || cons === null) return null;

    const direct = this.instanceOfVar(ante);
    if (direct !== null) {
      const [x, a] = direct;
      const sup = this.consequent(cons, x);
      return sup === null ? null : Axiom.subClassOf(ClassExpr.named(a), sup);
    }

    const parts = this.conjuncts(ante);
    if (parts === null || parts.length !== 2) return null;
    const [c1, c2] = parts;
    const [instance, role] = this.instanceOfVar(c1) !== null ? [c1, c2] : [c2, c1];
    const iv = this.instanceOfVar(instance);
    if (iv === null) return null;
    const [x, a] = iv;
    const ra = this.roleAtom(role, x);
    if (ra === null) return null;
    const [p, yTerm] = ra;
    const y = variable(yTerm);
    if (y === null) return null;
    const cv = this.instanceOfVar(cons);
    if (cv === null) return null;
    const [y2, b] = cv;
    return y === y2
      ? Axiom.subClassOf(ClassExpr.named(a), ClassExpr.all(p, ClassExpr.named(b)))
      : null;
  }

  /** The superclass expression a consequent gives the class of `?x`. */
  consequent(cons, x) {
    const iv = this.instanceOfVar(cons);
    if (iv !== null) return iv[0] === x ? ClassExpr.named(iv[1]) : null;
    if (op(cons) !== "exists") {
      const ra = this.roleAtom(cons, x);
      if (ra === null) return null;
      const value = this.individual(ra[1]);
      return value === null ? null : ClassExpr.hasValue(ra[0], value);
    }

    const vars = elements(cons.List[1]);
    if (vars === null || vars.length !== 1) return null;
    const y = variable(vars[0]);
    if (y === null) return null;
    const body = sub(cons.List[2]);
    if (body === null) return null;
    const parts = this.conjuncts(body);
    if (parts === null) return null;
    let filler = null;
    let prop = null;
    for (const part of parts) {
      const piv = this.instanceOfVar(part);
      if (piv !== null) {
        if (piv[0] !== y || filler !== null) return null;
        filler = piv[1];
      } else {
        const ra = this.roleAtom(part, x);
        if (ra === null) return null;
        if (variable(ra[1]) !== y || prop !== null) return null;
        prop = ra[0];
      }
    }
    if (prop === null) return null;
    return ClassExpr.some(prop, filler === null ? ClassExpr.thing() : ClassExpr.named(filler));
  }

  /** Record `ax` and declare the entities it uses. */
  add(ax) {
    const o = this.onto;
    const classExpr = (ce) => {
      switch (ce[0]) {
        case 0:
          o.classes.add(ce[1]);
          break;
        case 1:
          break;
        case 2:
          for (const n of ce[1]) o.classes.add(n);
          break;
        case 3:
        case 4:
          o.properties.add(ce[1][1]);
          classExpr(ce[2]);
          break;
        case 5:
          o.properties.add(ce[1][1]);
          o.individuals.add(ce[2]);
          break;
      }
    };
    switch (ax[0]) {
      case Kind.SubClassOf:
      case Kind.EquivalentClasses:
        classExpr(ax[1]);
        classExpr(ax[2]);
        break;
      case Kind.DisjointClasses:
        for (const c of ax[1]) o.classes.add(c);
        break;
      case Kind.DisjointUnion:
        o.classes.add(ax[1]);
        for (const c of ax[2]) o.classes.add(c);
        break;
      case Kind.SubPropertyOf:
      case Kind.InverseProperties:
        o.properties.add(ax[1]);
        o.properties.add(ax[2]);
        break;
      case Kind.Domain:
      case Kind.Range:
        o.properties.add(ax[1]);
        o.classes.add(ax[2]);
        break;
      case Kind.Characteristic:
        o.properties.add(ax[2]);
        break;
      case Kind.ClassAssertion:
        o.classes.add(ax[1]);
        o.individuals.add(ax[2]);
        if (this.isProperty(ax[2])) o.properties.add(ax[2]);
        break;
      case Kind.PropertyAssertion:
        o.properties.add(ax[1]);
        o.individuals.add(ax[2]);
        o.individuals.add(ax[3]);
        break;
      case Kind.Annotation:
        break;
    }
    o.insert(ax);
  }

  /** Add the characteristics of every declared property, plus
   *  `Entity == owl:Thing`, returning how many characteristics OWL 2 DL
   *  forced us to drop. */
  addCharacteristics() {
    const o = this.onto;
    if (o.classes.has(ROOT_SYMBOL)) {
      this.add(Axiom.equivalentClasses(ClassExpr.named(ROOT_SYMBOL), ClassExpr.thing()));
    }

    // A relation's characteristics come from the classes it is an instance
    // of; asking about the relation itself would also climb `subrelation`
    // edges, which do not inherit them.
    const instanceOf = new Map();
    for (const ax of o.axioms.values()) {
      if (ax[0] === Kind.ClassAssertion && o.properties.has(ax[2])) {
        if (!instanceOf.has(ax[2])) instanceOf.set(ax[2], []);
        instanceOf.get(ax[2]).push(ax[1]);
      }
    }
    const isA = (p, cls) => (instanceOf.get(p) ?? []).some((c) => this.hasAncestor(c, cls));

    let traits = [];
    for (const p of o.properties) {
      if (isA(p, TRANSITIVE_RELATION_CLASS)) traits.push([Trait.Transitive, p]);
      if (this.isFunction(p)) traits.push([Trait.Functional, p]);
      for (const [cls, t] of CHARACTERISTIC_CLASSES) {
        if (isA(p, cls)) traits.push([t, p]);
      }
    }
    traits.sort(compare);
    traits = traits.filter((t, i) => i === 0 || compare(t, traits[i - 1]) !== 0);

    const nonSimple = nonSimpleProperties(o.axioms.values(), traits);
    const constrained = new Set();
    for (const ax of o.axioms.values()) {
      if ((ax[0] === Kind.Domain || ax[0] === Kind.Range) && ax[2] !== ROOT_SYMBOL) {
        constrained.add(ax[1]);
      }
    }

    let dropped = 0;
    const kept = [];
    for (const [t, p] of traits) {
      // Global reflexivity on a property with a domain or range would force
      // every individual into that class.
      const forbidden =
        (needsSimple(t) && nonSimple.has(p)) ||
        (t === Trait.Reflexive && constrained.has(p));
      if (forbidden) dropped++;
      else kept.push(Axiom.characteristic(t, p));
    }
    for (const ax of kept) this.add(ax);
    return dropped;
  }
}

/**
 * The properties OWL 2 DL counts as non-simple: transitive ones and every
 * property with a non-simple sub-property, following sub-property, inverse,
 * and symmetry edges over both a property and its inverse.
 */
function nonSimpleProperties(axioms, traits) {
  const node = (p, inv) => `${inv ? 1 : 0}${p}`;
  const supers = new Map();
  const edge = (a, b) => {
    if (!supers.has(a)) supers.set(a, []);
    supers.get(a).push(b);
  };
  for (const ax of axioms) {
    if (ax[0] === Kind.SubPropertyOf) {
      edge(node(ax[1], false), node(ax[2], false));
      edge(node(ax[1], true), node(ax[2], true));
    } else if (ax[0] === Kind.InverseProperties) {
      const [, p, q] = ax;
      for (const [a, b] of [
        [node(p, false), node(q, true)],
        [node(q, false), node(p, true)],
      ]) {
        edge(a, b);
        edge(b, a);
      }
    }
  }
  for (const [t, p] of traits) {
    if (t === Trait.Symmetric) {
      edge(node(p, false), node(p, true));
      edge(node(p, true), node(p, false));
    }
  }

  const seen = new Set();
  const queue = traits
    .filter(([t]) => t === Trait.Transitive)
    .flatMap(([, p]) => [node(p, false), node(p, true)]);
  while (queue.length > 0) {
    const n = queue.shift();
    if (seen.has(n)) continue;
    seen.add(n);
    for (const next of supers.get(n) ?? []) queue.push(next);
  }
  return new Set([...seen].map((n) => n.slice(1)));
}

/**
 * @typedef {object} OwlStats
 * @property {number} sentences Root sentences examined.
 * @property {number} translated Sentences that produced at least one axiom.
 * @property {number} rules Of `translated`, the `=>` rules mapped to class axioms.
 * @property {number} skipped Sentences with no OWL 2 DL counterpart.
 * @property {number} characteristicsDropped Property characteristics dropped
 *   because OWL 2 DL forbids them on non-simple properties, or because a
 *   global reflexivity axiom would contradict a domain.
 * @property {number} classes Declared classes.
 * @property {number} objectProperties Declared object properties.
 * @property {number} individuals Declared named individuals.
 * @property {number} axioms Logical and annotation axioms, excluding declarations.
 */

/**
 * Extract the OWL-expressible fragment of every root sentence loaded in `kb`.
 *
 * @param {import("sigmakee/sdk").Session} kb
 * @param {string} iri the ontology IRI
 * @returns {{ onto: Ontology, stats: OwlStats }}
 */
export function build(kb, iri) {
  const roots = kb.rootSentences();
  const ex = new Extractor(kb);
  const stats = {
    sentences: roots.length,
    translated: 0,
    rules: 0,
    skipped: 0,
    characteristicsDropped: 0,
    classes: 0,
    objectProperties: 0,
    individuals: 0,
    axioms: 0,
  };
  for (const s of roots) {
    const axioms = elements(s) ? ex.translate(s) : [];
    if (axioms.length === 0) {
      stats.skipped++;
      continue;
    }
    stats.translated++;
    if (op(s) === "=>") stats.rules++;
    for (const ax of axioms) ex.add(ax);
  }
  stats.characteristicsDropped = ex.addCharacteristics();

  const onto = ex.onto;
  onto.iri = iri;
  stats.classes = onto.classes.size;
  stats.objectProperties = onto.properties.size;
  stats.individuals = onto.individuals.size;
  stats.axioms = onto.axioms.size;
  return { onto, stats };
}
