import java.io.File;
import java.util.*;
import org.semanticweb.owlapi.apibinding.OWLManager;
import org.semanticweb.owlapi.model.*;
import org.semanticweb.owlapi.profiles.*;
import org.semanticweb.owlapi.formats.RDFDocumentFormat;
import org.semanticweb.owlapi.io.*;
import org.semanticweb.owlapi.reasoner.*;

/** Load OWL files with the OWL API in strict mode, report parse problems,
 *  OWL 2 DL profile violations, and (with --reason) HermiT consistency and
 *  classification. */
public class OwlCheck {
    public static void main(String[] args) throws Exception {
        boolean reason = Arrays.asList(args).contains("--reason");
        // Functional Syntax is loaded strictly.  RDF/XML uses the default
        // (non-strict) loader that Protege and ROBOT use, because OWL API
        // 4.5.9's strict RDF parser rejects owl:unionOf even in RDF/XML the
        // OWL API wrote itself; unparsed triples, guessed declarations and
        // the cross-syntax axiom comparison below catch real mapping errors.
        boolean lenient = Arrays.asList(args).contains("--lenient");
        int failures = 0;
        List<Set<OWLAxiom>> loaded = new ArrayList<>();
        List<String> names = new ArrayList<>();
        for (String path : args) {
            if (path.startsWith("--")) continue;
            OWLOntologyManager m = OWLManager.createOWLOntologyManager();
            OWLOntologyLoaderConfiguration cfg = new OWLOntologyLoaderConfiguration()
                .setStrict(!lenient && path.endsWith(".ofn"))
                .setReportStackTraces(true);
            long t0 = System.currentTimeMillis();
            OWLOntology o = m.loadOntologyFromOntologyDocument(
                new FileDocumentSource(new File(path), path.endsWith(".ofn")
                    ? new org.semanticweb.owlapi.formats.FunctionalSyntaxDocumentFormat()
                    : new org.semanticweb.owlapi.formats.RDFXMLDocumentFormat()), cfg);
            OWLDocumentFormat fmt = m.getOntologyFormat(o);
            System.out.printf("%s: loaded as %s in %d ms%n", path, fmt.getKey(),
                System.currentTimeMillis() - t0);
            String want = path.endsWith(".ofn") ? "OWL Functional Syntax" : "RDF/XML Syntax";
            if (!fmt.getKey().equals(want) || o.getLogicalAxiomCount() == 0) {
                System.out.println("  FAIL: expected a non-empty " + want + " ontology");
                failures++;
            }
            Set<OWLAxiom> axs = new HashSet<>(o.getAxioms());
            loaded.add(axs);
            names.add(path);
            System.out.printf("  axioms=%d logical=%d classes=%d objectProperties=%d "
                + "dataProperties=%d individuals=%d annotationAssertions=%d%n",
                o.getAxiomCount(), o.getLogicalAxiomCount(),
                o.getClassesInSignature().size(), o.getObjectPropertiesInSignature().size(),
                o.getDataPropertiesInSignature().size(), o.getIndividualsInSignature().size(),
                o.getAxiomCount(AxiomType.ANNOTATION_ASSERTION));
            Map<String, Integer> byType = new TreeMap<>();
            for (OWLAxiom ax : o.getAxioms())
                byType.merge(ax.getAxiomType().getName(), 1, Integer::sum);
            System.out.println("  by type: " + byType);

            if (fmt instanceof RDFDocumentFormat) {
                RDFDocumentFormat rdf = (RDFDocumentFormat) fmt;
                if (rdf.getOntologyLoaderMetaData() instanceof RDFParserMetaData) {
                    RDFParserMetaData md = (RDFParserMetaData) rdf.getOntologyLoaderMetaData();
                    int unparsed = md.getUnparsedTriples().size();
                    System.out.printf("  RDF triples=%d unparsed=%d guessedDeclarations=%d%n",
                        md.getTripleCount(), unparsed, md.getGuessedDeclarations().size());
                    md.getUnparsedTriples().stream().limit(10)
                        .forEach(tr -> System.out.println("    unparsed: " + tr));
                    if (unparsed > 0 || md.getGuessedDeclarations().size() > 0) failures++;
                }
            }

            OWLProfileReport dl = new OWL2DLProfile().checkOntology(o);
            System.out.printf("  OWL 2 DL profile: %s (%d violations)%n",
                dl.isInProfile() ? "IN PROFILE" : "NOT IN PROFILE", dl.getViolations().size());
            Map<String, Integer> kinds = new TreeMap<>();
            for (OWLProfileViolation v : dl.getViolations())
                kinds.merge(v.getClass().getSimpleName(), 1, Integer::sum);
            if (!kinds.isEmpty()) System.out.println("    kinds: " + kinds);
            dl.getViolations().stream().limit(15)
                .forEach(v -> System.out.println("    " + v));
            if (!dl.isInProfile()) failures++;

            if (reason) {
                t0 = System.currentTimeMillis();
                OWLReasoner r = new org.semanticweb.HermiT.ReasonerFactory()
                    .createReasoner(o, new SimpleConfiguration());
                boolean consistent = r.isConsistent();
                System.out.printf("  HermiT: consistent=%s (%d ms)%n", consistent,
                    System.currentTimeMillis() - t0);
                if (consistent) {
                    t0 = System.currentTimeMillis();
                    r.precomputeInferences(InferenceType.CLASS_HIERARCHY);
                    Set<OWLClass> unsat = r.getUnsatisfiableClasses().getEntitiesMinusBottom();
                    System.out.printf("  HermiT: classified in %d ms, %d unsatisfiable classes%n",
                        System.currentTimeMillis() - t0, unsat.size());
                    unsat.stream().limit(40).forEach(c -> System.out.println("    unsat: " + c));
                } else {
                    failures++;
                }
                r.dispose();
            }
        }
        for (int i = 1; i < loaded.size(); i++) {
            Set<OWLAxiom> a = loaded.get(0), b = loaded.get(i);
            Set<OWLAxiom> onlyA = new HashSet<>(a); onlyA.removeAll(b);
            Set<OWLAxiom> onlyB = new HashSet<>(b); onlyB.removeAll(a);
            System.out.printf("%s vs %s: %s (%d only in first, %d only in second)%n",
                names.get(0), names.get(i), onlyA.isEmpty() && onlyB.isEmpty() ? "IDENTICAL AXIOMS" : "DIFFERENT",
                onlyA.size(), onlyB.size());
            onlyA.stream().limit(5).forEach(x -> System.out.println("    first only: " + x));
            onlyB.stream().limit(5).forEach(x -> System.out.println("    second only: " + x));
            if (!onlyA.isEmpty() || !onlyB.isEmpty()) failures++;
        }
        System.out.println(failures == 0 ? "RESULT: PASS" : "RESULT: FAIL (" + failures + ")");
        System.exit(failures == 0 ? 0 : 1);
    }
}
