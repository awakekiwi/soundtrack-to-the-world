package com.soundtracktotheworld.app;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        // Our own plugin (casting); the others register themselves
        registerPlugin(StwCastPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
