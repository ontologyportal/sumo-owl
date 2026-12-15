# SUMO in OWL 2 DL

OWL translations of the [Suggested Upper Merged Ontology (SUMO)](https://www.ontologyportal.org).
SUMO is written in SUO-KIF, a first-order (and partly higher-order) logic.  OWL 2 DL is a
decidable description logic, so it can express only part of SUMO.  These files contain
that part, and nothing that SUMO does not say.  **The SUO-KIF source in
[ontologyportal/sumo](https://github.com/ontologyportal/sumo) is authoritative**; use these
files when you need SUMO's taxonomy, relations and definitions in OWL tooling (Protege,
OWL reasoners, RDF stores), and the SUO-KIF with a first-order prover for the rest.

## Files

| file | source | classes | object properties | individuals | axioms |
|---|---|---:|---:|---:|---:|
| `Merge.owl` | `Merge.kif` (the upper ontology) | 722 | 310 | 641 | 4,503 |
| `Merge-Mid.owl` | `Merge.kif` + `Mid-level-ontology.kif` | 2,506 | 599 | 1,610 | 12,181 |
| `SUMO.owl` | Merge, Mid-level and 54 domain ontologies (56 files) | 8,186 | 1,405 | 19,365 | 109,244 |

- `.owl` files are RDF/XML; each has a `.ofn` twin in OWL 2 Functional-Style Syntax with
  the same axioms.
- Translated from [ontologyportal/sumo@12426cd7](https://github.com/ontologyportal/sumo/commit/12426cd7).
  `SUMO.owl` covers the constituents of the standard `SUMO` knowledge base in Sigma's
  `config.xml`.
- `SHA256SUMS` lists the files' checksums.

### Names

Each file is its own ontology (`http://www.ontologyportal.org/Merge.owl`,
`.../Merge-Mid.owl`, `.../SUMO.owl`), but every SUMO term has the same IRI in all of
them: `http://www.ontologyportal.org/SUMO.owl#` followed by the SUMO name, e.g.
`http://www.ontologyportal.org/SUMO.owl#Animal`.  The smaller files are therefore
subsets of the larger ones term for term, and data annotated against one works with the
others.

## How SUMO is translated

The translation is done by `sumo translate --owl` in
[sigma-rs](https://github.com/ontologyportal/sigma-rs) (module `crates/core/src/trans/owl/`).
Each SUO-KIF sentence is translated only if it has an exact OWL 2 DL counterpart; all
others are skipped and counted.  Nothing is approximated: every OWL axiom is entailed
by the SUO-KIF it came from.

### Entities

- **Classes:** every SUMO term that is a class (`Class` or a subclass of it, by SUMO's
  own taxonomy).
- **Object properties:** binary predicates, and unary functions (as functional
  properties).  SUMO's structural relations (`instance`, `subclass`, `subrelation`,
  `domain`, `range`, `disjoint`, `partition`, `documentation`, ...) are not properties;
  they become the OWL constructs below.
- **Individuals:** everything else that appears as an argument of a translated fact.
- Terms used both as a class and as an individual (e.g. a relation that is also an
  instance of `TransitiveRelation`) use OWL 2 punning.
- `Entity`, SUMO's root, is declared equivalent to `owl:Thing`.

### Axioms

| SUO-KIF | OWL 2 |
|---|---|
| `(subclass A B)` | `SubClassOf(A B)` |
| `(instance i A)` | `ClassAssertion(A i)` |
| `(subrelation r s)` | `SubObjectPropertyOf(r s)` |
| `(inverse r s)` | `InverseObjectProperties(r s)` |
| `(domain r 1 A)` | `ObjectPropertyDomain(r A)` |
| `(domain r 2 A)`, `r` binary | `ObjectPropertyRange(r A)` |
| `(range f A)`, `f` unary | `ObjectPropertyRange(f A)` |
| `(disjoint A B)` | `DisjointClasses(A B)` |
| `(partition A B C ...)` | `DisjointUnion(A B C ...)` |
| `(exhaustiveDecomposition A B C ...)` | `SubClassOf(A ObjectUnionOf(B C ...))` |
| `(disjointDecomposition A B C ...)` | `DisjointClasses(B C ...)` |
| `(r a b)`, `r` an object property | `ObjectPropertyAssertion(r a b)` |
| `(documentation t Lang "...")` | `rdfs:comment` on `t` with a language tag |
| `(termFormat Lang t "...")` | `rdfs:label` on `t` with a language tag |

Rules are translated when they have one of these shapes (and the same with `(r ?Y ?X)`,
read as the inverse of `r`):

| SUO-KIF | OWL 2 |
|---|---|
| `(=> (instance ?X A) (instance ?X B))` | `SubClassOf(A B)` |
| `(=> (instance ?X A) (r ?X i))` | `SubClassOf(A ObjectHasValue(r i))` |
| `(=> (instance ?X A) (exists (?Y) (and (instance ?Y B) (r ?X ?Y))))` | `SubClassOf(A ObjectSomeValuesFrom(r B))` |
| `(=> (and (instance ?X A) (r ?X ?Y)) (instance ?Y B))` | `SubClassOf(A ObjectAllValuesFrom(r B))` |

Property characteristics come from the relation classes a relation is an instance of:
`TransitiveRelation`, `SymmetricRelation`, `AsymmetricRelation`, `ReflexiveRelation`,
`IrreflexiveRelation`, `SingleValuedRelation` (functional) and `OneToOneFunction`
(inverse functional).  They are read from each relation's own `instance` statements,
not inherited through `subrelation`, which SUMO does not intend to propagate them.

Language tags map SUMO language instances (`EnglishLanguage`, `FrenchLanguage`,
`ChineseTraditionalLanguage`, ...) to BCP 47 tags (`en`, `fr`, `zh-Hant`, ...).  The
`&%` term-link markup is removed from annotation text.

### What is left out

- Relations of arity 3 or more, functions of arity 2 or more, and every sentence that
  uses them.
- Numbers, strings and arithmetic as arguments of facts (OWL data properties are not
  used).
- Rules of any other shape: rules with several variables beyond the patterns above,
  negation, disjunction in a premise, higher-order statements (`holdsDuring`,
  `modalAttribute`, `believes`, ...) and quantification over relations.
- Terms whose names are not valid XML names.

About 74% of SUMO's sentences (108,626 of 147,075) are translated.

### Keeping the result OWL 2 DL

OWL 2 DL forbids some combinations that SUO-KIF allows.  The translator enforces the
OWL 2 DL global restrictions instead of emitting an ontology reasoners must reject:

- A property that is transitive, or has a transitive sub-property (following
  sub-property, inverse and symmetry links), is *non-simple*.  Non-simple properties
  cannot be functional, inverse functional, asymmetric or irreflexive, so those
  characteristics are dropped on them (67 in `SUMO.owl`).
- A reflexive property with a domain or range would force every individual into that
  class, so global reflexivity is dropped on such properties.
- Self-referential or malformed decompositions (a class partitioned into itself) are
  skipped.

## Consistency

Translating SUMO to OWL and running HermiT on it found contradictions in SUMO itself:
rules that used relations outside their declared argument types, and class axioms that
made 189 classes unsatisfiable (for example, three upper-level rules together meant that
no organization could be a cognitive agent).  Each was
traced to a contradiction that SUMO's own first-order axioms entail, and fixed in the
SUO-KIF source in
[ontologyportal/sumo@12426cd7](https://github.com/ontologyportal/sumo/commit/12426cd7).
Among the changes:

- An investment and a financial account are kinds of `Agreement`; an investment is backed
  by a physical asset.
- Stock indices are functions from a collection of stocks to a number, one per index,
  replacing the `benchmark` relation.
- Side effects are the ternary `sideEffectState` and `sideEffectProcess`, which take the
  kind of `Organism` as an argument, since the same medicine affects different organisms
  differently.
- Only cognitive `Animal`s must have an emotional state, so organizations can be
  cognitive agents.
- `CommercialFarm` is a `Farm` run by a `Business`.

## Validation

Each file was checked with the OWL API 4.5.9 and HermiT 1.4.3 jars that Protege 5.5.0
ships.  All three pass every check:

| check | Merge | Merge-Mid | SUMO |
|---|---|---|---|
| Functional Syntax loads in strict mode | yes | yes | yes |
| RDF/XML loads, 0 unparsed triples, 0 guessed declarations | yes | yes | yes |
| RDF/XML and Functional Syntax have identical axiom sets | yes | yes | yes |
| OWL 2 DL profile violations | 0 | 0 | 0 |
| HermiT: consistent | yes | yes | yes |
| HermiT: unsatisfiable classes | 0 | 0 | 0 |
| HermiT: multi-typed individuals with incompatible types | 0 of 312 | 0 of 420 | 0 of 748 |
| opens in Protege 5.5.0 | yes | yes | yes |

- Unsatisfiable classes were checked two ways: by full HermiT classification (Merge,
  Merge-Mid), and by giving every named class a fresh individual and checking the whole
  ontology stays consistent (all three).  The second shows no class is unsatisfiable
  and takes minutes; full classification of `SUMO.owl` with its 19,365 individuals takes
  hours.
- `SUMO.owl` opens in Protege's default 500 MB, but running HermiT on it from Protege
  needs more memory: raise `-Xmx` in Protege's `run.sh` (or `Protege.l4j.ini` on
  Windows) to a few GB.

### Running the checks

The programs in `checks/` reproduce the table above.  They need a JDK and a Protege 5.5
install, whose OWL API and HermiT jars they use:

```bash
PROTEGE_HOME=~/Programs/Protege-5.5.0 checks/run-checks.sh Merge Merge-Mid SUMO
```

Set `NO_CLASSIFY=1` to skip full classification, which dominates the run time.

## Regenerating

Build [sigma-rs](https://github.com/ontologyportal/sigma-rs) (the OWL exporter is
[ontologyportal/sigma-rs#288](https://github.com/ontologyportal/sigma-rs/pull/288) until it
is merged) and, from a clone of [ontologyportal/sumo](https://github.com/ontologyportal/sumo):

```bash
sumo --no-db -f Merge.kif translate --owl > Merge.owl
sumo --no-db -f Merge.kif -f Mid-level-ontology.kif translate --owl=functional > Merge-Mid.ofn
```

`--owl` writes RDF/XML, `--owl=functional` Functional-Style Syntax; with `-v`, the number
of sentences translated and skipped is logged.  For the full SUMO, pass every constituent
of the `SUMO` knowledge base in `config.xml` with `-f`, or use `-c` to load them from
`config.xml` directly.  The exporter writes `http://www.ontologyportal.org/SUMO.owl` as the
ontology IRI; the published `Merge.owl` and `Merge-Mid.owl` have their ontology IRI and
description changed to name the subset they contain.

## License

SUMO is copyright Articulate Software and others, and released under the GNU General Public
License; see [ontologyportal/sumo](https://github.com/ontologyportal/sumo).  These
translations are derived from it under the same terms.  Users consent to credit SUMO in
any writings, briefings, publications, presentations, or other representations of
software or work that uses it.
