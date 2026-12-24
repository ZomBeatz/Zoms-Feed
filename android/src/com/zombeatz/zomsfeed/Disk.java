package com.zombeatz.zomsfeed;

import android.content.Context;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicReference;
import java.util.function.Consumer;
import java.util.regex.Pattern;

/** The app's own private storage: one file for your setup, and a folder of pictures. Other apps can't open it. */
final class Disk {
    static final Pattern NAME = Pattern.compile("[0-9a-f]{8,64}\\.(jpg|png|gif|webp|avif|mp4|webm)");
    private static final Pattern ID = Pattern.compile("[0-9a-z]{1,40}");

    final File data, images;
    private final File temp;
    private final ExecutorService line = Executors.newSingleThreadExecutor();
    private final AtomicReference<String> latest = new AtomicReference<>();

    Disk(Context app) {
        data = new File(app.getFilesDir(), "zoms-feed.json");
        images = images(app);
        temp = new File(app.getCacheDir(), "new");
        images.mkdirs(); temp.mkdirs();
        clean(0);
    }
    static File images(Context app) { return new File(app.getFilesDir(), "images"); }

    File image(String name) { return name != null && NAME.matcher(name).matches() ? new File(images, name) : null; }
    /** Where a download waits until the engine has decided whether to keep it. */
    File temp(String id) { return new File(temp, id != null && ID.matcher(id).matches() ? id : "none"); }

    /** Written next to the old file first and then swapped, so a crash never leaves half a file. */
    void save(String text, Consumer<String> back) {
        latest.set(text);
        line.execute(() -> {
            String t = latest.getAndSet(null);
            if (t == null) { back.accept("ok"); return; } // a newer one was already written
            File next = new File(data.getPath() + ".tmp");
            try {
                try (FileOutputStream out = new FileOutputStream(next)) { out.write(t.getBytes(StandardCharsets.UTF_8)); out.getFD().sync(); }
                if (!next.renameTo(data)) throw new IOException("Couldn’t swap the files");
                back.accept("ok");
            } catch (IOException e) { next.delete(); back.accept("full"); }
        });
    }
    /** Keeps an unreadable setup file for a person to look at. */
    void setAside() { data.renameTo(new File(data.getPath() + ".unreadable-" + System.currentTimeMillis())); }
    void drop(String name) { line.execute(() -> { File f = image(name); if (f != null) f.delete(); }); }
    void forget(String id) { temp(id).delete(); }

    /** Gives a download its lasting name. Answers with a web status code for the engine. */
    int keep(String id, String name) {
        File to = image(name), from = temp(id);
        if (to == null) return 400;
        if (to.exists()) { from.delete(); return 200; }
        if (!from.exists()) return 404;
        return from.renameTo(to) ? 200 : 507;
    }
    /** Downloads nobody wanted. */
    void clean(long olderThan) {
        File[] all = temp.listFiles();
        if (all != null) for (File f : all) if (f.lastModified() <= System.currentTimeMillis() - olderThan) f.delete();
    }
}
