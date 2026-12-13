package com.waypoint.app;

import android.app.AlarmManager;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import java.text.DateFormat;
import java.util.Date;

/**
 * Uses the offers that offer tracking records to notice when the driver is working:
 *  - an offer arrives while no shift is running  -> "Start a shift?" notification;
 *  - no offers for a while during a shift          -> "Done driving? End shift?" notification.
 *
 * It only ever asks. Starting or ending a shift needs an odometer reading the phone can't
 * read, so the driver confirms it in the app. Works with the app closed: the offers come
 * from OfferCaptureService and the "no offers" check is an alarm handled by Receiver.
 */
public final class ShiftPrompts {

    private static final String PREFS = "shift_prompts";
    private static final String CHANNEL = "shift_prompts";
    static final int START_ID = 4102;
    static final int END_ID = 4103;
    /** Don't ask to start a shift again within this long of the last time we asked. */
    private static final long START_PROMPT_COOLDOWN = 2 * 3_600_000L;

    private ShiftPrompts() {}

    private static SharedPreferences prefs(Context c) {
        return c.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    /** Settings from the app: prompts on or off, and how many minutes without offers count as idle. */
    static void configure(Context c, boolean enabled, int idleMin) {
        prefs(c).edit().putBoolean("enabled", enabled).putInt("idleMin", Math.max(15, idleMin)).apply();
        if (!enabled) {
            cancelIdleCheck(c);
            NotificationManagerCompat.from(c).cancel(START_ID);
            NotificationManagerCompat.from(c).cancel(END_ID);
        } else if (prefs(c).getBoolean("active", false)) {
            scheduleIdleCheck(c);
        }
    }

    private static boolean on(Context c) {
        return prefs(c).getBoolean("enabled", true) && CaptureStore.enabled(c);
    }

    /** Called by ShiftNotifierPlugin whenever the app reports the running shift (or none). */
    static void setShift(Context c, boolean active, long startTs) {
        SharedPreferences p = prefs(c);
        boolean wasActive = p.getBoolean("active", false);
        long oldStart = p.getLong("startTs", 0);
        SharedPreferences.Editor e = p.edit().putBoolean("active", active).putLong("startTs", active ? startTs : 0);
        if (active && (!wasActive || oldStart != startTs)) {
            // A new shift: count idle time from its start until the first offer comes in.
            e.putLong("lastActivity", Math.max(startTs, System.currentTimeMillis() - 60_000L));
        }
        e.apply();
        if (active) {
            NotificationManagerCompat.from(c).cancel(START_ID);
            if (!wasActive || oldStart != startTs) scheduleIdleCheck(c);
        } else {
            cancelIdleCheck(c);
            NotificationManagerCompat.from(c).cancel(END_ID);
        }
    }

    /** Called by OfferStore for every offer that offer tracking records. */
    static void onOffer(Context c, Offer o) {
        if (!on(c)) return;
        long now = System.currentTimeMillis();
        long seen = Math.max(o.t, o.resolvedAt);
        if (seen <= 0) seen = now;
        // An accepted ride keeps the driver busy for the pickup and the trip.
        long busyUntil = Offer.ACCEPTED.equals(o.outcome) ? seen + (long) (o.pickupMin + o.tripMin) * 60_000L : seen;
        SharedPreferences p = prefs(c);
        if (busyUntil > p.getLong("lastActivity", 0)) p.edit().putLong("lastActivity", busyUntil).apply();

        if (p.getBoolean("active", false)) {
            NotificationManagerCompat.from(c).cancel(END_ID);
            scheduleIdleCheck(c);
            return;
        }
        if (now - p.getLong("lastStartPrompt", 0) < START_PROMPT_COOLDOWN) return;
        p.edit().putLong("lastStartPrompt", now).apply();
        String app = o.app == null || o.app.isEmpty() ? "a driver app" : o.app;
        post(c, START_ID, "Got a " + app + " offer. Start a shift?",
            "No shift is running in Waypoint. Tap to start one so these miles count.");
    }

    private static PendingIntent idleIntent(Context c) {
        Intent i = new Intent(c, Receiver.class);
        return PendingIntent.getBroadcast(c, 2, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    private static void scheduleIdleCheck(Context c) {
        if (!on(c)) return;
        SharedPreferences p = prefs(c);
        long at = p.getLong("lastActivity", System.currentTimeMillis()) + p.getInt("idleMin", 45) * 60_000L;
        at = Math.max(at, System.currentTimeMillis() + 60_000L);
        AlarmManager am = c.getSystemService(AlarmManager.class);
        if (Build.VERSION.SDK_INT >= 23) am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, idleIntent(c));
        else am.set(AlarmManager.RTC_WAKEUP, at, idleIntent(c));
    }

    private static void cancelIdleCheck(Context c) {
        c.getSystemService(AlarmManager.class).cancel(idleIntent(c));
    }

    private static void post(Context c, int id, String title, String text) {
        try {
            if (Build.VERSION.SDK_INT >= 26) {
                NotificationChannel ch = new NotificationChannel(CHANNEL, "Shift suggestions", NotificationManager.IMPORTANCE_DEFAULT);
                ch.setDescription("Suggests starting or ending a shift based on the offers Waypoint sees.");
                c.getSystemService(NotificationManager.class).createNotificationChannel(ch);
            }
            Intent open = new Intent(c, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
            PendingIntent tap = PendingIntent.getActivity(c, id, open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
            NotificationCompat.Builder b = new NotificationCompat.Builder(c, CHANNEL)
                .setSmallIcon(R.drawable.ic_stat_shift)
                .setContentTitle(title)
                .setContentText(text)
                .setStyle(new NotificationCompat.BigTextStyle().bigText(text))
                .setAutoCancel(true)
                .setCategory(NotificationCompat.CATEGORY_REMINDER)
                .setPriority(NotificationCompat.PRIORITY_DEFAULT)
                .setColor(0xFF0D9488)
                .setContentIntent(tap);
            NotificationManagerCompat.from(c).notify(id, b.build());
        } catch (SecurityException ignored) {
            // Notifications are off for the app.
        }
    }

    /** Fires after a stretch with no offers during a shift. */
    public static class Receiver extends BroadcastReceiver {
        @Override
        public void onReceive(Context c, Intent intent) {
            SharedPreferences p = prefs(c);
            if (!on(c) || !p.getBoolean("active", false)) return;
            long last = p.getLong("lastActivity", 0);
            long idleMs = p.getInt("idleMin", 45) * 60_000L;
            // A newer offer moved the deadline (allow a minute of alarm slack).
            if (System.currentTimeMillis() < last + idleMs - 60_000L) {
                scheduleIdleCheck(c);
                return;
            }
            String since = DateFormat.getTimeInstance(DateFormat.SHORT).format(new Date(Math.max(last, p.getLong("startTs", last))));
            post(c, END_ID, "Quiet since " + since + ". Done driving?",
                "Tap to end your shift in Waypoint. If you're still out there, just ignore this.");
        }
    }
}
