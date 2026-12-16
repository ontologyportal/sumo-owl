#!/usr/bin/env bash
# Check SUMO OWL files with the OWL API and HermiT shipped with Protege 5.5.
#
# Usage: checks/run-checks.sh [NAME...]     (default: Merge Merge-Mid SUMO)
#
# For each NAME, NAME.ofn and NAME.owl must exist in the current directory.
# Set PROTEGE_HOME to a Protege 5.5.x install (default ~/Programs/Protege-5.5.0).
#
# Per NAME, runs:
#   OwlCheck NAME.ofn NAME.owl   strict load, unparsed triples, OWL 2 DL profile,
#                                identical axioms in both syntaxes
#   OwlCheck NAME.ofn --reason   HermiT consistency and full classification
#                                (slow on the full SUMO; set NO_CLASSIFY=1 to skip)
#   AllSat NAME.ofn              every named class satisfiable (fast)
#   MultiType NAME.ofn           every multi-typed individual's types compatible
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
PROTEGE_HOME="${PROTEGE_HOME:-$HOME/Programs/Protege-5.5.0}"
[ -f "$PROTEGE_HOME/bundles/owlapi-osgidistribution.jar" ] \
  || { echo "no Protege 5.5 at $PROTEGE_HOME (set PROTEGE_HOME)" >&2; exit 1; }

# The OWL API bundle embeds its dependencies as lib/*.jar; unpack them once.
WORK="$HERE/.build"
if [ ! -d "$WORK/lib" ]; then
  mkdir -p "$WORK"
  (cd "$WORK" && unzip -q -o "$PROTEGE_HOME/bundles/owlapi-osgidistribution.jar" 'lib/*.jar')
fi
CP="$WORK"
for j in commons-io guava JavaEWAH jsr305 logback-classic logback-core \
         org.apache.servicemix.bundles.aopalliance org.apache.servicemix.bundles.javax-inject \
         owlapi-osgidistribution slf4j-api; do
  CP="$CP:$PROTEGE_HOME/bundles/$j.jar"
done
CP="$CP:$(ls "$WORK"/lib/*.jar | paste -sd:)"
CP="$CP:$(ls "$PROTEGE_HOME"/plugins/org.semanticweb.hermit-*.jar | head -n 1)"

javac -nowarn -d "$WORK" -cp "$CP" "$HERE"/*.java
J=(java -Xmx12g -Dlogback.configurationFile="$HERE/logback.xml" -cp "$CP")

status=0
for n in "${@:-Merge Merge-Mid SUMO}"; do
  for name in $n; do
    echo "=== $name"
    "${J[@]}" OwlCheck "$name.ofn" "$name.owl" || status=1
    if [ -z "${NO_CLASSIFY:-}" ]; then
      "${J[@]}" OwlCheck "$name.ofn" --reason || status=1
    fi
    out="$("${J[@]}" AllSat "$name.ofn")"; echo "$out"
    grep -q "ALL CLASSES SATISFIABLE" <<<"$out" || status=1
    out="$("${J[@]}" MultiType "$name.ofn")"; echo "$out"
    grep -q " 0 clashes" <<<"$out" || status=1
  done
done
[ "$status" = 0 ] && echo "ALL CHECKS PASSED" || echo "SOME CHECK FAILED"
exit "$status"
