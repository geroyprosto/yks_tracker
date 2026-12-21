package tr.yksim.aile;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;
import java.math.BigDecimal;
import java.text.NumberFormat;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.Locale;

final class Summary {
    static final ZoneId ZONE=ZoneId.of("Europe/Istanbul");
    static final Locale TR=new Locale("tr","TR");
    static final DateTimeFormatter DATE=DateTimeFormatter.ofPattern("d MMMM",TR);
    static final DateTimeFormatter TIME=DateTimeFormatter.ofPattern("HH:mm",TR);
    final LocalDate date;
    final String clock;
    final long today,week,balance,seconds,questions,weekSeconds,weekQuestions;
    final int count;
    final String[] rows;

    Summary(JSONObject data) throws JSONException {
        date=LocalDate.parse(data.getString("date"));
        clock=OffsetDateTime.parse(data.getString("asOf")).atZoneSameInstant(ZONE).format(TIME);
        JSONArray days=data.getJSONArray("days");
        count=days.length();
        JSONObject d=days.getJSONObject(count-1),w=data.getJSONObject("week");
        today=d.getLong("amount"); week=w.getLong("amount");
        seconds=d.getLong("seconds"); questions=d.getLong("questions");
        weekSeconds=w.getLong("seconds"); weekQuestions=w.getLong("questions");
        balance=data.getLong("balance");
        rows=new String[count];
        for(int i=0;i<count;i++){
            JSONObject day=days.getJSONObject(i);
            rows[i]=day.optBoolean("recorded") ? money(day.getLong("amount")) : "Kayıt yok";
        }
    }
    static String money(long kurus){
        NumberFormat f=NumberFormat.getNumberInstance(TR);
        f.setMinimumFractionDigits(kurus%100==0?0:2);
        f.setMaximumFractionDigits(2);
        return f.format(BigDecimal.valueOf(kurus,2))+" TL";
    }
    static String number(long n){return NumberFormat.getIntegerInstance(TR).format(n);}
    static String duration(long seconds){
        long h=seconds/3600,m=seconds%3600/60;
        if(h==0)return m==0&&seconds>0?seconds+" sn":m+" dk";
        return h+" sa"+(m>0?" "+m+" dk":"");
    }
    String heading(){
        return date.equals(LocalDate.now(ZONE))?"Bu hafta · "+clock:date.format(DATE)+" · "+clock;
    }
    String line(boolean weekly){
        return number(weekly?weekQuestions:questions)+" soru · "+duration(weekly?weekSeconds:seconds);
    }
}
