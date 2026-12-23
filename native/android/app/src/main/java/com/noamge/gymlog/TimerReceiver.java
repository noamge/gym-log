package com.noamge.gymlog;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

public class TimerReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context c, Intent intent) {
        String a = intent.getAction();
        if (a == null) return;
        if (TimerEngine.A_END.equals(a)) {
            final PendingResult pr = goAsync();   // keep the process alive while the beep plays
            TimerEngine.phaseEnded(c);
            new android.os.Handler(android.os.Looper.getMainLooper()).postDelayed(pr::finish, 4000);
            return;
        }
        // buttons: let the web app decide when it is alive (it also marks the set as done), else do it here
        String name = TimerEngine.A_MAIN.equals(a) ? "main" : TimerEngine.A_PLUS.equals(a) ? "plus" : "stop";
        if (!GymTimerPlugin.forward(name)) TimerEngine.actionNatively(c, a);
    }
}
