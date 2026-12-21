package tr.yksim.aile;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.security.SecureRandom;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;
import javax.net.ssl.HttpsURLConnection;
import org.json.JSONObject;

final class Family {
    static final ExecutorService IO=Executors.newSingleThreadExecutor();
    static final String ENDPOINT="https://yks-tracker-puce.vercel.app/api/family/device";
    private static final String KEY="yksim_aile_v1";
    enum Status { OK, OFFLINE, DENIED, UNPAIRED, ERROR }

    static SharedPreferences prefs(Context c){return c.getSharedPreferences("family",Context.MODE_PRIVATE);}
    static boolean paired(Context c){return prefs(c).contains("credential");}
    static Summary summary(Context c,String key){
        try{return new Summary(new JSONObject(prefs(c).getString(key,"")));}
        catch(Exception ignore){return null;}
    }
    private static SecretKey key() throws Exception {
        KeyStore ks=KeyStore.getInstance("AndroidKeyStore");
        ks.load(null);
        if(ks.containsAlias(KEY))return (SecretKey)ks.getKey(KEY,null);
        KeyGenerator g=KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES,"AndroidKeyStore");
        g.init(new KeyGenParameterSpec.Builder(KEY,KeyProperties.PURPOSE_ENCRYPT|KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build());
        return g.generateKey();
    }
    private static String credential(Context c,boolean create) throws Exception {
        SharedPreferences p=prefs(c);
        Cipher cipher=Cipher.getInstance("AES/GCM/NoPadding");
        if(create){
            byte[] bytes=new byte[32];new SecureRandom().nextBytes(bytes);
            StringBuilder token=new StringBuilder(64);
            for(byte b:bytes)token.append(String.format(Locale.ROOT,"%02x",b&255));
            cipher.init(Cipher.ENCRYPT_MODE,key());
            String value=Base64.encodeToString(cipher.getIV(),Base64.NO_WRAP)+"."+
                Base64.encodeToString(cipher.doFinal(token.toString().getBytes(StandardCharsets.UTF_8)),Base64.NO_WRAP);
            if(!p.edit().putString("pending",value).commit())throw new java.io.IOException();
            return token.toString();
        }
        String value=p.getString("credential",p.getString("pending",""));
        int separator=value.indexOf('.');
        cipher.init(Cipher.DECRYPT_MODE,key(),new GCMParameterSpec(128,Base64.decode(value.substring(0,separator),Base64.NO_WRAP)));
        return new String(cipher.doFinal(Base64.decode(value.substring(separator+1),Base64.NO_WRAP)),StandardCharsets.UTF_8);
    }

    // Calls run on one serial executor to prevent a late background read
    // from repopulating the phone after the device has been unlinked.
    static Status call(Context c,String action,String code){
        SharedPreferences p=prefs(c);
        boolean pair=action.equals("pair"), leave=action.equals("leave");
        if(!pair&&!paired(c)&&!p.contains("pending"))return Status.UNPAIRED;
        if(pair&&paired(c))return Status.ERROR;
        HttpsURLConnection con=null;
        try{
            String token=credential(c,pair&&!p.contains("pending"));
            con=(HttpsURLConnection)new URL(ENDPOINT).openConnection();
            con.setInstanceFollowRedirects(false);
            con.setConnectTimeout(7500);con.setReadTimeout(9000);
            con.setUseCaches(false);con.setDoOutput(true);con.setRequestMethod("POST");
            con.setRequestProperty("Content-Type","application/json");
            con.setRequestProperty("Authorization","Bearer "+token);
            JSONObject request=new JSONObject().put("op",action);
            if(pair)request.put("code",code);
            byte[] body=request.toString().getBytes(StandardCharsets.UTF_8);
            con.setFixedLengthStreamingMode(body.length);
            try(OutputStream out=con.getOutputStream()){out.write(body);}
            int status=con.getResponseCode();
            if(status==403 && con.getContentType()!=null && con.getContentType().startsWith("application/json")){
                if(pair && p.contains("pending")){
                    // Recover if the prior response was dropped after the code was consumed.
                    return call(c,"sync",null);
                }
                clear(c);return Status.DENIED;
            }
            if(status!=200)return Status.OFFLINE;
            ByteArrayOutputStream result=new ByteArrayOutputStream();
            try(InputStream in=con.getInputStream()){
                byte[] buffer=new byte[2048];int n;
                while((n=in.read(buffer))!=-1){
                    if(result.size()+n>65536)return Status.ERROR;
                    result.write(buffer,0,n);
                }
            }
            JSONObject payload=new JSONObject(result.toString("UTF-8"));
            if(!payload.getBoolean("ok"))return Status.ERROR;
            if(leave){clear(c);return Status.OK;}
            JSONObject live=payload.getJSONObject("live"), report=payload.optJSONObject("report");
            new Summary(live);
            SharedPreferences.Editor e=p.edit().putString("live",live.toString());
            if(p.contains("pending"))e.putString("credential",p.getString("pending",null)).remove("pending");
            if(report!=null)e.putString("report",report.toString());else e.remove("report");
            if(!e.commit())return Status.ERROR;
            if(pair)Evening.schedule(c);
            FamilyWidget.paint(c);
            Evening.showIfDue(c);
            return Status.OK;
        }catch(java.io.IOException offline){return Status.OFFLINE;}
        catch(Exception bad){return Status.ERROR;}
        finally{if(con!=null)con.disconnect();}
    }
    static void clear(Context c){
        prefs(c).edit().clear().commit();
        Evening.cancel(c);
        FamilyWidget.paint(c);
    }
}
