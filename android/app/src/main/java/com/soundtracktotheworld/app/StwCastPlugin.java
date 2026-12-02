package com.soundtracktotheworld.app;

import android.net.Uri;
import android.view.ContextThemeWrapper;
import android.view.View;
import android.view.ViewGroup;
import androidx.mediarouter.app.MediaRouteButton;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.gms.cast.MediaInfo;
import com.google.android.gms.cast.MediaLoadRequestData;
import com.google.android.gms.cast.MediaMetadata;
import com.google.android.gms.cast.framework.CastButtonFactory;
import com.google.android.gms.cast.framework.CastContext;
import com.google.android.gms.cast.framework.CastSession;
import com.google.android.gms.cast.framework.SessionManager;
import com.google.android.gms.cast.framework.SessionManagerListener;
import com.google.android.gms.cast.framework.media.RemoteMediaClient;
import com.google.android.gms.common.images.WebImage;

/**
 * Casting for the app: open the speaker/TV picker, send a station to it,
 * stop, and tell the page when a cast starts or ends. (The website uses
 * Chrome's own Cast support instead; see src/lib/useCast.ts.)
 */
@CapacitorPlugin(name = "StwCast")
public class StwCastPlugin extends Plugin {
    private CastContext cast;
    private MediaRouteButton picker;

    private final SessionManagerListener<CastSession> listener = new SessionManagerListener<CastSession>() {
        @Override public void onSessionStarting(CastSession s) { emit("connecting", s); }
        @Override public void onSessionStarted(CastSession s, String id) { emit("connected", s); }
        @Override public void onSessionStartFailed(CastSession s, int error) { emit("idle", null); }
        @Override public void onSessionEnding(CastSession s) {}
        @Override public void onSessionEnded(CastSession s, int error) { emit("idle", null); }
        @Override public void onSessionResuming(CastSession s, String id) { emit("connecting", s); }
        @Override public void onSessionResumed(CastSession s, boolean wasSuspended) { emit("connected", s); }
        @Override public void onSessionResumeFailed(CastSession s, int error) { emit("idle", null); }
        @Override public void onSessionSuspended(CastSession s, int reason) {}
    };

    @Override
    public void load() {
        getActivity().runOnUiThread(() -> {
            try {
                cast = CastContext.getSharedInstance(getContext());
                cast.getSessionManager().addSessionManagerListener(listener, CastSession.class);
            } catch (Exception e) {
                cast = null; // No Google Play services: casting just isn't offered
            }
        });
    }

    private void emit(String state, CastSession s) {
        JSObject o = new JSObject();
        o.put("state", state);
        if (s != null && s.getCastDevice() != null) o.put("device", s.getCastDevice().getFriendlyName());
        notifyListeners("castState", o, true);
    }

    private CastSession session() {
        if (cast == null) return null;
        SessionManager m = cast.getSessionManager();
        return m.getCurrentCastSession();
    }

    @PluginMethod
    public void status(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            JSObject o = new JSObject();
            CastSession s = session();
            if (cast == null) o.put("state", "unavailable");
            else if (s != null && s.isConnected()) {
                o.put("state", "connected");
                if (s.getCastDevice() != null) o.put("device", s.getCastDevice().getFriendlyName());
            } else if (s != null && s.isConnecting()) o.put("state", "connecting");
            else o.put("state", "idle");
            call.resolve(o);
        });
    }

    /** Open Android's own speaker/TV picker */
    @PluginMethod
    public void show(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            if (cast == null) {
                call.reject("Casting needs Google Play services", "UNAVAILABLE");
                return;
            }
            try {
                if (picker == null) {
                    ContextThemeWrapper themed = new ContextThemeWrapper(getActivity(), androidx.mediarouter.R.style.Theme_MediaRouter);
                    picker = new MediaRouteButton(themed);
                    picker.setVisibility(View.INVISIBLE);
                    CastButtonFactory.setUpMediaRouteButton(getContext(), picker);
                    ViewGroup root = getActivity().findViewById(android.R.id.content);
                    root.addView(picker, new ViewGroup.LayoutParams(1, 1));
                }
                picker.performClick();
                call.resolve();
            } catch (Exception e) {
                call.reject("Couldn't open the speaker list", "UNAVAILABLE", e);
            }
        });
    }

    /** Play a station on the connected speaker/TV */
    @PluginMethod
    public void load(PluginCall call) {
        String url = call.getString("url");
        String type = call.getString("contentType", "audio/mpeg");
        String title = call.getString("title", "");
        String subtitle = call.getString("subtitle", "");
        String image = call.getString("image");
        getActivity().runOnUiThread(() -> {
            CastSession s = session();
            RemoteMediaClient client = s == null ? null : s.getRemoteMediaClient();
            if (client == null || url == null) {
                call.reject("Not connected to a speaker", "NOT_CONNECTED");
                return;
            }
            MediaMetadata meta = new MediaMetadata(MediaMetadata.MEDIA_TYPE_MUSIC_TRACK);
            meta.putString(MediaMetadata.KEY_TITLE, title);
            meta.putString(MediaMetadata.KEY_ARTIST, subtitle);
            meta.putString(MediaMetadata.KEY_ALBUM_TITLE, "Soundtrack to the World");
            if (image != null && image.startsWith("http")) meta.addImage(new WebImage(Uri.parse(image)));
            MediaInfo info = new MediaInfo.Builder(url)
                .setStreamType(MediaInfo.STREAM_TYPE_LIVE)
                .setContentType(type)
                .setMetadata(meta)
                .build();
            client.load(new MediaLoadRequestData.Builder().setMediaInfo(info).setAutoplay(true).build())
                .setResultCallback(r -> {
                    if (r.getStatus().isSuccess()) call.resolve();
                    else call.reject("The speaker couldn't play this station", "LOAD_FAILED");
                });
        });
    }

    /** Stop casting (the speaker goes quiet) */
    @PluginMethod
    public void stop(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            if (cast != null) cast.getSessionManager().endCurrentSession(true);
            call.resolve();
        });
    }
}
