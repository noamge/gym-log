package com.noamge.gymlog;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.media.AudioAttributes;
import android.media.RingtoneManager;
import android.media.MediaPlayer;
import android.os.Build;
import android.os.SystemClock;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.widget.RemoteViews;

import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Native side of the workout timer. The web app sends a "plan": an ordered list of phases
 * (work / rest), each with the wall-clock time it ends. This class shows the running phase
 * as an ongoing notification with a live countdown, sets an alarm for its end, and on that
 * alarm rings and moves on to the next phase — so it keeps working with the screen off.
 */
public class TimerEngine {
    static final String CH_RUN = "timer_running";
    static final String CH_ALERT = "timer_alert2";
    static final int ID_RUN = 41;
    static final int ID_ALERT = 42;
    static final String PREFS = "gymtimer";
    static final String A_END = "com.noamge.gymlog.PHASE_END";
    static final String A_MAIN = "com.noamge.gymlog.MAIN";
    static final String A_PLUS = "com.noamge.gymlog.PLUS";
    static final String A_STOP = "com.noamge.gymlog.STOP";

    static void channels(Context c) {
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        if (nm.getNotificationChannel(CH_RUN) == null) {
            NotificationChannel run = new NotificationChannel(CH_RUN, "טיימר פעיל", NotificationManager.IMPORTANCE_LOW);
            run.setDescription("ספירה לאחור של עבודה ומנוחה");
            run.setShowBadge(false);
            run.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
            nm.createNotificationChannel(run);
        }
        if (nm.getNotificationChannel(CH_ALERT) == null) {
            NotificationChannel al = new NotificationChannel(CH_ALERT, "סוף שלב", NotificationManager.IMPORTANCE_HIGH);
            al.setDescription("צלצול ורטט בסוף עבודה או מנוחה");
            al.enableVibration(false);
            al.setSound(null, null);   // sound + vibration are played by ring() on the alarm stream
            al.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
            nm.createNotificationChannel(al);
            try { nm.deleteNotificationChannel("timer_alert"); } catch (Exception ignored) { }
        }
    }

    static SharedPreferences prefs(Context c) { return c.getSharedPreferences(PREFS, Context.MODE_PRIVATE); }

    static JSONArray plan(Context c) {
        try { return new JSONArray(prefs(c).getString("plan", "[]")); } catch (Exception e) { return new JSONArray(); }
    }

    static void savePlan(Context c, JSONArray p) { prefs(c).edit().putString("plan", p.toString()).apply(); }

    /** index of the phase running now, or -1 */
    static int current(JSONArray p) {
        long now = System.currentTimeMillis();
        for (int i = 0; i < p.length(); i++) {
            if (p.optJSONObject(i).optLong("endAt") > now) return i;
        }
        return -1;
    }

    static void setPlan(Context c, JSONArray p) {
        savePlan(c, p);
        refresh(c);
    }

    static void cancel(Context c) {
        savePlan(c, new JSONArray());
        AlarmManager am = c.getSystemService(AlarmManager.class);
        am.cancel(pi(c, A_END, 1));
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        nm.cancel(ID_RUN);
    }

    /** show the running phase and arm the alarm for its end */
    static void refresh(Context c) {
        channels(c);
        JSONArray p = plan(c);
        int i = current(p);
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        AlarmManager am = c.getSystemService(AlarmManager.class);
        if (i < 0) { nm.cancel(ID_RUN); am.cancel(pi(c, A_END, 1)); return; }
        JSONObject ph = p.optJSONObject(i);
        long endAt = ph.optLong("endAt");
        boolean work = "work".equals(ph.optString("mode"));

        Notification.Builder b = new Notification.Builder(c, CH_RUN)
                .setSmallIcon(R.drawable.ic_stat_timer)
                .setContentTitle(ph.optString("title"))
                .setContentText(ph.optString("body"))
                .setWhen(endAt).setShowWhen(true)
                .setUsesChronometer(true)
                .setChronometerCountDown(true)
                .setOngoing(true).setOnlyAlertOnce(true)
                .setCategory(Notification.CATEGORY_STOPWATCH)
                .setVisibility(Notification.VISIBILITY_PUBLIC)
                .setColor(work ? Color.parseColor("#1F7A4D") : Color.parseColor("#2753C9"))
                .setColorized(true)
                .setContentIntent(openApp(c));
        RemoteViews rv = new RemoteViews(c.getPackageName(), R.layout.notif_timer);
        rv.setTextViewText(R.id.t_title, ph.optString("title"));
        rv.setTextViewText(R.id.t_body, ph.optString("body"));
        long left = Math.max(0, endAt - System.currentTimeMillis());
        rv.setChronometer(R.id.t_chrono, SystemClock.elapsedRealtime() + left, null, true);
        rv.setChronometerCountDown(R.id.t_chrono, true);
        b.setStyle(new Notification.DecoratedCustomViewStyle()).setCustomContentView(rv);
        String main = ph.optString("main", "");
        if (!main.isEmpty()) b.addAction(new Notification.Action.Builder(null, main, pi(c, A_MAIN, 2)).build());
        b.addAction(new Notification.Action.Builder(null, "+15 שנ׳", pi(c, A_PLUS, 3)).build());
        b.addAction(new Notification.Action.Builder(null, "עצור", pi(c, A_STOP, 4)).build());
        try { nm.notify(ID_RUN, b.build()); } catch (SecurityException ignored) { }

        PendingIntent end = pi(c, A_END, 1);
        try {
            if (Build.VERSION.SDK_INT >= 31 && !am.canScheduleExactAlarms()) {
                am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, endAt, end);
            } else {
                am.setAlarmClock(new AlarmManager.AlarmClockInfo(endAt, openApp(c)), end);
            }
        } catch (SecurityException e) {
            am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, endAt, end);
        }
    }

    /** alarm fired: ring for every phase that has ended since the last check, then show the next */
    static void phaseEnded(Context c) {
        JSONArray p = plan(c);
        long now = System.currentTimeMillis();
        int done = prefs(c).getInt("rung", -1);
        String msg = null;
        int last = -1;
        for (int i = 0; i < p.length(); i++) {
            JSONObject ph = p.optJSONObject(i);
            if (ph.optLong("endAt") <= now + 500 && i > done) { msg = ph.optString("alert", "המנוחה נגמרה"); last = i; }
        }
        if (msg != null) {
            prefs(c).edit().putInt("rung", last).apply();
            ring(c, msg, current(p) < 0);
        }
        refresh(c);
    }

    static void ring(Context c, String msg, boolean finished) {
        channels(c);
        playAlarm(c);
        Notification.Builder b = new Notification.Builder(c, CH_ALERT)
                .setSmallIcon(R.drawable.ic_stat_timer)
                .setContentTitle(msg)
                .setContentText(finished ? "הטיימר הסתיים" : "הטיימר ממשיך לשלב הבא")
                .setCategory(Notification.CATEGORY_ALARM)
                .setVisibility(Notification.VISIBILITY_PUBLIC)
                .setAutoCancel(true)
                .setTimeoutAfter(30000)
                .setContentIntent(openApp(c));
        try { c.getSystemService(NotificationManager.class).notify(ID_ALERT, b.build()); } catch (SecurityException ignored) { }
    }

    /** short beep on the ALARM stream (plays in silent mode) + vibration */
    static void playAlarm(Context c) {
        try {
            AudioAttributes aa = new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build();
            MediaPlayer mp = new MediaPlayer();
            mp.setAudioAttributes(aa);
            mp.setDataSource(c, RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION));
            mp.setOnCompletionListener(MediaPlayer::release);
            mp.prepare();
            mp.start();
        } catch (Exception ignored) { }
        try {
            Vibrator v = c.getSystemService(Vibrator.class);
            if (v != null) v.vibrate(VibrationEffect.createWaveform(new long[]{0, 400, 200, 400, 200, 400}, -1),
                    new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).build());
        } catch (Exception ignored) { }
    }

    /** shift the running phase and everything after it */
    static void shift(Context c, long deltaMs) {
        JSONArray p = plan(c);
        int i = current(p);
        if (i < 0) return;
        try {
            for (int j = i; j < p.length(); j++) {
                JSONObject ph = p.getJSONObject(j);
                ph.put("endAt", ph.getLong("endAt") + deltaMs);
            }
        } catch (Exception ignored) { }
        savePlan(c, p);
    }

    /** handle a notification button when the web app is not running */
    static void actionNatively(Context c, String action) {
        JSONArray p = plan(c);
        int i = current(p);
        if (A_STOP.equals(action) || i < 0) { cancel(c); return; }
        if (A_PLUS.equals(action)) { shift(c, 15000); }
        else if (A_MAIN.equals(action)) {
            long left = p.optJSONObject(i).optLong("endAt") - System.currentTimeMillis();
            prefs(c).edit().putInt("rung", i).apply();   // skipped, so don't ring for it
            shift(c, -left);
        }
        refresh(c);
    }

    static PendingIntent pi(Context c, String action, int code) {
        Intent it = new Intent(c, TimerReceiver.class).setAction(action);
        return PendingIntent.getBroadcast(c, code, it, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    static PendingIntent openApp(Context c) {
        Intent it = new Intent(c, MainActivity.class).setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        return PendingIntent.getActivity(c, 9, it, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }
}
