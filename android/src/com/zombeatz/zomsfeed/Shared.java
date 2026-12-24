package com.zombeatz.zomsfeed;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.OpenableColumns;

import java.io.File;
import java.io.FileNotFoundException;

/** Lets the app you share a picture with read that one picture. Android only lets it in for the one you picked. */
public final class Shared extends ContentProvider {
    static final String AUTHORITY = "com.zombeatz.zomsfeed.pictures";
    static Uri link(String name) { return new Uri.Builder().scheme("content").authority(AUTHORITY).appendPath(name).build(); }

    private File find(Uri u) {
        String name = u.getLastPathSegment();
        if (name == null || !Disk.NAME.matcher(name).matches()) return null;
        File f = new File(Disk.images(getContext()), name);
        return f.exists() ? f : null;
    }
    @Override public boolean onCreate() { return true; }
    @Override public String getType(Uri u) { return Pages.type(String.valueOf(u.getLastPathSegment())); }
    @Override public ParcelFileDescriptor openFile(Uri u, String mode) throws FileNotFoundException {
        File f = find(u);
        if (f == null || !"r".equals(mode)) throw new FileNotFoundException();
        return ParcelFileDescriptor.open(f, ParcelFileDescriptor.MODE_READ_ONLY);
    }
    @Override public Cursor query(Uri u, String[] want, String where, String[] args, String sort) {
        File f = find(u);
        String[] cols = want == null ? new String[] { OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE } : want;
        MatrixCursor c = new MatrixCursor(cols, 1);
        if (f == null) return c;
        Object[] row = new Object[cols.length];
        for (int i = 0; i < cols.length; i++) row[i] = OpenableColumns.DISPLAY_NAME.equals(cols[i]) ? f.getName() : OpenableColumns.SIZE.equals(cols[i]) ? (Object) f.length() : null;
        c.addRow(row);
        return c;
    }
    @Override public Uri insert(Uri u, ContentValues v) { return null; }
    @Override public int delete(Uri u, String where, String[] args) { return 0; }
    @Override public int update(Uri u, ContentValues v, String where, String[] args) { return 0; }
}
