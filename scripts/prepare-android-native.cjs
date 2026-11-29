.apply();

            JSObject result = new JSObject();
            result.put("scheduled", true);
            result.put("count", count);
            call.resolve(result);

        } catch (Exception e) {
            call.reject("Prayer scheduling failed", e);
        }
    }

    @PluginMethod
    public void requestExactAlarmPermission(PluginCall call) {

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {

            AlarmManager manager = (AlarmManager)
                getContext().getSystemService(Context.ALARM_SERVICE);

            if (!manager.canScheduleExactAlarms()) {

                Intent intent = new Intent(
                    Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM
                );

                intent.setData(android.net.Uri.parse(
                    "package:" + getContext().getPackageName()
                ));

                getActivity().startActivity(intent);
            }
        }

        call.resolve();
    }

    @PluginMethod
    public void cancel(PluginCall call) {
        cancelAll(getContext(), true);
        call.resolve();
    }

    static void cancelAll(Context context, boolean clearSchedules) {

        AlarmManager manager = (AlarmManager)
            context.getSystemService(Context.ALARM_SERVICE);

        android.content.SharedPreferences prefs =
            context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);

        Set<String> ids = new HashSet<>(
            prefs.getStringSet(IDS, new HashSet<String>())
        );

        for (String value : ids) {

            try {

                int id = Integer.parseInt(value);

                Intent intent = new Intent(
                    context, YaqeenAlarmReceiver.class
                );

                PendingIntent pending = PendingIntent.getBroadcast(
                    context,
                    id,
                    intent,
                    PendingIntent.FLAG_NO_CREATE |
                    PendingIntent.FLAG_IMMUTABLE
                );

                if (pending != null) {
                    manager.cancel(pending);
                    pending.cancel();
                }

            } catch (Exception ignored) {}
        }

        android.content.SharedPreferences.Editor editor =
            prefs.edit().remove(IDS);

        if (clearSchedules) {
            editor.remove(SCHEDULES);
        }

        editor.apply();
    }
}
`
);

// Alarm receiver
writeFile(
  path.join(packageDir, "YaqeenAlarmReceiver.java"),
  `
package ${packageName};

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.os.Build;

public class YaqeenAlarmReceiver extends BroadcastReceiver {

    @Override
    public void onReceive(Context context, Intent intent) {

        Intent service = new Intent(
            context, YaqeenAdhanService.class
        );

        service.putExtra("name", intent.getStringExtra("name"));
        service.putExtra("sound", intent.getStringExtra("sound"));
        service.putExtra("dua", intent.getBooleanExtra("dua", true));

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            context.startForegroundService(service);
        } else {
            context.startService(service);
        }
    }
}
`
);

// Adhan foreground service
writeFile(
  path.join(packageDir, "YaqeenAdhanService.java"),
  `
package ${packageName};

import android.app.Service;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.Intent;
import android.media.MediaPlayer;
import android.os.Build;
import android.os.IBinder;

public class YaqeenAdhanService extends Service {

    private static final String CHANNEL = "yaqeen_adhan_channel";

    private MediaPlayer player;
    private boolean playDuaAfterAdhan = true;
    private int duaResource;

    @Override
    public void onCreate() {
        super.onCreate();
        createChannel();

        Notification.Builder builder;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            builder = new Notification.Builder(this, CHANNEL);
        } else {
            builder = new Notification.Builder(this);
        }

        Notification notification = builder
            .setContentTitle("يقين")
            .setContentText("حان الآن موعد الصلاة")
            .setSmallIcon(getApplicationInfo().icon)
            .setOngoing(true)
            .build();

        startForeground(1001, notification);
    }

    private void createChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel channel = new NotificationChannel(
                CHANNEL, "أذان يقين", NotificationManager.IMPORTANCE_HIGH
            );
            channel.setDescription("تنبيهات مواقيت الصلاة");
            getSystemService(NotificationManager.class).createNotificationChannel(channel);
        }
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        stopPlayer();

        String sound = intent == null ? "yaqeen_mohamed_refaat" : intent.getStringExtra("sound");
        if (sound == null || sound.trim().isEmpty()) sound = "yaqeen_mohamed_refaat";

        playDuaAfterAdhan = intent == null || intent.getBooleanExtra("dua", true);
