package com.noamge.gymlog;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

public class TimerReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context c, Intent intent) {
        String a = intent.getAction();
        if (a == null) return;
        if (TimerEngine.A_END.equals(a)) { TimerEngine.phaseEnded(c); return; }
        // buttons: let the web app decide when it is alive (it also marks the set as done), else do it here
        String name = TimerEngine.A_MAIN.equals(a) ? "main" : TimerEngine.A_PLUS.equals(a) ? "plus" : "stop";
        if (!GymTimerPlugin.forward(name)) TimerEngine.actionNatively(c, a);
    }
}
