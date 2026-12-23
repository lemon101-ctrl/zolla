package zolla.mod;

import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import io.netty.buffer.ByteBuf;
import io.netty.buffer.Unpooled;
import io.netty.channel.Channel;
import io.netty.channel.ChannelDuplexHandler;
import io.netty.channel.ChannelHandlerContext;
import io.netty.channel.ChannelInboundHandlerAdapter;
import io.netty.channel.ChannelPipeline;
import io.netty.channel.ChannelPromise;
import it.unimi.dsi.fastutil.ints.Int2ObjectOpenHashMap;
import java.io.BufferedReader;
import java.io.DataInputStream;
import java.io.File;
import java.io.IOException;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.lang.reflect.Field;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.util.HexFormat;
import java.util.List;
import java.util.Set;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import net.fabricmc.api.ClientModInitializer;
import net.fabricmc.fabric.api.client.event.lifecycle.v1.ClientTickEvents;
import net.fabricmc.fabric.api.client.message.v1.ClientSendMessageEvents;
import net.fabricmc.fabric.api.client.networking.v1.ClientLoginConnectionEvents;
import net.minecraft.SharedConstants;
import net.minecraft.client.KeyMapping;
import net.minecraft.client.Minecraft;
import net.minecraft.client.multiplayer.ClientHandshakePacketListenerImpl;
import net.minecraft.client.multiplayer.ClientPacketListener;
import net.minecraft.client.player.LocalPlayer;
import net.minecraft.network.Connection;
import net.minecraft.network.HashedStack;
import net.minecraft.network.ProtocolInfo;
import net.minecraft.network.RegistryFriendlyByteBuf;
import net.minecraft.network.chat.Component;
import net.minecraft.network.protocol.Packet;
import net.minecraft.network.protocol.configuration.ServerboundSelectKnownPacks;
import net.minecraft.network.protocol.game.GameProtocols;
import net.minecraft.network.protocol.game.ServerGamePacketListener;
import net.minecraft.network.protocol.game.ServerboundClientTickEndPacket;
import net.minecraft.network.protocol.game.ServerboundContainerClickPacket;
import net.minecraft.network.protocol.game.ServerboundMovePlayerPacket;
import net.minecraft.network.protocol.game.ServerboundSetCarriedItemPacket;
import net.minecraft.world.InteractionHand;
import net.minecraft.world.inventory.ContainerInput;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

/**
 * Lets Zolla play with the account and the connection that are already open in this game.
 * A copy of what the server sends goes to Zolla on this PC; Zolla's moves come back and are sent only while the player allows it.
 * Nothing listens outside this PC, and messages that start with "zolla" never reach the server.
 */
public class ZollaMod implements ClientModInitializer {
    static final Logger LOG = LoggerFactory.getLogger("Zolla");
    private static final Pattern CALL = Pattern.compile("^\\s*zolla(?:[\\s,:!.]+(.*))?$", Pattern.CASE_INSENSITIVE | Pattern.DOTALL);
    /** What the bot may send. Everything else (keep-alives, settings, teleport confirmations...) is already handled by the game. */
    private static final Set<String> BOT = Set.of("Pos", "PosRot", "Rot", "StatusOnly", "ServerboundPlayerInputPacket", "ServerboundPlayerCommandPacket", "ServerboundPlayerActionPacket", "ServerboundUseItemOnPacket", "ServerboundUseItemPacket", "ServerboundAttackPacket", "ServerboundInteractPacket", "ServerboundPunchPacket", "ServerboundSwingPacket", "ServerboundSetCarriedItemPacket", "ServerboundContainerClickPacket", "ServerboundContainerClosePacket", "ServerboundContainerButtonClickPacket", "ServerboundPlaceRecipePacket", "ServerboundClientCommandPacket", "ServerboundSelectTradePacket", "ServerboundClientTickEndPacket");
    /** What the game itself must not send while the bot is moving the player. */
    private static final Set<String> MUTED = Set.of("Pos", "PosRot", "Rot", "StatusOnly", "ServerboundPlayerInputPacket", "ServerboundPlayerCommandPacket", "ServerboundSetCarriedItemPacket", "ServerboundPlayerActionPacket", "ServerboundUseItemPacket", "ServerboundUseItemOnPacket", "ServerboundClientTickEndPacket");

    private final Minecraft mc = Minecraft.getInstance();
    private final String secret = HexFormat.of().formatHex(new SecureRandom().generateSeed(24));
    private ServerSocket control;
    private ServerSocket game;
    private volatile Socket brain;
    private Process process;
    private volatile Session session;
    private volatile boolean drive;
    private volatile double[] pose; // x y z yaw pitch
    private float yaw;
    private float pitch;
    private volatile int grace; // ticks in which a turned view is not the player's doing
    private String pending;
    private int ticks;

    /** One connection to a server. `frames` holds everything received since joining, until Zolla has read it. */
    private static class Session {
        boolean moved; // a position was sent in the current client tick
        final Channel channel;
        final LinkedBlockingQueue<Frame> frames = new LinkedBlockingQueue<>();
        volatile byte[] login;
        volatile ChannelHandlerContext out;
        volatile boolean clicked;
        Session(final Channel c) { this.channel = c; }
    }
    private record Frame(int state, byte[] data) {}

    @Override
    public void onInitializeClient() {
        try {
            final InetAddress local = InetAddress.getByName("127.0.0.1");
            this.control = new ServerSocket(0, 4, local);
            this.game = new ServerSocket(0, 4, local);
        } catch (IOException e) {
            LOG.error("Zolla cannot open a local port", e);
            return;
        }
        this.thread("control", this::acceptBrain);
        this.thread("game", this::acceptBot);
        ClientSendMessageEvents.ALLOW_CHAT.register(this::chat);
        ClientLoginConnectionEvents.INIT.register((handler, client) -> this.joined(handler));
        ClientTickEvents.END_CLIENT_TICK.register(client -> this.tick());
        Runtime.getRuntime().addShutdownHook(new Thread(() -> { if (this.process != null) this.process.destroy(); }));
    }

    private void thread(final String name, final Runnable r) {
        final Thread t = new Thread(r, "zolla-" + name);
        t.setDaemon(true);
        t.start();
    }

    // ---- chat ----
    private boolean chat(final String text) {
        final Matcher m = CALL.matcher(text);
        if (!m.matches()) return true;
        final String cmd = m.group(1) == null ? "" : m.group(1).trim();
        this.show("§7<" + this.mc.getUser().getName() + " → Zolla> §f" + text.trim());
        if (this.mc.hasSingleplayerServer()) { this.show("§aZolla: §f" + tr("per ora gioco solo sui server, non nei mondi in singolo.", "for now I only play on servers, not in single player.")); return false; }
        if (this.brain == null) {
            this.pending = cmd;
            if (this.start()) this.show("§aZolla: §f" + tr("mi sto svegliando, un momento.", "waking up, one moment."));
        } else this.send(obj("cmd", "text", cmd));
        return false;
    }

    private void show(final String s) {
        this.mc.execute(() -> { if (this.mc.player != null) this.mc.player.sendSystemMessage(Component.literal(s)); });
    }

    private static String tr(final String it, final String en) {
        return Minecraft.getInstance().getLanguageManager().getSelected().startsWith("it") ? it : en;
    }

    // ---- Zolla's process ----
    private synchronized boolean start() {
        if (this.process != null && this.process.isAlive()) return true;
        final String custom = System.getProperty("zolla.app", System.getenv("ZOLLA_APP"));
        final File dir = custom != null ? new File(custom) : new File(String.valueOf(System.getenv("LOCALAPPDATA")), "Programs/Zolla");
        File js = new File(dir, "resources/app/mod/brain.js");
        String exe = new File(dir, "Zolla.exe").getPath();
        if (!js.exists() && custom != null) { js = new File(dir, "mod/brain.js"); exe = "node"; }
        if (!js.exists()) {
            this.show("§aZolla: §f" + tr("mi serve l'app Zolla aggiornata su questo PC: scaricala da lemon101-ctrl.github.io/zolla", "I need the up-to-date Zolla app on this PC: get it at lemon101-ctrl.github.io/zolla"));
            return false;
        }
        try {
            final ProcessBuilder b = new ProcessBuilder(exe, js.getPath());
            b.environment().put("ELECTRON_RUN_AS_NODE", "1");
            b.environment().put("ZOLLA_MOD_PORT", String.valueOf(this.control.getLocalPort()));
            b.environment().put("ZOLLA_MOD_SECRET", this.secret);
            final File log = new File(this.mc.gameDirectory, "logs/zolla.log");
            log.getParentFile().mkdirs();
            b.redirectErrorStream(true).redirectOutput(log);
            this.process = b.start();
            return true;
        } catch (IOException e) {
            LOG.error("Zolla did not start", e);
            this.show("§aZolla: §f" + tr("non riesco ad avviarmi: ", "I cannot start: ") + e.getMessage());
            return false;
        }
    }

    private void acceptBrain() {
        while (true) {
            try (Socket s = this.control.accept()) {
                final BufferedReader in = new BufferedReader(new InputStreamReader(s.getInputStream(), StandardCharsets.UTF_8));
                s.setSoTimeout(5000);
                if (!this.secret.equals(in.readLine())) continue;
                s.setSoTimeout(0);
                s.setTcpNoDelay(true);
                this.brain = s;
                final JsonObject h = obj("hello", "version", SharedConstants.getCurrentVersion().name());
                h.addProperty("protocol", SharedConstants.getProtocolVersion());
                h.addProperty("port", this.game.getLocalPort());
                h.addProperty("name", this.mc.getUser().getName());
                h.addProperty("lang", tr("it", "en"));
                this.send(h);
                if (this.session != null) this.send(obj("join", null, null));
                for (String l; (l = in.readLine()) != null; ) this.fromBrain(JsonParser.parseString(l).getAsJsonObject());
            } catch (Exception e) {
                LOG.warn("Zolla link closed: {}", e.toString());
            }
            this.brain = null;
            this.drive(false);
        }
    }

    private static JsonObject obj(final String t, final String k, final String v) {
        final JsonObject o = new JsonObject();
        o.addProperty("t", t);
        if (k != null) o.addProperty(k, v);
        return o;
    }

    private void send(final JsonObject o) {
        final Socket s = this.brain;
        if (s == null) return;
        try {
            synchronized (s) { s.getOutputStream().write((o + "\n").getBytes(StandardCharsets.UTF_8)); }
        } catch (IOException e) {
            LOG.warn("Zolla link: {}", e.toString());
        }
    }

    private void fromBrain(final JsonObject o) {
        switch (o.get("t").getAsString()) {
            case "say" -> this.show("§aZolla: §f" + o.get("text").getAsString());
            case "ready" -> { final String p = this.pending; this.pending = null; if (p != null) this.send(obj("cmd", "text", p)); }
            case "drive" -> this.drive(o.get("on").getAsBoolean());
            case "chat" -> this.mc.execute(() -> { final ClientPacketListener c = this.mc.getConnection(); if (c != null) c.sendChat(o.get("text").getAsString()); });
            default -> { }
        }
    }

    private void drive(final boolean on) {
        this.mc.execute(() -> {
            if (this.drive == on) return;
            this.pose = null;
            this.grace = 10;
            this.drive = on;
            this.resync();
            this.send(obj(on ? "driving" : "released", null, null));
        });
    }

    /** A click on nothing with an outdated number makes the server resend the whole inventory to both the game and Zolla. */
    private void resync() {
        final Session s = this.session;
        if (s == null || s.out == null || this.mc.player == null) return;
        this.write(s, new ServerboundContainerClickPacket(this.mc.player.containerMenu.containerId, -1, (short) -999, (byte) 0, ContainerInput.PICKUP, new Int2ObjectOpenHashMap<>(), HashedStack.EMPTY));
    }

    private void write(final Session s, final Packet<?> p) {
        s.channel.eventLoop().execute(() -> { this.tickOrder(s, p); s.out.writeAndFlush(p); });
    }

    /** The server accepts one position per client tick; when control changes hands mid-tick, close the open tick first. Event loop only. */
    private void tickOrder(final Session s, final Object p) {
        if (p instanceof ServerboundClientTickEndPacket) { s.moved = false; return; }
        if (!(p instanceof ServerboundMovePlayerPacket m) || !m.hasPosition()) return;
        if (s.moved) s.out.write(ServerboundClientTickEndPacket.INSTANCE);
        s.moved = true;
    }

    // ---- the real connection ----
    private void joined(final ClientHandshakePacketListenerImpl handler) {
        try {
            final Field f = ClientHandshakePacketListenerImpl.class.getDeclaredField("connection");
            f.setAccessible(true);
            final Connection c = (Connection) f.get(handler);
            if (c.isMemoryConnection()) { this.session = null; return; }
            final Field cf = Connection.class.getDeclaredField("channel");
            cf.setAccessible(true);
            final Channel ch = (Channel) cf.get(c);
            final Session s = new Session(ch);
            this.session = s;
            this.drive(false);
            ch.eventLoop().execute(() -> this.hook(s, ch.pipeline()));
            ch.closeFuture().addListener(x -> { if (this.session == s) { this.session = null; this.drive = false; this.send(obj("leave", null, null)); } });
            this.start();
            this.send(obj("join", null, null));
        } catch (ReflectiveOperationException e) {
            LOG.error("Zolla does not know this version of the game", e);
        }
    }

    private void hook(final Session s, final ChannelPipeline p) {
        p.addBefore(p.get("decoder") != null ? "decoder" : "inbound_config", "zolla_tap", new ChannelInboundHandlerAdapter() {
            private Field info;

            @Override
            public void channelRead(final ChannelHandlerContext ctx, final Object msg) throws Exception {
                if (msg instanceof ByteBuf b && ZollaMod.this.session == s) {
                    final Object d = ctx.pipeline().get("decoder");
                    if (d != null) {
                        if (this.info == null) { this.info = d.getClass().getDeclaredField("protocolInfo"); this.info.setAccessible(true); }
                        final byte[] a = new byte[b.readableBytes()];
                        b.getBytes(b.readerIndex(), a);
                        switch (((ProtocolInfo<?>) this.info.get(d)).id()) {
                            case LOGIN -> s.login = a; // the last one is the login confirmation
                            case CONFIGURATION -> s.frames.add(new Frame(1, a));
                            case PLAY -> s.frames.add(new Frame(2, a));
                            default -> { }
                        }
                    }
                }
                ctx.fireChannelRead(msg);
            }
        });
        p.addBefore("packet_handler", "zolla_gate", new ChannelDuplexHandler() {
            @Override
            public void handlerAdded(final ChannelHandlerContext ctx) { s.out = ctx; }

            @Override
            public void channelRead(final ChannelHandlerContext ctx, final Object msg) {
                final String n = msg.getClass().getSimpleName();
                if (n.equals("ClientboundPlayerPositionPacket") || n.equals("ClientboundPlayerRotationPacket")) { ZollaMod.this.grace = 10; ZollaMod.this.pose = null; }
                ctx.fireChannelRead(msg);
            }

            @Override
            public void write(final ChannelHandlerContext ctx, final Object msg, final ChannelPromise promise) throws Exception {
                final String n = msg.getClass().getSimpleName();
                if (ZollaMod.this.drive && MUTED.contains(n)) { promise.trySuccess(); return; }
                ZollaMod.this.tickOrder(s, msg);
                // Ask for the full registries, so that Zolla can read them too.
                ctx.write(msg instanceof ServerboundSelectKnownPacks ? new ServerboundSelectKnownPacks(List.of()) : msg, promise);
            }
        });
    }

    // ---- Zolla's copy of the connection: a tiny server on this PC ----
    private void acceptBot() {
        while (true) {
            try {
                final Socket k = this.game.accept();
                this.thread("bot", () -> this.serve(k));
            } catch (IOException e) {
                return;
            }
        }
    }

    private void serve(final Socket k) {
        final Session s = this.session;
        try (k) {
            if (s == null || this.brain == null) return;
            k.setTcpNoDelay(true);
            final DataInputStream in = new DataInputStream(new java.io.BufferedInputStream(k.getInputStream()));
            frame(in); // handshake
            frame(in); // name
            for (int i = 0; s.login == null && i < 200; i++) Thread.sleep(50);
            final OutputStream out = new java.io.BufferedOutputStream(k.getOutputStream(), 1 << 16);
            frame(out, s.login);
            out.flush();
            frame(in); // acknowledged
            final java.util.concurrent.atomic.AtomicInteger state = new java.util.concurrent.atomic.AtomicInteger(1);
            this.thread("feed", () -> {
                try {
                    while (!k.isClosed()) {
                        final Frame f = s.frames.poll(1, java.util.concurrent.TimeUnit.SECONDS);
                        if (f == null) { if (this.session != s) k.close(); continue; }
                        while (f.state != state.get()) { out.flush(); if (k.isClosed()) return; Thread.sleep(5); }
                        frame(out, f.data);
                        if (s.frames.isEmpty()) out.flush();
                    }
                } catch (Exception e) {
                    try { k.close(); } catch (IOException ignored) { }
                }
            });
            ProtocolInfo<ServerGamePacketListener> codec = null;
            while (true) {
                final byte[] a = frame(in);
                if (state.get() == 1) {
                    if (is(a, net.minecraft.network.protocol.configuration.ConfigurationProtocols.SERVERBOUND, "ServerboundFinishConfigurationPacket")) state.set(2);
                    continue;
                }
                final ClientPacketListener c = this.mc.getConnection();
                if (c == null) continue;
                if (codec == null) codec = GameProtocols.SERVERBOUND_TEMPLATE.bind(RegistryFriendlyByteBuf.decorator(c.registryAccess()), new GameProtocols.Context() {
                    @Override public boolean hasInfiniteMaterials() { return false; }
                    public boolean canUseCommandBlocks() { return false; }
                });
                final Packet<?> p;
                try {
                    p = codec.codec().decode(Unpooled.wrappedBuffer(a));
                } catch (RuntimeException e) {
                    LOG.debug("Zolla sent something unreadable", e);
                    continue;
                }
                final String n = p.getClass().getSimpleName();
                if (n.equals("ServerboundConfigurationAcknowledgedPacket")) { state.set(1); codec = null; continue; }
                if (this.drive && this.session == s && BOT.contains(n)) { this.mirror(p, n); this.write(s, p); }
            }
        } catch (Exception e) {
            LOG.info("Zolla's copy of the game closed: {}", e.toString());
        }
    }

    private static boolean is(final byte[] a, final ProtocolInfo<?> info, final String name) {
        try {
            return info.codec().decode(Unpooled.wrappedBuffer(a)).getClass().getSimpleName().equals(name);
        } catch (RuntimeException e) {
            return false;
        }
    }

    private static byte[] frame(final DataInputStream in) throws IOException {
        int n = 0;
        for (int i = 0; ; i += 7) { final int b = in.readUnsignedByte(); n |= (b & 127) << i; if (b < 128) break; if (i > 21) throw new IOException("frame"); }
        final byte[] a = new byte[n];
        in.readFully(a);
        return a;
    }

    private static void frame(final OutputStream out, final byte[] a) throws IOException {
        int n = a.length;
        while (n > 127) { out.write(n & 127 | 128); n >>>= 7; }
        out.write(n);
        out.write(a);
    }

    /** Shows on screen what the bot just did. */
    private void mirror(final Packet<?> p, final String n) {
        if (p instanceof ServerboundMovePlayerPacket m) {
            final LocalPlayer me = this.mc.player;
            if (me == null) return;
            final double[] o = this.pose != null ? this.pose : new double[] {me.getX(), me.getY(), me.getZ(), me.getYRot(), me.getXRot()};
            this.pose = new double[] {m.getX(o[0]), m.getY(o[1]), m.getZ(o[2]), m.getYRot((float) o[3]), m.getXRot((float) o[4])};
        } else if (p instanceof ServerboundSetCarriedItemPacket h) {
            this.mc.execute(() -> { if (this.mc.player != null) this.mc.player.getInventory().setSelectedSlot(h.getSlot()); });
        } else if (n.equals("ServerboundPunchPacket") || n.equals("ServerboundSwingPacket")) {
            this.mc.execute(() -> { if (this.mc.player != null) this.mc.player.swing(InteractionHand.MAIN_HAND, net.minecraft.world.item.component.SwingAnimation.DEFAULT, false); });
        } else if (n.equals("ServerboundContainerClosePacket")) {
            this.mc.execute(() -> { if (this.mc.player != null) this.mc.player.clientSideCloseContainer(); this.resync(); });
        }
    }

    private void tick() {
        final LocalPlayer me = this.mc.player;
        if (me == null || this.session == null || this.brain == null) return;
        if (!this.drive) {
            final JsonObject o = obj("pos", null, null);
            o.addProperty("x", me.getX());
            o.addProperty("y", me.getY());
            o.addProperty("z", me.getZ());
            o.addProperty("yaw", me.getYRot());
            o.addProperty("pitch", me.getXRot());
            o.addProperty("slot", me.getInventory().getSelectedSlot());
            if (this.ticks % 100 == 0 && this.mc.getCurrentServer() != null) this.send(obj("server", "text", this.mc.getCurrentServer().ip));
            if (this.ticks++ % 2 == 0) this.send(o);
            return;
        }
        final double[] p = this.pose;
        final boolean turned = this.grace <= 0 && (Math.abs(me.getYRot() - this.yaw) > 1.5 || Math.abs(me.getXRot() - this.pitch) > 1.5);
        boolean key = false;
        if (this.mc.gui.screen() == null) for (final KeyMapping k : List.of(this.mc.options.keyUp, this.mc.options.keyDown, this.mc.options.keyLeft, this.mc.options.keyRight, this.mc.options.keyJump, this.mc.options.keyAttack, this.mc.options.keyUse)) key |= k.isDown();
        if (key || turned) { this.drive(false); this.send(obj("touch", null, null)); return; }
        if (this.grace > 0) this.grace--;
        if (p != null) {
            me.setPos(p[0], p[1], p[2]);
            me.setDeltaMovement(0, 0, 0);
            me.setYRot((float) p[3]);
            me.setXRot((float) p[4]);
        }
        this.yaw = me.getYRot();
        this.pitch = me.getXRot();
    }
}
