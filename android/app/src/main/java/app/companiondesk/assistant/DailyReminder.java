package app.companiondesk.assistant;

import android.app.*;
import android.content.*;
import android.os.Build;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import java.util.Calendar;

public final class DailyReminder extends BroadcastReceiver {
    private static final String KEY = "daily";
    static String time(Context c) { return c.getSharedPreferences(KEY, 0).getString("time", ""); }
    static void set(Context c, String clock) {
        c.getSharedPreferences(KEY, 0).edit().putString("time", clock).apply();
        AlarmManager alarms = (AlarmManager)c.getSystemService(Context.ALARM_SERVICE);
        PendingIntent alarm = PendingIntent.getBroadcast(c, 11, new Intent(c, DailyReminder.class), PendingIntent.FLAG_IMMUTABLE);
        alarms.cancel(alarm);
        if (clock.isEmpty()) { NotificationManagerCompat.from(c).cancel(11); return; }
        Calendar next = Calendar.getInstance();
        next.set(Calendar.HOUR_OF_DAY, Integer.parseInt(clock.substring(0,2)));
        next.set(Calendar.MINUTE, Integer.parseInt(clock.substring(3)));
        next.set(Calendar.SECOND, 0);
        if (next.getTimeInMillis() <= System.currentTimeMillis()) next.add(Calendar.DAY_OF_YEAR, 1);
        alarms.set(AlarmManager.RTC_WAKEUP, next.getTimeInMillis(), alarm);
    }
    @Override public void onReceive(Context c, Intent i) {
        String t = time(c);
        if (t.isEmpty()) return;
        set(c,t);
        if (i.getAction() != null || !NotificationManagerCompat.from(c).areNotificationsEnabled()) return;
        if (Build.VERSION.SDK_INT >= 26) c.getSystemService(NotificationManager.class)
            .createNotificationChannel(new NotificationChannel(KEY, "Daily reminder", NotificationManager.IMPORTANCE_LOW));
        PendingIntent open = PendingIntent.getActivity(c, 11, new Intent(c, MainActivity.class)
            .setAction("app.companiondesk.ASK"), PendingIntent.FLAG_IMMUTABLE);
        try {
            NotificationManagerCompat.from(c).notify(11, new NotificationCompat.Builder(c, KEY)
                .setSmallIcon(R.mipmap.ic_launcher).setContentTitle("CompanionDesk")
                .setContentText("Ready to review your day?").setAutoCancel(true).setSilent(true)
                .setContentIntent(open).build());
        } catch (SecurityException denied) { set(c,""); }
    }
}
