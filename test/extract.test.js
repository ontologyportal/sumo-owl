import assert from "node:assert/strict";
import { test } from "node:test";

import { Ann, Axiom, ClassExpr, Kind, Prop, Trait } from "../src/axioms.js";
import { annotationText, build, docText, isNcname, languageTag } from "../src/extract.js";
import { DEFAULT_ONTOLOGY_IRI } from "../src/index.js";
import { session } from "./helpers.js";

const BASE = `
  (subclass Relation Entity)
  (subclass BinaryRelation Relation)
  (subclass Predicate Relation)
  (subclass BinaryPredicate Predicate)
  (subclass BinaryPredicate BinaryRelation)
  (subclass Function Relation)
  (subclass UnaryFunction Function)
  (subclass UnaryFunction BinaryRelation)
  (subclass TransitiveRelation BinaryRelation)
  (subclass SymmetricRelation BinaryRelation)
  (subclass IrreflexiveRelation BinaryRelation)
  (subclass AsymmetricRelation IrreflexiveRelation)
  (subclass ReflexiveRelation BinaryRelation)
  (subclass SingleValuedRelation Relation)
  (instance instance BinaryPredicate)
  (instance subclass BinaryPredicate)
  (instance domain TernaryPredicate)
  (subclass Object Entity)
  (subclass Process Entity)
  (subclass Animal Object)
  (subclass Human Animal)
  (subclass Organ Object)
`;

async function owl(kif) {
  return build(await session(BASE + kif), DEFAULT_ONTOLOGY_IRI);
}

const named = ClassExpr.named;

test("taxonomy and instances", async () => {
  const { onto: o } = await owl("(instance Fido Animal)");
  assert.ok(o.has(Axiom.subClassOf(named("Human"), named("Animal"))));
  assert.ok(o.has(Axiom.classAssertion("Animal", "Fido")));
  assert.ok(o.has(Axiom.equivalentClasses(named("Entity"), ClassExpr.thing())));
  assert.ok(o.individuals.has("Fido"));
  assert.ok(o.classes.has("Animal"));
});

test("properties, domain, range and facts", async () => {
  const { onto: o } = await owl(`(instance part BinaryPredicate)
    (instance part TransitiveRelation)
    (instance part ReflexiveRelation)
    (domain part 1 Object)
    (domain part 2 Object)
    (instance properPart BinaryPredicate)
    (instance properPart AsymmetricRelation)
    (subrelation properPart part)
    (instance Heart1 Organ)
    (instance Bob Human)
    (part Heart1 Bob)`);
  assert.ok(o.properties.has("part"));
  assert.ok(o.has(Axiom.domain("part", "Object")));
  assert.ok(o.has(Axiom.range("part", "Object")));
  assert.ok(o.has(Axiom.subPropertyOf("properPart", "part")));
  assert.ok(o.has(Axiom.characteristic(Trait.Transitive, "part")));
  assert.ok(o.has(Axiom.propertyAssertion("part", "Heart1", "Bob")));
  // Global reflexivity would contradict the domain.
  assert.ok(!o.has(Axiom.characteristic(Trait.Reflexive, "part")));
  // properPart is simple (no transitive sub-property), so it keeps its asymmetry.
  assert.ok(o.has(Axiom.characteristic(Trait.Asymmetric, "properPart")));
  assert.ok(!o.properties.has("instance"));
  assert.ok(!o.properties.has("domain"));
});

test("non-simple properties lose simple-only characteristics", async () => {
  const { onto: o, stats } = await owl(`(instance before BinaryPredicate)
    (instance before TransitiveRelation)
    (instance before IrreflexiveRelation)
    (instance after BinaryPredicate)
    (instance after IrreflexiveRelation)
    (inverse after before)
    (instance near BinaryPredicate)
    (instance near IrreflexiveRelation)`);
  assert.ok(o.has(Axiom.characteristic(Trait.Transitive, "before")));
  assert.ok(!o.has(Axiom.characteristic(Trait.Irreflexive, "before")));
  // `after` is the inverse of a transitive property, so non-simple too.
  assert.ok(!o.has(Axiom.characteristic(Trait.Irreflexive, "after")));
  assert.ok(o.has(Axiom.characteristic(Trait.Irreflexive, "near")));
  assert.equal(stats.characteristicsDropped, 2);
});

test("unary functions are functional properties", async () => {
  const { onto: o } = await owl(`(instance MotherFn UnaryFunction)
    (domain MotherFn 1 Animal)
    (range MotherFn Animal)`);
  assert.ok(o.has(Axiom.domain("MotherFn", "Animal")));
  assert.ok(o.has(Axiom.range("MotherFn", "Animal")));
  assert.ok(o.has(Axiom.characteristic(Trait.Functional, "MotherFn")));
});

test("decompositions", async () => {
  const { onto: o } = await owl(`(partition Animal Vertebrate Invertebrate)
    (disjointDecomposition Object Animal Organ)
    (exhaustiveDecomposition Process Motion Change)
    (disjoint Animal Process)
    (partition Animal Animal Organ)`);
  assert.ok(o.has(Axiom.disjointUnion("Animal", ["Invertebrate", "Vertebrate"])));
  assert.ok(o.has(Axiom.disjointClasses(["Animal", "Organ"])));
  assert.ok(o.has(Axiom.subClassOf(named("Process"), ClassExpr.union(["Change", "Motion"]))));
  assert.ok(o.has(Axiom.disjointClasses(["Animal", "Process"])));
  // A class partitioned into itself is malformed and skipped.
  for (const ax of o.axioms.values()) {
    assert.ok(!(ax[0] === Kind.DisjointUnion && ax[2].includes(ax[1])));
  }
});

test("annotations", async () => {
  const { onto: o } = await owl(`(documentation Animal EnglishLanguage "An &%Object that lives.")
    (termFormat ChineseTraditionalLanguage Animal "dong wu")
    (termFormat KlingonLanguage Animal "tlhIngan")`);
  assert.ok(o.has(Axiom.annotation("Animal", Ann.Comment, "An Object that lives.", "en")));
  assert.ok(o.has(Axiom.annotation("Animal", Ann.Label, "dong wu", "zh-Hant")));
  assert.ok(o.has(Axiom.annotation("Animal", Ann.Label, "tlhIngan", null)));
});

test("rules become class restrictions", async () => {
  const { onto: o, stats } = await owl(`(instance part BinaryPredicate)
    (instance located BinaryPredicate)
    (instance Earth Object)
    (=> (instance ?X Animal)
        (exists (?Y) (and (instance ?Y Organ) (part ?Y ?X))))
    (=> (and (instance ?X Human) (part ?Y ?X)) (instance ?Y Object))
    (=> (instance ?X Human) (located ?X Earth))
    (=> (instance ?X Human) (instance ?X Object))
    (=> (instance ?X Human) (exists (?Y) (located ?X ?Y)))`);
  const partInv = Prop.inverse("part");
  assert.ok(o.has(Axiom.subClassOf(named("Animal"), ClassExpr.some(partInv, named("Organ")))));
  assert.ok(o.has(Axiom.subClassOf(named("Human"), ClassExpr.all(partInv, named("Object")))));
  assert.ok(
    o.has(Axiom.subClassOf(named("Human"), ClassExpr.hasValue(Prop.named("located"), "Earth"))),
  );
  assert.ok(o.has(Axiom.subClassOf(named("Human"), named("Object"))));
  assert.ok(
    o.has(
      Axiom.subClassOf(named("Human"), ClassExpr.some(Prop.named("located"), ClassExpr.thing())),
    ),
  );
  assert.equal(stats.rules, 5);
});

test("a rebound variable is a different variable", async () => {
  const { onto: o, stats } = await owl(`(instance part BinaryPredicate)
    (=> (instance ?X Animal) (exists (?X) (and (instance ?X Organ) (part ?X ?X))))`);
  assert.equal(stats.rules, 0);
  for (const ax of o.axioms.values()) assert.notDeepEqual(ax[2]?.[0], 3);
});

test("untranslatable sentences are skipped", async () => {
  const { onto: o, stats } = await owl(`(instance part BinaryPredicate)
    (=> (and (instance ?X Animal) (part ?X ?Y) (part ?Y ?Z)) (instance ?Z Object))
    (=> (instance ?X Animal) (exists (?Y ?Z) (part ?Y ?Z)))
    (part ?X Earth)
    (instance between TernaryPredicate)
    (between A B C)
    (part "text" Earth)
    (=> (instance ?X Animal) (part ?X ?X))`);
  for (const ax of o.axioms.values()) {
    assert.ok(!(ax[0] === Kind.SubClassOf && ax[2][0] >= 3));
    assert.notEqual(ax[0], Kind.PropertyAssertion);
  }
  assert.ok(!o.properties.has("between"));
  assert.equal(stats.skipped, 6);
  assert.equal(stats.rules, 0);
});

test("an empty KB yields an empty ontology", async () => {
  const { onto: o, stats } = build(await session(""), "http://example.org/x");
  assert.equal(o.axioms.size, 0);
  assert.deepEqual(stats, {
    sentences: 0,
    translated: 0,
    rules: 0,
    skipped: 0,
    characteristicsDropped: 0,
    classes: 0,
    objectProperties: 0,
    individuals: 0,
    axioms: 0,
  });
});

test("language tags and names", () => {
  assert.equal(languageTag("EnglishLanguage"), "en");
  assert.equal(languageTag("EnglishWrittenLanguage"), "en");
  assert.equal(languageTag("ChineseSimplifiedWriting"), "zh-Hans");
  assert.equal(languageTag("Elvish"), null);
  assert.ok(isNcname("part-of_2.x"));
  assert.ok(!isNcname("2part"));
  assert.ok(!isNcname("a/b"));
  assert.ok(!isNcname(""));
  assert.ok(!isNcname("Inc."));
});

test("annotation text", () => {
  assert.equal(docText("see &%Animal and &%Plant_Tissue."), "see Animal and Plant_Tissue.");
  assert.equal(docText("&%dog's tail"), "dog's tail");
  assert.equal(docText("&% bare &%"), "&% bare &%");
  assert.equal(annotationText({ Str: '"  a &%B \u0085"' }), "a B");
  assert.equal(annotationText({ Str: '"\ufeffx"' }), "\ufeffx");
  assert.equal(annotationText({ Str: '"' }), '"');
  assert.equal(annotationText({ Str: '""' }), "");
  assert.equal(annotationText({ Sym: "A" }), null);
});
