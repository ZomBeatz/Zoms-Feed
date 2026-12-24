package com.zombeatz.zomsfeed;

import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.ConnectException;
import java.net.InetAddress;
import java.net.Proxy;
import java.net.Socket;
import java.net.SocketTimeoutException;
import java.net.URL;
import java.net.UnknownHostException;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.ScheduledFuture;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.function.Consumer;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import javax.net.ssl.HttpsURLConnection;
import javax.net.ssl.SSLException;
import javax.net.ssl.SSLSocketFactory;

/**
 * The only way the app goes online, by the same rules as server/net.mjs. Every request is a plain GET
 * over https with no cookies, passwords or tokens, refuses addresses on your own network (checked on
 * every connection and every redirect), and has a time limit and a size limit.
 */
final class Net {
    private static final int HOPS = 4, PATIENCE = 20_000;
    private static final long MOST = 250_000_000;
    private static final Pattern CHARSET = Pattern.compile("charset=[\"']?([\\w-]+)", Pattern.CASE_INSENSITIVE);

    /** The same list as in server/net.mjs. A test checks that they match. */
    static final String[] CLOSED = {
        "0.0.0.0/8", "10.0.0.0/8", "100.64.0.0/10", "127.0.0.0/8", "169.254.0.0/16", "172.16.0.0/12", "192.0.0.0/24", "192.0.2.0/24",
        "192.168.0.0/16", "198.18.0.0/15", "198.51.100.0/24", "203.0.113.0/24", "224.0.0.0/3",
        "::/96", "fc00::/7", "fe80::/10", "fec0::/10", "ff00::/8", "100::/64", "2001:db8::/32", "64:ff9b::/96", "2002::/16", "2001::/32",
    };
    private static final byte[][] NETS = new byte[CLOSED.length][];
    private static final int[] BITS = new int[CLOSED.length];
    static {
        for (int i = 0; i < CLOSED.length; i++) {
            String[] p = CLOSED[i].split("/");
            // These are plain numbers, so this never asks a name server.
            try { NETS[i] = InetAddress.getByName(p[0]).getAddress(); } catch (UnknownHostException e) { throw new IllegalStateException(e); }
            BITS[i] = Integer.parseInt(p[1]);
        }
    }

    /** What went wrong, in the words server/net.mjs has messages for. */
    private static final class Trouble extends IOException {
        final String why;
        Trouble(String why) { super(why); this.why = why; }
    }

    private final Disk disk;
    private final String agent;
    // The engine decides how much happens at once, so there's no line here.
    private final ExecutorService workers = Executors.newCachedThreadPool();
    private final ScheduledExecutorService clock = Executors.newSingleThreadScheduledExecutor();

    Net(Disk disk, String version) {
        this.disk = disk;
        agent = "zoms-feed/" + version + " (personal read-only meme reader)";
    }

    void close() { workers.shutdownNow(); clock.shutdownNow(); }

    /** Downloads one file and tells `back` how it went. The file itself waits in Disk under the same id. */
    void get(JSONObject ask, Consumer<JSONObject> back) {
        workers.execute(() -> {
            String id = ask.optString("id");
            JSONObject r;
            try { r = follow(id, ask.optString("u"), ask.optString("a", "*/*"), Math.min(MOST, ask.optLong("m", 3_000_000)), System.nanoTime() + ask.optLong("t", 60_000) * 1_000_000); }
            catch (Exception e) {
                r = new JSONObject();
                String why = e instanceof Trouble ? ((Trouble) e).why : e instanceof UnknownHostException ? "lost" : e instanceof SocketTimeoutException ? "slow" : e instanceof SSLException ? "cert" : e instanceof ConnectException ? "down" : "broke";
                try { r.put("why", why); } catch (Exception never) { }
            }
            try { r.put("id", id); } catch (Exception never) { }
            if (!r.has("file")) disk.temp(id).delete();
            back.accept(r);
        });
    }

    private JSONObject follow(String id, String address, String accept, long max, long deadline) throws Exception {
        URL url = parse(address, "plain");
        for (int hop = 0; ; hop++) {
            long left = (deadline - System.nanoTime()) / 1_000_000;
            if (left <= 0) throw new Trouble("slow");
            // Names that only lead to your own network are turned away before anything connects.
            boolean open = false;
            for (InetAddress a : InetAddress.getAllByName(url.getHost())) open |= isPublic(a);
            if (!open) throw new Trouble("private");

            HttpsURLConnection c = (HttpsURLConnection) url.openConnection(Proxy.NO_PROXY);
            AtomicBoolean late = new AtomicBoolean();
            // No single download, slow trickle or not, may take longer than its deadline.
            ScheduledFuture<?> stop = clock.schedule(() -> { late.set(true); c.disconnect(); }, left, TimeUnit.MILLISECONDS);
            boolean whole = false;
            try {
                c.setSSLSocketFactory(CHECKED);
                c.setInstanceFollowRedirects(false);
                c.setUseCaches(false);
                c.setConnectTimeout((int) Math.min(PATIENCE, left));
                c.setReadTimeout((int) Math.min(PATIENCE, left));
                c.setRequestProperty("User-Agent", agent);
                c.setRequestProperty("Accept", accept);
                int code = c.getResponseCode();
                String to = c.getHeaderField("Location");
                if (code >= 300 && code < 400 && to != null) {
                    if (hop >= HOPS) throw new Trouble("loop");
                    URL next;
                    try { next = new URL(url, to); } catch (IOException e) { throw new Trouble("where"); }
                    url = parse(next.toString(), "where");
                    continue;
                }
                JSONObject r = new JSONObject().put("status", code);
                if (code != 200) {
                    try { r.put("retryAfter", Math.max(0, Integer.parseInt(String.valueOf(c.getHeaderField("Retry-After")).trim()))); } catch (NumberFormatException e) { }
                    return r;
                }
                if (c.getContentLengthLong() > max) return r.put("big", true);
                long size = 0;
                File file = disk.temp(id);
                try (InputStream in = c.getInputStream(); OutputStream out = new FileOutputStream(file)) {
                    byte[] some = new byte[32768];
                    for (int n; (n = in.read(some)) != -1; ) {
                        size += n;
                        if (size > max) { file.delete(); return r.put("big", true); }
                        out.write(some, 0, n);
                    }
                }
                whole = true;
                String type = String.valueOf(c.getContentType());
                Matcher m = CHARSET.matcher(type);
                return r.put("type", type.equals("null") ? "" : type.split(";")[0].trim().toLowerCase(Locale.ROOT)).put("charset", m.find() ? m.group(1) : "").put("url", url.toString()).put("file", id);
            } catch (IOException e) {
                if (late.get()) throw new Trouble("slow");
                for (Throwable t = e; t != null; t = t.getCause()) if (t instanceof Trouble) throw (Trouble) t;
                throw e;
            } finally {
                stop.cancel(false);
                // A finished connection can be used again. Anything else is dropped, so nothing keeps loading.
                if (!whole) c.disconnect();
            }
        }
    }

    private static URL parse(String address, String why) throws IOException {
        URL u;
        try { u = new URL(address); } catch (IOException e) { throw new Trouble(why); }
        if (!"https".equals(u.getProtocol()) || u.getUserInfo() != null) throw new Trouble("plain");
        if (u.getHost().isEmpty()) throw new Trouble("where");
        return u;
    }

    static boolean isPublic(InetAddress address) {
        byte[] a = address.getAddress();
        for (int i = 0; i < NETS.length; i++) {
            if (NETS[i].length != a.length || !starts(a, NETS[i], BITS[i])) continue;
            // Mobile networks without IPv4 wrap those addresses in 64:ff9b::/96. What's inside decides.
            if (CLOSED[i].startsWith("64:ff9b::")) try { return isPublic(InetAddress.getByAddress(new byte[] { a[12], a[13], a[14], a[15] })); } catch (UnknownHostException never) { }
            return false;
        }
        return true;
    }
    private static boolean starts(byte[] a, byte[] with, int bits) {
        for (int i = 0; i < bits; i++) if (((a[i / 8] ^ with[i / 8]) >> (7 - i % 8) & 1) != 0) return false;
        return true;
    }

    /** Checks where a connection really went before a single byte is sent, so a name can't switch to a private address. */
    private static final SSLSocketFactory CHECKED = new SSLSocketFactory() {
        private final SSLSocketFactory real = (SSLSocketFactory) SSLSocketFactory.getDefault();
        @Override public Socket createSocket(Socket s, String host, int port, boolean close) throws IOException {
            if (s.getInetAddress() == null || !isPublic(s.getInetAddress())) { s.close(); throw new Trouble("private"); }
            return real.createSocket(s, host, port, close);
        }
        // Android always connects first and adds the lock after, which is the way above.
        @Override public Socket createSocket(String host, int port) throws IOException { throw new IOException("Not used"); }
        @Override public Socket createSocket(String host, int port, InetAddress from, int fromPort) throws IOException { throw new IOException("Not used"); }
        @Override public Socket createSocket(InetAddress host, int port) throws IOException { throw new IOException("Not used"); }
        @Override public Socket createSocket(InetAddress host, int port, InetAddress from, int fromPort) throws IOException { throw new IOException("Not used"); }
        @Override public String[] getDefaultCipherSuites() { return real.getDefaultCipherSuites(); }
        @Override public String[] getSupportedCipherSuites() { return real.getSupportedCipherSuites(); }
    };
}
