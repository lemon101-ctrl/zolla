# bash bridge/build.sh path/to/ViaProxy.jar  (JDK 17+)
set -e; cd "$(dirname "$0")"; rm -rf out; javac --release 17 -cp "$1" -d out src/zolla/ZollaBridge.java; cp src/viaproxy.yml out/; jar cf ZollaBridge.jar -C out .; rm -rf out
