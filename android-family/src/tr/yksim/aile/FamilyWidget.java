package tr.yksim.aile;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.widget.RemoteViews;

public final class FamilyWidget extends AppWidgetProvider {
    static PendingIntent open(Context c,boolean report){
        Intent i=new Intent(c,MainActivity.class).setFlags(Intent.FLAG_ACTIVITY_NEW_TASK|Intent.FLAG_ACTIVITY_CLEAR_TOP)
            .putExtra("report",report);
        return PendingIntent.getActivity(c,report?2:1,i,PendingIntent.FLAG_IMMUTABLE|PendingIntent.FLAG_UPDATE_CURRENT);
    }
    static void paint(Context c){
        AppWidgetManager manager=AppWidgetManager.getInstance(c);
        ComponentName provider=new ComponentName(c,FamilyWidget.class);
        int[] widgets=manager.getAppWidgetIds(provider);
        if(widgets.length==0)return;
        Summary s=Family.summary(c,"live");
        RemoteViews v=new RemoteViews(c.getPackageName(),R.layout.widget);
        v.setOnClickPendingIntent(R.id.card,open(c,false));
        if(s==null){
            v.setContentDescription(R.id.card,"YKSİM Aile. Telefonu bağla.");
            v.setTextViewText(R.id.head,"YKSİM Aile");
            v.setTextViewText(R.id.week,"Telefonu bağla");
            v.setViewVisibility(R.id.metrics,android.view.View.GONE);
        }else{
            v.setViewVisibility(R.id.metrics,android.view.View.VISIBLE);
            v.setTextViewText(R.id.head,s.heading());
            v.setTextViewText(R.id.week,Summary.money(s.week));
            v.setTextViewText(R.id.day_label,s.date.equals(java.time.LocalDate.now(Summary.ZONE))?"Bugün":s.date.format(Summary.DATE));
            v.setTextViewText(R.id.today,Summary.money(s.today));
            v.setTextViewText(R.id.questions,Summary.number(s.questions));
            v.setTextViewText(R.id.time,Summary.duration(s.seconds));
            v.setContentDescription(R.id.card,s.heading()+", "+Summary.money(s.week)+". "+s.date.format(Summary.DATE)+" "+
                Summary.money(s.today)+", "+s.line(false)+". Yenilemek için dokun.");
        }
        manager.updateAppWidget(widgets,v);
    }
    @Override public void onUpdate(Context c,AppWidgetManager manager,int[] ids){
        paint(c);
        if(Family.paired(c)){Evening.schedule(c);RefreshJob.now(c);}
    }
}
