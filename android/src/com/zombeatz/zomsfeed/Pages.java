package com.zombeatz.zomsfeed;

import android.content.Context;
import android.net.Uri;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import org.json.JSONArray;

import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Answers everything the pages ask for, from the app and its private storage. The address is made up
 * (.invalid can never be a real site), and anything else is refused, so the pages can't go online.
 */
final class Pages extends WebViewClient {
    static final String HOST = "zoms-feed.invalid", HOME = "https://" + HOST;
    private static final String POLICY = "default-src 'self'; img-src 'self' data: blob:; media-src 'self'; style-src 'self'; font-src 'self'; connect-src 'self'; worker-src 'self'; frame-src 'self'; object-src 'none'; frame-ancestors 'self'; base-uri 'none'; form-action 'self'";
    private static final Pattern RANGE = Pattern.compile("bytes=(\\d+)-(\\d*)");
    private static final Map<String, String> TYPES = new HashMap<>();
    static {
        String[] t = { "html", "text/html", "css", "text/css", "js", "text/javascript", "mjs", "text/javascript", "svg", "image/svg+xml", "json", "application/json",
            "jpg", "image/jpeg", "png", "image/png", "gif", "image/gif", "webp", "image/webp", "avif", "image/avif", "mp4", "video/mp4", "webm", "video/webm" };
        for (int i = 0; i < t.length; i += 2) TYPES.put(t[i], t[i + 1]);
    }
    static String type(String name) { String t = TYPES.get(name.substring(name.lastIndexOf('.') + 1)); return t == null ? "application/octet-stream" : t; }

    private final Context app;
    private final Disk disk;
    private final MainActivity window;

    Pages(MainActivity window, Disk disk) { this.window = window; app = window.getApplicationContext(); this.disk = disk; }

    @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest ask) {
        Uri u = ask.getUrl();
        if ("blob".equals(u.getScheme()) || "data".equals(u.getScheme())) return null; // already in memory
        if (!"https".equals(u.getScheme()) || !HOST.equals(u.getHost())) return say(403, "");
        String p = u.getPath() == null ? "/" : u.getPath();
        try {
            if (p.startsWith("/img/")) return file(disk.image(p.substring(5)), ask.getRequestHeaders());
            switch (p) {
                case "/data": return disk.data.exists() ? answer(200, "application/json", new FileInputStream(disk.data), null) : say(404, "");
                case "/files": { String[] all = disk.images.list(); return say(200, new JSONArray(all == null ? new String[0] : all).toString()); }
                case "/new": { File f = disk.temp(u.getQueryParameter("id")); return f.exists() ? answer(200, "application/octet-stream", new FileInputStream(f), null) : say(404, ""); }
                case "/keep": return say(disk.keep(u.getQueryParameter("id"), u.getQueryParameter("name")), "");
                default: return page(p);
            }
        } catch (Exception e) { return say(404, ""); }
    }

    private WebResourceResponse page(String p) throws IOException {
        String name = p.equals("/") ? "index.html" : p.equals("/manage") ? "manage.html" : p.startsWith("/f/") && p.indexOf('/', 3) < 0 ? "feed.html" : p.substring(1);
        if (name.contains("..")) return say(404, "");
        InputStream in;
        try { in = app.getAssets().open("app/" + name); } catch (IOException e) { return say(404, ""); }
        Map<String, String> h = new HashMap<>();
        if (name.endsWith(".html")) h.put("Content-Security-Policy", POLICY);
        return answer(200, type(name), in, h);
    }

    /** Videos are asked for in pieces, which is what lets them start right away and jump around. */
    private WebResourceResponse file(File f, Map<String, String> asked) throws IOException {
        if (f == null || !f.exists()) return say(404, "");
        Map<String, String> h = new HashMap<>();
        h.put("Accept-Ranges", "bytes");
        String range = null;
        if (asked != null) for (Map.Entry<String, String> e : asked.entrySet()) if ("range".equalsIgnoreCase(e.getKey())) range = e.getValue();
        Matcher m = RANGE.matcher(range == null ? "" : range);
        long size = f.length();
        if (!m.matches()) { h.put("Content-Length", String.valueOf(size)); return answer(200, type(f.getName()), new FileInputStream(f), h); }
        long from = Long.parseLong(m.group(1)), to = m.group(2).isEmpty() ? size - 1 : Math.min(size - 1, Long.parseLong(m.group(2)));
        if (from > to) { h.put("Content-Range", "bytes */" + size); return answer(416, type(f.getName()), new ByteArrayInputStream(new byte[0]), h); }
        h.put("Content-Range", "bytes " + from + "-" + to + "/" + size);
        h.put("Content-Length", String.valueOf(to - from + 1));
        return answer(206, type(f.getName()), new Piece(f, from), h);
    }

    /**
     * A file from some point on. For a piece of a file, WebView counts how much there is and then skips
     * to the start by itself. So this says it's the whole file, and lets that first skip land where it
     * already is. A WebView that doesn't skip gets the right bytes too.
     */
    private static final class Piece extends InputStream {
        private final FileInputStream in;
        private final long from, size;
        private boolean moved;
        Piece(File f, long from) throws IOException { in = new FileInputStream(f); this.from = from; size = f.length(); in.getChannel().position(from); }
        @Override public int available() throws IOException { return moved ? in.available() : (int) Math.min(Integer.MAX_VALUE, size); }
        @Override public long skip(long n) throws IOException { if (!moved && n == from) { moved = true; return n; } moved = true; return in.skip(n); }
        @Override public int read() throws IOException { moved = true; return in.read(); }
        @Override public int read(byte[] b, int at, int n) throws IOException { moved = true; return in.read(b, at, n); }
        @Override public void close() throws IOException { in.close(); }
    }

    private static WebResourceResponse say(int status, String text) { return answer(status, "text/plain", new ByteArrayInputStream(text.getBytes(StandardCharsets.UTF_8)), null); }
    private static WebResourceResponse answer(int status, String type, InputStream in, Map<String, String> more) {
        Map<String, String> h = more == null ? new HashMap<>() : more;
        h.put("Cache-Control", "no-store");
        h.put("X-Content-Type-Options", "nosniff");
        String why = status == 200 ? "OK" : status == 206 ? "Partial Content" : "No";
        return new WebResourceResponse(type, type.startsWith("text/") || type.endsWith("json") ? "utf-8" : null, status, why, h, in);
    }

    /** Links to other sites open in your browser, and only when you tap them. */
    @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest ask) {
        Uri u = ask.getUrl();
        if ("https".equals(u.getScheme()) && HOST.equals(u.getHost())) return false;
        if (ask.hasGesture()) window.visit(u);
        return true;
    }
    /** Android sometimes stops the part that draws pages, to free up memory. Then the app starts over where you were. */
    @Override public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) { window.startOver(); return true; }
}
