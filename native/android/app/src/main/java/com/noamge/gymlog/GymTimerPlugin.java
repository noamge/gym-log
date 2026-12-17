package com.noamge.gymlog;

import android.Manifest;
import android.content.pm.PackageManager;
import android.os.Build;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONArray;

@CapacitorPlugin(name = "GymTimer")
public class GymTimerPlugin extends Plugin {
    private static GymTimerPlugin instance;

    @Override
    public void load() {
        instance = this;
        TimerEngine.channels(getContext());
        if (Build.VERSION.SDK_INT >= 33 && getContext().checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            getActivity().requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, 77);
        }
    }

    @Override
    protected void handleOnDestroy() { if (instance == this) instance = null; }

    /** true when the web app is listening and took the button press */
    static boolean forward(String action) {
        GymTimerPlugin p = instance;
        if (p == null || !p.hasListeners("action")) return false;
        JSObject o = new JSObject();
        o.put("action", action);
        p.notifyListeners("action", o, true);
        return true;
    }

    @PluginMethod
    public void schedule(PluginCall call) {
        JSArray phases = call.getArray("phases");
        try {
            JSONArray p = new JSONArray(phases == null ? "[]" : phases.toString());
            TimerEngine.prefs(getContext()).edit().putInt("rung", -1).apply();
            TimerEngine.setPlan(getContext(), p);
            call.resolve();
        } catch (Exception e) { call.reject("bad plan", e); }
    }

    @PluginMethod
    public void cancel(PluginCall call) {
        TimerEngine.cancel(getContext());
        call.resolve();
    }

    @PluginMethod
    public void status(PluginCall call) {
        JSObject o = new JSObject();
        o.put("native", true);
        o.put("notifications", Build.VERSION.SDK_INT < 33 || getContext().checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED);
        o.put("plan", TimerEngine.plan(getContext()).toString());
        call.resolve(o);
    }
}
