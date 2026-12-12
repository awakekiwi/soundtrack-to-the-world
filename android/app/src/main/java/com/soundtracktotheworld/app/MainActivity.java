package com.soundtracktotheworld.app;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        // Our own plugins (casting, opening other apps); the others register themselves
        registerPlugin(StwCastPlugin.class);
        registerPlugin(StwAppsPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
