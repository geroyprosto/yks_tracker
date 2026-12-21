package tr.yksim.aile;

import android.Manifest;
import android.app.Activity;
import android.app.AlertDialog;
import android.app.NotificationManager;
import android.appwidget.AppWidgetManager;
import android.content.ComponentName;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Build;
import android.os.Bundle;
import android.text.InputFilter;
import android.text.InputType;
import android.view.Gravity;
import android.view.View;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.EditText;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import java.time.LocalDate;
import java.time.format.DateTimeFormatter;
import java.util.Locale;

public final class MainActivity extends Activity {
    private static final int INK=0xff083f36,MUTED=0xff3d5c55,MINT=0xffe0f2e7,WHITE=0xffffffff;
    private LinearLayout page;
    private TextView feedback;
    private boolean busy,showReport;
    private EditText code;

    private int dp(int n){return Math.round(n*getResources().getDisplayMetrics().density);}
    private GradientDrawable rounded(int color,int radius){
        GradientDrawable d=new GradientDrawable();d.setColor(color);d.setCornerRadius(dp(radius));return d;
    }
    private TextView label(LinearLayout parent,String value,int size,boolean bold){
        TextView t=new TextView(this);t.setText(value);t.setTextColor(bold?INK:MUTED);
        t.setTextSize(size);t.setTypeface(Typeface.DEFAULT,bold?Typeface.BOLD:Typeface.NORMAL);
        t.setPadding(0,dp(4),0,dp(4));t.setGravity(Gravity.CENTER);
        parent.addView(t,new LinearLayout.LayoutParams(-1,-2));return t;
    }
    private Button action(String title,boolean primary,View.OnClickListener click){
        Button b=new Button(this);b.setAllCaps(false);b.setText(title);b.setTextSize(17);
        b.setTextColor(primary?WHITE:INK);b.setTypeface(Typeface.DEFAULT,Typeface.BOLD);
        b.setBackground(rounded(primary?INK:MINT,16));b.setMinHeight(dp(55));
        b.setPadding(dp(12),dp(12),dp(12),dp(12));b.setOnClickListener(click);
        LinearLayout.LayoutParams lp=new LinearLayout.LayoutParams(-1,-2);lp.topMargin=dp(12);page.addView(b,lp);
        return b;
    }
    private LinearLayout block(){
        LinearLayout box=new LinearLayout(this);box.setOrientation(LinearLayout.VERTICAL);
        box.setBackground(rounded(WHITE,22));box.setPadding(dp(18),dp(18),dp(18),dp(18));
        LinearLayout.LayoutParams p=new LinearLayout.LayoutParams(-1,-2);p.topMargin=dp(12);page.addView(box,p);
        return box;
    }
    private void row(LinearLayout box,String left,String right){
        LinearLayout line=new LinearLayout(this);line.setGravity(Gravity.CENTER_VERTICAL);box.addView(line);
        TextView l=label(line,left,16,false),r=label(line,right,17,true);
        l.setLayoutParams(new LinearLayout.LayoutParams(0,-2,1));l.setGravity(Gravity.START);
        r.setLayoutParams(new LinearLayout.LayoutParams(0,-2,1));r.setGravity(Gravity.END);
    }
    @Override public void onCreate(Bundle saved){
        super.onCreate(saved);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        ScrollView scroll=new ScrollView(this);scroll.setFillViewport(true);
        scroll.setOnApplyWindowInsetsListener((v,i)->{
            v.setPadding(i.getSystemWindowInsetLeft(),i.getSystemWindowInsetTop(),
                i.getSystemWindowInsetRight(),i.getSystemWindowInsetBottom());return i;
        });
        page=new LinearLayout(this);page.setOrientation(LinearLayout.VERTICAL);
        page.setPadding(dp(20),dp(16),dp(20),dp(32));page.setGravity(Gravity.CENTER_HORIZONTAL);
        scroll.addView(page,new ScrollView.LayoutParams(-1,-2));setContentView(scroll);
        showReport=getIntent().getBooleanExtra("report",false);
        render();
        if(Family.paired(this)||Family.prefs(this).contains("pending"))sync("sync",null);
    }
    @Override protected void onRestart(){
        super.onRestart();
        if(code==null&&!busy){
            render();
            if(Family.paired(this))sync("sync",null);
        }
    }
    private void render(){
        page.removeAllViews();code=null;
        Summary live=Family.summary(this,"live"),evening=Family.summary(this,"report");
        ImageView art=new ImageView(this);art.setImageResource(R.drawable.kumbara);
        int icon=live==null?132:74;
        page.addView(art,new LinearLayout.LayoutParams(dp(icon),dp(icon)));
        label(page,"YKSİM Aile",live==null?27:21,true);
        if(live==null){
            label(page,"YKSİM’de Ailem bölümünü açıp Bağla’ya dokunun.",17,false);
            action("QR kodu okut",true,v->scan());
            label(page,"veya",15,false);
            code=new EditText(this);code.setHint("16 karakterli kod");code.setTextSize(19);code.setGravity(Gravity.CENTER);
            code.setSingleLine(true);code.setInputType(InputType.TYPE_CLASS_TEXT|InputType.TYPE_TEXT_FLAG_CAP_CHARACTERS|InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS);
            code.setFilters(new InputFilter[]{new InputFilter.AllCaps(Locale.ROOT),new InputFilter.LengthFilter(24)});
            code.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO);code.setSaveEnabled(false);
            code.setTextColor(INK);code.setHintTextColor(MUTED);code.setMinHeight(dp(56));
            page.addView(code,new LinearLayout.LayoutParams(-1,-2));
            action("Kodu gir ve bağlan",false,v->pair(code.getText().toString()));
        }else{
            if(evening==null)showReport=false;
            Summary s=showReport?evening:live;
            LinearLayout hero=block();
            label(hero,s.date.format(Summary.DATE)+(showReport?" · 22.00 raporu":" · "+s.clock),16,false);
            label(hero,"Bu hafta",17,false);
            TextView total=label(hero,Summary.money(s.week),42,true);
            total.setSingleLine(true);total.setAutoSizeTextTypeUniformWithConfiguration(15,42,1,android.util.TypedValue.COMPLEX_UNIT_SP);
            total.setLayoutParams(new LinearLayout.LayoutParams(-1,dp(64)));
            label(hero,s.line(true),17,false);
            row(hero,s.date.equals(LocalDate.now(Summary.ZONE))?"Bugün":s.date.format(Summary.DATE),Summary.money(s.today));
            label(hero,s.line(false),17,false);
            LinearLayout week=block();
            for(int i=0;i<s.count;i++){
                String day=s.date.minusDays(s.count-i-1).format(DateTimeFormatter.ofPattern("EEEE",Summary.TR));
                row(week,day,s.rows[i]);
            }
            row(week,s.balance<0?"Fazla ödeme":"Ödenecek",Summary.money(Math.abs(s.balance)));
            if(evening!=null)action(showReport?"Güncel özete dön":"22.00 raporunu aç",false,v->{showReport=!showReport;render();});
            AppWidgetManager manager=AppWidgetManager.getInstance(this);
            ComponentName provider=new ComponentName(this,FamilyWidget.class);
            if(manager.getAppWidgetIds(provider).length==0){
                action("Ana ekrana ekle",true,v->{
                    if(!manager.isRequestPinAppWidgetSupported()||!manager.requestPinAppWidget(provider,null,null))
                        feedback.setText("Ana ekranda boş bir yere basılı tutun. Widget’lar bölümünden YKSİM Aile’yi seçin.");
                });
            }
            action("Yenile",false,v->{showReport=false;sync("sync",null);});
            if(!getSystemService(NotificationManager.class).areNotificationsEnabled())
                action("Akşam bildirimlerini aç",false,v->{
                    if(Build.VERSION.SDK_INT>=33&&checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)!=PackageManager.PERMISSION_GRANTED
                        &&!Family.prefs(this).getBoolean("asked",false))notifications();
                    else startActivity(new Intent(android.provider.Settings.ACTION_APP_NOTIFICATION_SETTINGS)
                        .putExtra(android.provider.Settings.EXTRA_APP_PACKAGE,getPackageName()));
                });
            action("Bağlantıyı kaldır",false,v->new AlertDialog.Builder(this).setTitle("Bu telefon ayrılsın mı?")
                .setMessage("Tekrar bağlanmak için yeni bir kod gerekir.").setNegativeButton("Vazgeç",null)
                .setPositiveButton("Kaldır",(d,which)->sync("leave",null)).show());
        }
        feedback=label(page,"",16,false);feedback.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
    }
    private void notifications(){
        if(Build.VERSION.SDK_INT>=33&&checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)!=PackageManager.PERMISSION_GRANTED){
            Family.prefs(this).edit().putBoolean("asked",true).apply();
            requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS},21);
        }
    }
    private void scan(){
        if(busy)return;
        if(checkSelfPermission(Manifest.permission.CAMERA)!=PackageManager.PERMISSION_GRANTED)
            requestPermissions(new String[]{Manifest.permission.CAMERA},20);
        else startActivityForResult(new Intent(this,Scanner.class),12);
    }
    @Override public void onRequestPermissionsResult(int request,String[] permissions,int[] results){
        super.onRequestPermissionsResult(request,permissions,results);
        if(request==20){
            if(results.length>0&&results[0]==PackageManager.PERMISSION_GRANTED)scan();
            else feedback.setText("Kamera izni olmadan kodu elle girebilirsiniz.");
        }else if(request==21){render();if(Family.paired(this))sync("sync",null);}
    }
    @Override protected void onActivityResult(int request,int result,Intent data){
        super.onActivityResult(request,result,data);
        if(request==12&&result==RESULT_OK&&data!=null)pair(data.getStringExtra("code"));
    }
    private void pair(String raw){
        String value=raw==null?"":raw.replace(" ","").replace("-","").trim().toUpperCase(Locale.ROOT);
        if(!value.matches("[A-F0-9]{16}")){feedback.setText("16 karakterli kodu kontrol edin.");return;}
        sync("pair",value);
    }
    private void sync(String op,String value){
        if(busy)return;
        busy=true;feedback.setText("Bağlanıyor…");
        android.content.Context c=getApplicationContext();
        Family.IO.execute(()->{
            Family.Status result=Family.call(c,op,value);
            runOnUiThread(()->completed(op,result));
        });
    }
    private void completed(String op,Family.Status status){
        busy=false;
        if(isFinishing()||isDestroyed())return;
        if(status==Family.Status.OK||status==Family.Status.DENIED)render();
        if(status==Family.Status.OK){
            if(Family.paired(this)){
                Evening.schedule(this);
                if(!Family.prefs(this).getBoolean("asked",false))notifications();
            }
        }else if(status==Family.Status.DENIED){
            feedback.setText(op.equals("pair")?"Kod geçersiz veya süresi doldu. Yeni bir kod alın.":"Bağlantı kaldırıldı.");
        }else if(!op.equals("sync")&&status==Family.Status.OFFLINE)feedback.setText("İnternete bağlanıp yeniden deneyin.");
        else feedback.setText("Yenilenemedi. İnternet bağlantınızı kontrol edin.");
    }

}
