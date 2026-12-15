import java.io.File;
import java.util.*;
import org.semanticweb.owlapi.apibinding.OWLManager;
import org.semanticweb.owlapi.model.*;
import org.semanticweb.owlapi.model.parameters.Imports;
import org.semanticweb.HermiT.Reasoner;
/** For each individual with 2+ asserted named classes, check against the
 *  TBox that the intersection of those classes is satisfiable. */
public class MultiType {
    public static void main(String[] a) throws Exception {
        OWLOntologyManager m = OWLManager.createOWLOntologyManager();
        OWLOntology src = m.loadOntologyFromOntologyDocument(new File(a[0]));
        Set<OWLAxiom> tbox = new HashSet<>(src.getTBoxAxioms(Imports.EXCLUDED));
        tbox.addAll(src.getRBoxAxioms(Imports.EXCLUDED));
        Reasoner r = new Reasoner(new org.semanticweb.HermiT.Configuration(), m.createOntology(tbox));
        OWLDataFactory df = m.getOWLDataFactory();
        Map<OWLIndividual, Set<OWLClassExpression>> types = new TreeMap<>();
        for (OWLClassAssertionAxiom ax : src.getAxioms(AxiomType.CLASS_ASSERTION))
            types.computeIfAbsent(ax.getIndividual(), k -> new TreeSet<>()).add(ax.getClassExpression());
        int checked = 0, bad = 0;
        for (Map.Entry<OWLIndividual, Set<OWLClassExpression>> e : types.entrySet()) {
            if (e.getValue().size() < 2) continue;
            checked++;
            if (!r.isSatisfiable(df.getOWLObjectIntersectionOf(e.getValue()))) {
                bad++;
                System.out.println("CLASH " + e.getKey() + " " + e.getValue());
            }
        }
        System.out.println(checked + " multi-typed individuals checked, " + bad + " clashes");
    }
}
