# bash mod/build.sh <minecraft version> <fabric-api.jar> [output dir]   (JDK 25; needs that version installed in .minecraft, 26.1 or newer)
set -e; cd "$(dirname "$0")"; MC=$1; API=$2; OUT=${3:-dist}; V=0.2.0; D="${MCDIR:-$APPDATA/.minecraft}"; JAVA_HOME="${JDK25:-$JAVA_HOME}"; W=out/$MC; rm -rf "$W"; mkdir -p "$W/api" "$W/c" "$OUT"
unzip -qoj "$API" 'META-INF/jars/*' -d "$W/api"; CP=$(cygpath -w "$D/versions/$MC/$MC.jar"); for j in "$W"/api/*.jar; do CP="$CP;$(cygpath -w "$j")"; done
while read -r l; do CP="$CP;$(cygpath -w "$D/libraries/$l")"; done < <(node -e "const j=JSON.parse(require('fs').readFileSync(process.argv[1]));for(const l of j.libraries){const p=l.downloads?.artifact?.path;if(p&&!/natives/.test(p))console.log(p)}" "$(cygpath -w "$D/versions/$MC/$MC.json")")
CP="$CP;$(cygpath -w "$(ls -d "$D"/libraries/net/fabricmc/fabric-loader/*/fabric-loader-*.jar | sort -V | tail -1)")"
# 26.2 swings the hand with an older method
if [ "$MC" = 26.2 ]; then sed 's/swing(InteractionHand.MAIN_HAND, [^)]*)/swing(InteractionHand.MAIN_HAND, false)/' src/zolla/mod/ZollaMod.java > "$W/ZollaMod.java"; else cp src/zolla/mod/ZollaMod.java "$W/"; fi
printf -- '--release 25 -proc:none -nowarn -d "%s" -cp "%s" "%s"\n' "$W/c" "${CP//\\//}" $W/ZollaMod.java > "$W/args"
"$JAVA_HOME/bin/javac" @"$W/args"; cp res/zolla.png "$W/c/"; sed "s/\${version}/$V/;s/\${mc}/$MC/" res/fabric.mod.json > "$W/c/fabric.mod.json"; "$JAVA_HOME/bin/jar" cf "$OUT/zolla-fabric-$MC-$V.jar" -C "$W/c" .; ls -la "$OUT/zolla-fabric-$MC-$V.jar"
