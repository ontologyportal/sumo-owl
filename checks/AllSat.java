import java.io.File;
import org.semanticweb.owlapi.apibinding.OWLManager;
import org.semanticweb.owlapi.model.*;
import org.semanticweb.owlapi.reasoner.*;

/** Witness that every named class is satisfiable: add a fresh individual to
 *  each named class and check the whole ontology (ABox included) is still
 *  consistent.  Consistent => no named class is unsatisfiable. */
public class AllSat {
    public static void main(String[] a) throws Exception {
        OWLOntologyManager m = OWLManager.createOWLOntologyManager();
        OWLOntology o = m.loadOntologyFromOntologyDocument(new File(a[0]));
        OWLDataFactory df = m.getOWLDataFactory();
        int n = 0;
        for (OWLClass c : o.getClassesInSignature()) {
            if (c.isOWLThing() || c.isOWLNothing()) continue;
            OWLNamedIndividual w = df.getOWLNamedIndividual(
                IRI.create("urn:allsat:witness#" + (n++)));
            m.addAxiom(o, df.getOWLClassAssertionAxiom(c, w));
        }
        long t0 = System.currentTimeMillis();
        OWLReasoner r = new org.semanticweb.HermiT.ReasonerFactory()
            .createReasoner(o, new SimpleConfiguration());
        boolean ok = r.isConsistent();
        System.out.printf("%s: %d named classes each given a witness; HermiT consistent=%s (%d ms)%n",
            a[0], n, ok, System.currentTimeMillis() - t0);
        System.out.println(ok ? "ALL CLASSES SATISFIABLE" : "SOME CLASS MAY BE UNSATISFIABLE");
        r.dispose();
    }
}
