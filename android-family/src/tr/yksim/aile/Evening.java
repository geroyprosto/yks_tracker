package tr.yksim.aile;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.app.job.JobScheduler;
import java.time.ZonedDateTime;
import java.time.LocalDate;

public final class Evening extends BroadcastReceiver {
    static final String CHANNEL="aksam";
    static final String ACTION="tr.yksim.aile.EVENING";
    static PendingIntent alarm(Context c){
        return PendingIntent.getBroadcast(c,7,new Intent(c,Evening.class).setAction(ACTION),
            PendingIntent.FLAG_UPDATE_CURRENT|PendingIntent.FLAG_IMMUTABLE);
    }
    static void schedule(Context c){
        if(!Family.paired(c))return;
        RefreshJob.schedule(c);
        NotificationManager nm=c.getSystemService(NotificationManager.class);
        nm.createNotificationChannel(new NotificationChannel(CHANNEL,"Akşam özeti",NotificationManager.IMPORTANCE_DEFAULT));
        ZonedDateTime now=ZonedDateTime.now(Summary.ZONE);
        ZonedDateTime next=now.toLocalDate().atTime(22,0,10).atZone(Summary.ZONE);
        if(!next.isAfter(now))next=next.plusDays(1);
        c.getSystemService(AlarmManager.class).setAndAllowWhileIdle(
            AlarmManager.RTC_WAKEUP,next.toInstant().toEpochMilli(),alarm(c));
    }
    static void cancel(Context c){
        c.getSystemService(AlarmManager.class).cancel(alarm(c));
        c.getSystemService(JobScheduler.class).cancelAll();
        c.getSystemService(NotificationManager.class).cancelAll();
    }
    @Override public void onReceive(Context c,Intent i){
        if(!Family.paired(c))return;
        schedule(c);
        RefreshJob.now(c);
        FamilyWidget.paint(c);
    }
    static void showIfDue(Context c){
        Summary s=Family.summary(c,"report");
        if(s==null||!s.date.equals(LocalDate.now(Summary.ZONE)))return;
        String day=s.date.toString();
        if(day.equals(Family.prefs(c).getString("notified","")))return;
        NotificationManager n=c.getSystemService(NotificationManager.class);
        if(!n.areNotificationsEnabled())return;
        String title=s.count==7?"Hafta toplamı · "+Summary.money(s.week):"Bugün · "+Summary.money(s.today);
        String text=s.line(false)+" · "+(s.count==7?"Bugün "+Summary.money(s.today):"Bu hafta "+Summary.money(s.week));
        Notification result=new Notification.Builder(c,CHANNEL)
            .setSmallIcon(R.drawable.ic_notice).setContentTitle(title).setContentText(text)
            .setStyle(new Notification.BigTextStyle().bigText(text+(s.count==7?"\nHafta · "+s.line(true):"")))
            .setVisibility(Notification.VISIBILITY_PRIVATE).setOnlyAlertOnce(true)
            .setAutoCancel(true).setContentIntent(FamilyWidget.open(c,true)).build();
        n.notify(22,result);
        Family.prefs(c).edit().putString("notified",day).apply();
    }
}
