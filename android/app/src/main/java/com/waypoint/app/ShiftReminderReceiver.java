package com.waypoint.app;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;

/**
 * Posts the "still driving? end your shift" reminder when the alarm set by
 * ShiftNotifierPlugin goes off. Runs without the app being open.
 */
public class ShiftReminderReceiver extends BroadcastReceiver {

    static final String CHANNEL = "shift_reminder";
    static final int ID = 4101;
    static final String EXTRA_HOURS = "hours";

    @Override
    public void onReceive(Context c, Intent intent) {
        int hours = intent.getIntExtra(EXTRA_HOURS, 0);
        try {
            if (Build.VERSION.SDK_INT >= 26) {
                NotificationChannel ch = new NotificationChannel(CHANNEL, "End-shift reminder", NotificationManager.IMPORTANCE_DEFAULT);
                ch.setDescription("Asks if you're still driving after a long shift, in case you forgot to end it.");
                c.getSystemService(NotificationManager.class).createNotificationChannel(ch);
            }
            Intent open = new Intent(c, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
            PendingIntent tap = PendingIntent.getActivity(c, 1, open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
            String title = hours > 0 ? "On shift " + hours + " hours — still driving?" : "Still driving?";
            NotificationCompat.Builder b = new NotificationCompat.Builder(c, CHANNEL)
                .setSmallIcon(R.drawable.ic_stat_shift)
                .setContentTitle(title)
                .setContentText("If you're done, tap to end your shift so your miles stay right.")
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
