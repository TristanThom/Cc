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
import java.util.Calendar;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;

/**
 * Goal-planning reminders, posted with the app closed:
 *  - Sunday 6 PM: plan next week's daily goals.
 *  - The last day of a month, 6 PM: set next month's goals.
 *  - Dec 30, 6 PM: set next year's goals (the yearly goal resets on Dec 31).
 * The app sends which upcoming periods already have goals ("w2026-12-21", "m2027-01",
 * "y2027"); those are skipped. One inexact alarm is kept for the next of these evenings.
 * Times are the phone's local time.
 */
public final class GoalPrompts {

    private static final String PREFS = "goal_prompts";
    static final String CHANNEL = "goal_prompts";
    static final int ID = 4104;
    private static final int REQUEST = 3;
    private static final int HOUR = 18;

    private GoalPrompts() {}

    private static SharedPreferences prefs(Context c) {
        return c.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    /** From the app: whether goals are on and which upcoming periods are already planned. */
    static void configure(Context c, boolean enabled, String[] doneKeys) {
        Set<String> done = new HashSet<>();
        if (doneKeys != null) for (String k : doneKeys) if (k != null) done.add(k);
        prefs(c).edit().putBoolean("enabled", enabled).putStringSet("done", done).apply();
        // The reminder for a period that just got planned is no longer needed.
        if (!enabled || allDueDone(c, Calendar.getInstance())) NotificationManagerCompat.from(c).cancel(ID);
        schedule(c);
    }

    /** Sets the alarm for the next planning evening (or cancels it when goals are off). */
    static void schedule(Context c) {
        AlarmManager am = c.getSystemService(AlarmManager.class);
        PendingIntent pi = alarmIntent(c);
        am.cancel(pi);
        if (!prefs(c).getBoolean("enabled", true)) return;
        long at = nextEvening(Calendar.getInstance());
        am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi);
    }

    private static PendingIntent alarmIntent(Context c) {
        Intent i = new Intent(c, Receiver.class);
        return PendingIntent.getBroadcast(c, REQUEST, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    /** The next Sunday, month's last day or Dec 30 at 6 PM, strictly after `now`. */
    static long nextEvening(Calendar now) {
        Calendar d = (Calendar) now.clone();
        d.set(Calendar.HOUR_OF_DAY, HOUR);
        d.set(Calendar.MINUTE, 0);
        d.set(Calendar.SECOND, 0);
        d.set(Calendar.MILLISECOND, 0);
        for (int i = 0; i < 40; i++) {
            if (d.getTimeInMillis() > now.getTimeInMillis() && (isSunday(d) || isLastDayOfMonth(d) || isDec30(d))) return d.getTimeInMillis();
            d.add(Calendar.DAY_OF_MONTH, 1);
        }
        return d.getTimeInMillis();
    }

    private static boolean isSunday(Calendar d) {
        return d.get(Calendar.DAY_OF_WEEK) == Calendar.SUNDAY;
    }

    private static boolean isLastDayOfMonth(Calendar d) {
        return d.get(Calendar.DAY_OF_MONTH) == d.getActualMaximum(Calendar.DAY_OF_MONTH);
    }

    private static boolean isDec30(Calendar d) {
        return d.get(Calendar.MONTH) == Calendar.DECEMBER && d.get(Calendar.DAY_OF_MONTH) == 30;
    }

    private static String nextWeekKey(Calendar today) {
        Calendar m = (Calendar) today.clone();
        do m.add(Calendar.DAY_OF_MONTH, 1); while (m.get(Calendar.DAY_OF_WEEK) != Calendar.MONDAY);
        return String.format(Locale.US, "w%04d-%02d-%02d", m.get(Calendar.YEAR), m.get(Calendar.MONTH) + 1, m.get(Calendar.DAY_OF_MONTH));
    }

    private static String nextMonthKey(Calendar today) {
        Calendar m = (Calendar) today.clone();
        m.set(Calendar.DAY_OF_MONTH, 1);
        m.add(Calendar.MONTH, 1);
        return String.format(Locale.US, "m%04d-%02d", m.get(Calendar.YEAR), m.get(Calendar.MONTH) + 1);
    }

    private static String nextYearKey(Calendar today) {
        return String.format(Locale.US, "y%04d", today.get(Calendar.YEAR) + 1);
    }

    /** True when nothing due today still needs planning. */
    private static boolean allDueDone(Context c, Calendar today) {
        return dueText(c, today) == null;
    }

    /** What to ask for today, or null: next year, next month, next week's days. */
    private static String[] dueText(Context c, Calendar today) {
        Set<String> done = prefs(c).getStringSet("done", new HashSet<>());
        boolean week = isSunday(today) && !done.contains(nextWeekKey(today));
        boolean month = isLastDayOfMonth(today) && !done.contains(nextMonthKey(today));
        boolean year = isDec30(today) && !done.contains(nextYearKey(today));
        if (year) {
            int y = today.get(Calendar.YEAR) + 1;
            return new String[] { "Set your " + y + " goals", "A new year starts tomorrow. Set your earnings and net goals for " + y + "." };
        }
        if (month) {
            Calendar m = (Calendar) today.clone();
            m.set(Calendar.DAY_OF_MONTH, 1);
            m.add(Calendar.MONTH, 1);
            String name = m.getDisplayName(Calendar.MONTH, Calendar.LONG, Locale.US);
            return new String[] { "Set your goals for " + name, name + " starts tomorrow." + (week ? " Plan next week's daily goals too." : "") };
        }
        if (week) return new String[] { "Plan next week's goals", "Set what you want to make each day this week." };
        return null;
    }

    public static class Receiver extends BroadcastReceiver {
        @Override
        public void onReceive(Context c, Intent intent) {
            try {
                if (prefs(c).getBoolean("enabled", true)) {
                    String[] t = dueText(c, Calendar.getInstance());
                    if (t != null) post(c, t[0], t[1]);
                }
            } finally {
                schedule(c);
            }
        }
    }

    private static void post(Context c, String title, String text) {
        try {
            if (Build.VERSION.SDK_INT >= 26) {
                NotificationChannel ch = new NotificationChannel(CHANNEL, "Goal planning", NotificationManager.IMPORTANCE_DEFAULT);
                ch.setDescription("Sunday evening for next week's daily goals, and the evening before a new month or year.");
                c.getSystemService(NotificationManager.class).createNotificationChannel(ch);
            }
            Intent open = new Intent(c, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
            PendingIntent tap = PendingIntent.getActivity(c, 4, open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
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
            NotificationManagerCompat.from(c).notify(ID, b.build());
        } catch (SecurityException ignored) {
            // Notifications are turned off for the app; nothing to show.
        }
    }
}
