package com.zombeatz.zomsfeed;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.ComponentName;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.content.res.Configuration;
import android.graphics.Color;
import android.graphics.Insets;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.Looper;
import android.provider.MediaStore;
import android.view.HapticFeedbackConstants;
import android.view.View;
import android.view.ViewTreeObserver;
import android.view.Window;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebMessage;
import android.webkit.WebMessagePort;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.window.OnBackInvokedDispatcher;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * One window that shows the pages in app/. This side does what a page can't: it goes online (Net), keeps
 * files (Disk), and hands things to and from other apps. It talks to the engine over a direct line.
 */
public final class MainActivity extends Activity {
    private static final int SAVE_BACKUP = 1, PICK_FILE = 2;
    private static final long BIGGEST = 60_000_000, KEEP_TRYING = 15 * 60_000;

    private final Handler ui = new Handler(Looper.getMainLooper());
    private final ExecutorService jobs = Executors.newSingleThreadExecutor();
    private final HandlerThread lineThread = new HandlerThread("engine line");
    private Handler lineHandler;
    private WebMessagePort line;
    private WebView web;
    private Disk disk;
    private Net net;
    private Intent waiting;                    // something shared before the engine was ready
    private boolean shown, started;
    private String online = "off", backup;
    private ValueCallback<Uri[]> picking;
    private ConnectivityManager.NetworkCallback watcher;
    private int nth;

    @SuppressLint("SetJavaScriptEnabled")
    @Override protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        disk = new Disk(getApplicationContext());
        net = new Net(disk, version());
        lineThread.start();
        lineHandler = new Handler(lineThread.getLooper());
        // Not again when Android only brings the app back after closing it in the background.
        waiting = saved == null && (getIntent().getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) == 0 ? getIntent() : null;

        if ((getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0) WebView.setWebContentsDebuggingEnabled(true);
        web = new WebView(this);
        web.setBackgroundColor(Color.TRANSPARENT);
        web.setOverScrollMode(View.OVER_SCROLL_NEVER);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);          // the theme, and where you were in the feed
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setGeolocationEnabled(false);
        s.setSupportZoom(false);
        s.setTextZoom(Math.round(100 * getResources().getConfiguration().fontScale));
        web.setWebViewClient(new Pages(this, disk));
        web.setWebChromeClient(new Chooser());
        web.addJavascriptInterface(new Phone(), "Phone");
        setContentView(web);
        fitScreen();
        watchBack();
        watchNetwork();
        // Android's opening picture stays up until there's something to show.
        web.getViewTreeObserver().addOnPreDrawListener(new ViewTreeObserver.OnPreDrawListener() {
            @Override public boolean onPreDraw() { if (shown) web.getViewTreeObserver().removeOnPreDrawListener(this); return shown; }
        });
        ui.postDelayed(this::show, 4000);
        web.loadUrl(Pages.HOME + "/");
    }

    private String version() { try { return getPackageManager().getPackageInfo(getPackageName(), 0).versionName; } catch (PackageManager.NameNotFoundException e) { return "0"; } }
    private void show() { shown = true; if (web != null) web.invalidate(); }
    /** Runs a bit of script in the frame around the pages (shell.js). */
    private void run(String js) { ui.post(() -> { if (web != null) web.evaluateJavascript(js, null); }); }
    private void tell(String message) { run("ZF.tell({say:" + JSONObject.quote(message) + "})"); }

    // ---- the line to the engine ----
    private void openLine() {
        WebMessagePort[] ends = web.createWebMessageChannel();
        ends[0].setWebMessageCallback(new WebMessagePort.WebMessageCallback() {
            @Override public void onMessage(WebMessagePort port, WebMessage m) { if (m.getData() != null) heard(m.getData()); }
        }, lineHandler);
        lineHandler.post(() -> line = ends[0]);
        web.postWebMessage(new WebMessage("line", new WebMessagePort[] { ends[1] }), Uri.parse(Pages.HOME));
        send("net", online);
    }
    private void send(String verb, String text) {
        lineHandler.post(() -> { if (line != null) try { line.postMessage(new WebMessage(verb + "\n" + text)); } catch (IllegalStateException e) { line = null; } });
    }
    private void heard(String text) {
        int cut = text.indexOf('\n');
        String verb = text.substring(0, cut), rest = text.substring(cut + 1);
        switch (verb) {
            case "get": try { net.get(new JSONObject(rest), r -> send("got", r.toString())); } catch (JSONException never) { } break;
            case "save": disk.save(rest, how -> send("saved", how)); break;
            case "drop": disk.drop(rest); break;
            case "forget": disk.forget(rest); break;
            case "bad": disk.setAside(); break;
            case "tidy": disk.clean(KEEP_TRYING); break;
        }
    }

    // ---- what the pages can ask the phone to do ----
    private final class Phone {
        @JavascriptInterface public void ready() { ui.post(MainActivity.this::openLine); }
        @JavascriptInterface public void started() { ui.post(() -> { started = true; show(); if (waiting != null) receive(waiting); waiting = null; }); }
        @JavascriptInterface public void stuck() { ui.post(MainActivity.this::show); }
        @JavascriptInterface public void theme(boolean light) { ui.post(() -> bars(light)); }
        @JavascriptInterface public void awake(boolean on) { ui.post(() -> { if (on) getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON); else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON); }); }
        @JavascriptInterface public void tick() { ui.post(() -> web.performHapticFeedback(Build.VERSION.SDK_INT >= 30 ? HapticFeedbackConstants.CONFIRM : HapticFeedbackConstants.VIRTUAL_KEY)); }
        @JavascriptInterface public void copy(String text) { ui.post(() -> getSystemService(ClipboardManager.class).setPrimaryClip(ClipData.newPlainText("Zom’s Feed", text))); }
        @JavascriptInterface public void share(String name, String text) { ui.post(() -> shareOut(name, text)); }
        @JavascriptInterface public void save(String names) { jobs.execute(() -> toGallery(names)); }
        @JavascriptInterface public void backup(String text) { ui.post(() -> {
            backup = text;
            open(new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("application/json").putExtra(Intent.EXTRA_TITLE, "zoms-feed-backup-" + LocalDate.now() + ".json"), SAVE_BACKUP);
        }); }
    }
    private void open(Intent i, int code) {
        try { if (code == 0) startActivity(i); else startActivityForResult(i, code); }
        catch (ActivityNotFoundException | SecurityException e) { tell("There’s no app on this phone that can do that."); if (picking != null) { picking.onReceiveValue(null); picking = null; } }
    }
    void visit(Uri u) { if ("https".equals(u.getScheme()) || "http".equals(u.getScheme())) open(new Intent(Intent.ACTION_VIEW, u).addCategory(Intent.CATEGORY_BROWSABLE), 0); }

    private void shareOut(String name, String text) {
        Intent i = new Intent(Intent.ACTION_SEND);
        File f = disk.image(name);
        if (f != null && f.exists()) {
            Uri u = Shared.link(name);
            i.setType(Pages.type(name)).putExtra(Intent.EXTRA_STREAM, u).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            i.setClipData(ClipData.newRawUri(null, u));
        } else i.setType("text/plain");
        if (!text.isEmpty()) i.putExtra(Intent.EXTRA_TEXT, text);
        open(Intent.createChooser(i, null).putExtra(Intent.EXTRA_EXCLUDE_COMPONENTS, new ComponentName[] { getComponentName() }), 0);
    }

    /** Copies pictures and videos to the gallery, in an album called Zom's Feed. Needs no permission. */
    private void toGallery(String names) {
        int good = 0, bad = 0;
        try {
            JSONArray all = new JSONArray(names);
            for (int i = 0; i < all.length(); i++) {
                String name = all.getString(i), type = Pages.type(name);
                File f = disk.image(name);
                if (f == null || !f.exists()) { bad++; continue; }
                boolean video = type.startsWith("video/");
                ContentValues v = new ContentValues();
                v.put(MediaStore.MediaColumns.DISPLAY_NAME, "zoms-feed-" + name);
                v.put(MediaStore.MediaColumns.MIME_TYPE, type);
                v.put(MediaStore.MediaColumns.RELATIVE_PATH, (video ? Environment.DIRECTORY_MOVIES : Environment.DIRECTORY_PICTURES) + "/Zom's Feed");
                v.put(MediaStore.MediaColumns.IS_PENDING, 1);
                ContentResolver r = getContentResolver();
                Uri to = r.insert(video ? MediaStore.Video.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY) : MediaStore.Images.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY), v);
                if (to == null) { bad++; continue; }
                try (InputStream in = new FileInputStream(f); OutputStream out = r.openOutputStream(to)) { copy(in, out, Long.MAX_VALUE); }
                catch (IOException e) { r.delete(to, null, null); bad++; continue; }
                v.clear();
                v.put(MediaStore.MediaColumns.IS_PENDING, 0);
                r.update(to, v, null, null);
                good++;
            }
        } catch (JSONException | RuntimeException e) { bad++; }
        tell(bad > 0 ? good > 0 ? "Saved " + good + " to your gallery. " + bad + " didn’t work." : "Couldn’t save that to your gallery." : good == 1 ? "Saved to your gallery" : "Saved " + good + " to your gallery");
    }
    private static boolean copy(InputStream in, OutputStream out, long most) throws IOException {
        byte[] some = new byte[65536];
        long size = 0;
        for (int n; (n = in.read(some)) != -1; ) { size += n; if (size > most) return false; out.write(some, 0, n); }
        return true;
    }

    // ---- things shared from other apps ----
    @Override protected void onNewIntent(Intent i) { super.onNewIntent(i); if (started) receive(i); else waiting = i; }
    private void receive(Intent i) {
        String action = i.getAction();
        if (!Intent.ACTION_SEND.equals(action) && !Intent.ACTION_SEND_MULTIPLE.equals(action)) return;
        CharSequence said = i.getCharSequenceExtra(Intent.EXTRA_TEXT);
        String text = said == null ? "" : said.toString().trim();
        List<Uri> files = new ArrayList<>();
        ClipData clip = i.getClipData();
        if (clip != null) for (int n = 0; n < Math.min(30, clip.getItemCount()); n++) if (clip.getItemAt(n).getUri() != null) files.add(clip.getItemAt(n).getUri());
        if (files.isEmpty() && i.hasExtra(Intent.EXTRA_STREAM) && Intent.ACTION_SEND.equals(action)) { Uri one = i.getParcelableExtra(Intent.EXTRA_STREAM); if (one != null) files.add(one); }
        if (files.isEmpty()) {
            // Apps often put some words in front of the link.
            java.util.regex.Matcher m = android.util.Patterns.WEB_URL.matcher(text);
            String link = null;
            while (m.find()) if (m.group().startsWith("http")) { link = m.group(); break; }
            if (link != null) run("ZF.link(" + JSONObject.quote(link) + ")"); else tell("There’s no link or picture in that.");
            return;
        }
        jobs.execute(() -> {
            JSONArray ids = new JSONArray();
            for (Uri u : files) {
                // Only things another app handed over. A file address could point into this app's own storage.
                if (!ContentResolver.SCHEME_CONTENT.equals(u.getScheme()) || Shared.AUTHORITY.equals(u.getAuthority())) continue;
                String id = "in" + System.currentTimeMillis() + "x" + nth++;
                boolean ok = false;
                try (InputStream in = getContentResolver().openInputStream(u); OutputStream out = new FileOutputStream(disk.temp(id))) { ok = in != null && copy(in, out, BIGGEST); }
                catch (IOException | RuntimeException e) { }
                if (ok) ids.put(id); else disk.forget(id);
            }
            if (ids.length() == 0) { tell("Couldn’t read that. The limit is 60 MB."); return; }
            try { send("shared", new JSONObject().put("files", ids).put("text", text).toString()); } catch (JSONException never) { }
        });
    }

    // ---- picking and saving files ----
    private final class Chooser extends WebChromeClient {
        @Override public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> back, FileChooserParams p) {
            if (picking != null) picking.onReceiveValue(null);
            picking = back;
            open(new Intent(Intent.ACTION_GET_CONTENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*"), PICK_FILE);
            return true;
        }
        // Videos show nothing until they're ready, not Android's gray play button.
        @Override public android.graphics.Bitmap getDefaultVideoPoster() { return android.graphics.Bitmap.createBitmap(1, 1, android.graphics.Bitmap.Config.ARGB_8888); }
    }
    @Override protected void onActivityResult(int code, int result, Intent data) {
        Uri u = result == RESULT_OK && data != null ? data.getData() : null;
        if (code == PICK_FILE && picking != null) { picking.onReceiveValue(u == null ? null : new Uri[] { u }); picking = null; }
        if (code == SAVE_BACKUP && backup != null) {
            String text = backup;
            backup = null;
            if (u != null) jobs.execute(() -> {
                try (OutputStream out = getContentResolver().openOutputStream(u, "wt")) { out.write(text.getBytes(StandardCharsets.UTF_8)); tell("Backup saved"); }
                catch (IOException | RuntimeException e) { tell("Couldn’t save the backup there."); }
            });
        }
    }

    // ---- the screen ----
    /** The pages use the whole screen, and get told how much room the clock, camera, gesture bar and keyboard take. */
    private void fitScreen() {
        Window w = getWindow();
        if (Build.VERSION.SDK_INT >= 30) w.setDecorFitsSystemWindows(false);
        else w.getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_LAYOUT_STABLE | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION);
        w.setNavigationBarContrastEnforced(false);
        web.setOnApplyWindowInsetsListener((v, in) -> {
            int l, t, r, b;
            if (Build.VERSION.SDK_INT >= 30) {
                Insets i = in.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                l = i.left; t = i.top; r = i.right; b = i.bottom;
            } else { l = in.getSystemWindowInsetLeft(); t = in.getSystemWindowInsetTop(); r = in.getSystemWindowInsetRight(); b = in.getSystemWindowInsetBottom(); }
            insets = new int[] { t, r, b, l };
            tellInsets();
            return Build.VERSION.SDK_INT >= 30 ? WindowInsets.CONSUMED : in.consumeSystemWindowInsets();
        });
    }
    private int[] insets = new int[4];
    private void tellInsets() {
        float d = getResources().getDisplayMetrics().density;
        run("window.ZF&&ZF.insets(" + insets[0] / d + "," + insets[1] / d + "," + insets[2] / d + "," + insets[3] / d + ")");
    }
    private void bars(boolean light) {
        tellInsets();
        if (Build.VERSION.SDK_INT >= 30) {
            int both = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
            WindowInsetsController c = getWindow().getInsetsController();
            if (c != null) c.setSystemBarsAppearance(light ? both : 0, both);
        } else {
            View v = getWindow().getDecorView();
            int both = View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
            v.setSystemUiVisibility(light ? v.getSystemUiVisibility() | both : v.getSystemUiVisibility() & ~both);
        }
    }
    @Override public void onConfigurationChanged(Configuration c) {
        getTheme().applyStyle(R.style.App, true); // the pages follow the phone's light or dark theme through this
        getWindow().setBackgroundDrawableResource(R.color.ground);
        web.getSettings().setTextZoom(Math.round(100 * c.fontScale));
        super.onConfigurationChanged(c);
    }

    // ---- the back button: closes what's open, then goes back a page, then leaves the app running ----
    private void watchBack() { if (Build.VERSION.SDK_INT >= 33) getOnBackInvokedDispatcher().registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_DEFAULT, this::back); }
    private void back() { if (web.canGoBack()) web.goBack(); else moveTaskToBack(true); }
    @SuppressLint("GestureBackNavigation")
    @Override public void onBackPressed() { back(); }

    // ---- the internet connection ----
    private void watchNetwork() {
        ConnectivityManager m = getSystemService(ConnectivityManager.class);
        watcher = new ConnectivityManager.NetworkCallback() {
            @Override public void onCapabilitiesChanged(Network n, NetworkCapabilities c) { now(c.hasCapability(NetworkCapabilities.NET_CAPABILITY_NOT_METERED) ? "wifi" : "metered"); }
            @Override public void onLost(Network n) { now("off"); }
            private void now(String s) { ui.post(() -> { if (!s.equals(online)) { online = s; send("net", s); } }); }
        };
        m.registerDefaultNetworkCallback(watcher);
    }

    // ---- coming and going ----
    @Override protected void onStart() { super.onStart(); web.onResume(); send("back", ""); }
    @Override protected void onStop() { send("away", ""); web.onPause(); super.onStop(); }
    void startOver() { recreate(); }
    @Override protected void onDestroy() {
        getSystemService(ConnectivityManager.class).unregisterNetworkCallback(watcher);
        net.close();
        jobs.shutdown();
        lineThread.quitSafely();
        ui.removeCallbacksAndMessages(null);
        WebView w = web;
        web = null;
        ((android.view.ViewGroup) w.getParent()).removeView(w);
        w.destroy();
        super.onDestroy();
    }
}
