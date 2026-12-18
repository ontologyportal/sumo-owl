import assert from "node:assert/strict";
import { test } from "node:test";

import { Ann, Axiom, ClassExpr, Ontology, Prop, Trait, compare } from "../src/axioms.js";
import { functional, rdfXml } from "../src/render.js";

function sample() {
  const o = new Ontology("http://example.org/t.owl");
  for (const c of ["A", "B", "C"]) o.classes.add(c);
  o.properties.add("p");
  o.individuals.add("i");
  for (const ax of [
    Axiom.subClassOf(ClassExpr.named("A"), ClassExpr.some(Prop.inverse("p"), ClassExpr.named("B"))),
    Axiom.disjointClasses(["A", "B", "C"]),
    Axiom.characteristic(Trait.Transitive, "p"),
    Axiom.propertyAssertion("p", "i", "i"),
    Axiom.annotation("A", Ann.Comment, 'x < "y" & z\u0001', "en"),
  ]) {
    o.insert(ax);
  }
  return o;
}

test("functional syntax", () => {
  const text = functional(sample());
  assert.ok(text.startsWith("Prefix(:=<http://example.org/t.owl#>)"));
  assert.ok(text.includes("Declaration(Class(:A))"));
  assert.ok(text.includes("SubClassOf(:A ObjectSomeValuesFrom(ObjectInverseOf(:p) :B))"));
  assert.ok(text.includes("DisjointClasses(:A :B :C)"));
  assert.ok(text.includes("TransitiveObjectProperty(:p)"));
  assert.ok(text.includes("ObjectPropertyAssertion(:p :i :i)"));
  assert.ok(text.includes('AnnotationAssertion(rdfs:comment :A "x < \\"y\\" & z"@en)'));
  assert.ok(text.trimEnd().endsWith(")"));
});

test("RDF/XML mapping", () => {
  const text = rdfXml(sample());
  const a = 'rdf:about="http://example.org/t.owl#A"';
  assert.ok(text.includes(`<rdf:Description ${a}>`));
  assert.ok(text.includes('<rdf:type rdf:resource="http://www.w3.org/2002/07/owl#Restriction"/>'));
  assert.ok(text.includes('<owl:inverseOf rdf:resource="http://example.org/t.owl#p"/>'));
  assert.ok(
    text.includes('<rdf:type rdf:resource="http://www.w3.org/2002/07/owl#AllDisjointClasses"/>'),
  );
  assert.ok(
    text.includes('<rdf:rest rdf:resource="http://www.w3.org/1999/02/22-rdf-syntax-ns#nil"/>'),
  );
  assert.ok(text.includes('<sumo:p rdf:resource="http://example.org/t.owl#i"/>'));
  assert.ok(
    text.includes('<rdfs:comment xml:lang="en">x &lt; &quot;y&quot; &amp; z</rdfs:comment>'),
  );
  assert.ok(text.trimEnd().endsWith("</rdf:RDF>"));
  // Every declaration is written before the first axiom triple.
  assert.ok(text.lastIndexOf("owl#NamedIndividual") < text.indexOf("rdfs:subClassOf"));
  assert.equal(text.split(`<rdf:Description ${a}>`).length - 1, 2);
});

test("an empty ontology is well formed", () => {
  const o = new Ontology("http://example.org/e");
  assert.ok(functional(o).includes("Ontology(<http://example.org/e>"));
  const xml = rdfXml(o);
  assert.ok(xml.includes("http://www.w3.org/2002/07/owl#Ontology"));
  assert.ok(!xml.includes('owl#Class"'));
});

test("axioms sort by variant, then field by field, strings by code point", () => {
  const axioms = [
    Axiom.annotation("A", Ann.Label, "x", "en"),
    Axiom.annotation("A", Ann.Label, "x", null),
    Axiom.classAssertion("B", "i"),
    Axiom.subClassOf(ClassExpr.named("B"), ClassExpr.thing()),
    Axiom.subClassOf(ClassExpr.named("B"), ClassExpr.named("Z")),
    Axiom.annotation("A", Ann.Label, "\ud83d\ude00", null),
    Axiom.annotation("A", Ann.Label, "\uffee", null),
  ].sort(compare);
  assert.deepEqual(axioms, [
    Axiom.subClassOf(ClassExpr.named("B"), ClassExpr.named("Z")),
    Axiom.subClassOf(ClassExpr.named("B"), ClassExpr.thing()),
    Axiom.classAssertion("B", "i"),
    Axiom.annotation("A", Ann.Label, "x", null),
    Axiom.annotation("A", Ann.Label, "x", "en"),
    Axiom.annotation("A", Ann.Label, "\uffee", null),
    Axiom.annotation("A", Ann.Label, "\ud83d\ude00", null),
  ]);
});
