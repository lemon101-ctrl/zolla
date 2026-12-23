package zolla;

import com.mojang.authlib.GameProfile;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.UUID;
import net.lenni0451.lambdaevents.EventHandler;
import net.raphimc.viaproxy.ViaProxy;
import net.raphimc.viaproxy.plugins.ViaProxyPlugin;
import net.raphimc.viaproxy.plugins.events.FillPlayerDataEvent;
import net.raphimc.viaproxy.plugins.events.JoinServerRequestEvent;

/** Asks Zolla (on this PC) to approve online-mode joins, so account tokens never reach the proxy. */
public class ZollaBridge extends ViaProxyPlugin {
    private final String url = System.getenv("ZOLLA_AUTH_URL");
    private final String secret = System.getenv("ZOLLA_AUTH_SECRET");
    private final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5)).build();

    @Override
    public void onEnable() {
        if (this.url == null) return;
        ViaProxy.EVENT_MANAGER.register(this);
        final Thread t = new Thread(() -> { // never outlive Zolla
            int misses = 0;
            while (misses < 3) {
                try {
                    Thread.sleep(3000);
                    misses = this.ask("/alive") != null ? 0 : misses + 1;
                } catch (Exception e) {
                    misses++;
                }
            }
            Runtime.getRuntime().halt(0);
        }, "zolla-watchdog");
        t.setDaemon(true);
        t.start();
    }

    private String ask(final String path) throws Exception {
        final HttpResponse<String> r = this.http.send(HttpRequest.newBuilder(URI.create(this.url + path)).header("x-zolla", this.secret).timeout(Duration.ofSeconds(20)).build(), HttpResponse.BodyHandlers.ofString());
        return r.statusCode() == 200 ? r.body() : null;
    }

    @EventHandler
    public void profile(final FillPlayerDataEvent e) throws Exception {
        final String r = this.ask("/profile");
        if (r == null || r.isBlank()) return; // offline account
        final String[] p = r.split("\n");
        e.getProxyConnection().setGameProfile(new GameProfile(UUID.fromString(p[0]), p[1]));
    }

    @EventHandler
    public void join(final JoinServerRequestEvent e) throws Exception {
        if ("ok".equals(this.ask("/join?hash=" + URLEncoder.encode(e.getServerIdHash(), StandardCharsets.UTF_8)))) e.setCancelled(true);
    }
}
