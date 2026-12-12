package com.soundtracktotheworld.app;

import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Opens another app on the phone by its package name (for "Ask Shazam"),
 * or its Play Store page when it isn't installed. The package must also be
 * listed under <queries> in AndroidManifest.xml for Android 11+ to see it.
 */
@CapacitorPlugin(name = "StwApps")
public class StwAppsPlugin extends Plugin {
    @PluginMethod
    public void open(PluginCall call) {
        String pkg = call.getString("package");
        if (pkg == null || pkg.isEmpty()) {
            call.reject("No app named");
            return;
        }
        JSObject ret = new JSObject();
        PackageManager pm = getContext().getPackageManager();
        Intent launch = pm.getLaunchIntentForPackage(pkg);
        try {
            if (launch != null) {
                launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                getContext().startActivity(launch);
                ret.put("opened", "app");
            } else {
                openStore(pkg);
                ret.put("opened", "store");
            }
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("Couldn't open it", e);
        }
    }

    private void openStore(String pkg) {
        Intent store = new Intent(Intent.ACTION_VIEW, Uri.parse("market://details?id=" + pkg));
        store.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        try {
            getContext().startActivity(store);
        } catch (ActivityNotFoundException e) {
            Intent web = new Intent(Intent.ACTION_VIEW, Uri.parse("https://play.google.com/store/apps/details?id=" + pkg));
            web.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(web);
        }
    }
}
