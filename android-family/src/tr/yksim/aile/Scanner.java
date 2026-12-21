package tr.yksim.aile;

import android.app.Activity;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.SurfaceTexture;
import android.hardware.Camera;
import android.os.Bundle;
import android.view.Gravity;
import android.view.TextureView;
import android.view.WindowManager;
import android.widget.FrameLayout;
import android.widget.TextView;
import android.widget.Toast;
import com.google.zxing.BinaryBitmap;
import com.google.zxing.PlanarYUVLuminanceSource;
import com.google.zxing.qrcode.QRCodeReader;
import com.google.zxing.common.HybridBinarizer;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;

/** Decode only YKSIM-AILE frames in memory. No files or network calls. */
@SuppressWarnings("deprecation")
public final class Scanner extends Activity implements TextureView.SurfaceTextureListener {
    private TextureView surface;
    private Camera camera;
    private final ExecutorService reader=Executors.newSingleThreadExecutor();
    private final AtomicBoolean decoding=new AtomicBoolean();
    private boolean visible;
    @Override public void onCreate(Bundle state){
        super.onCreate(state);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        FrameLayout root=new FrameLayout(this);root.setBackgroundColor(Color.BLACK);
        surface=new TextureView(this);surface.setSurfaceTextureListener(this);
        root.addView(surface,new FrameLayout.LayoutParams(-1,-1,Gravity.CENTER));
        TextView tip=new TextView(this);
        tip.setGravity(Gravity.CENTER);tip.setText("Ailem’deki QR kodu ortalayın");
        tip.setTextSize(19);tip.setTextColor(Color.WHITE);tip.setBackgroundColor(0xb5000000);
        int pad=(int)(getResources().getDisplayMetrics().density*22);
        tip.setPadding(pad,pad*2,pad,pad);
        root.addView(tip,new FrameLayout.LayoutParams(-1,-2,Gravity.TOP));
        setContentView(root);
    }
    private void start(){
        if(!visible||camera!=null||!surface.isAvailable())return;
        try{
            camera=Camera.open();
            Camera.Parameters params=camera.getParameters();
            Camera.Size best=null;
            for(Camera.Size size:params.getSupportedPreviewSizes()){
                if(best==null || Math.abs(size.width-1280)<Math.abs(best.width-1280))best=size;
            }
            if(best==null)throw new IllegalStateException();
            final int w=best.width,h=best.height;
            params.setPreviewSize(w,h);
            if(params.getSupportedFocusModes().contains(Camera.Parameters.FOCUS_MODE_CONTINUOUS_PICTURE))
                params.setFocusMode(Camera.Parameters.FOCUS_MODE_CONTINUOUS_PICTURE);
            camera.setParameters(params);camera.setDisplayOrientation(90);
            surface.setLayoutParams(new FrameLayout.LayoutParams(surface.getWidth(),surface.getWidth()*w/h,Gravity.CENTER));
            camera.setPreviewTexture(surface.getSurfaceTexture());
            camera.setPreviewCallback((bytes,c)->{
                if(bytes==null||reader.isShutdown()||!decoding.compareAndSet(false,true))return;
                reader.execute(()->{
                    try{
                        PlanarYUVLuminanceSource image=new PlanarYUVLuminanceSource(bytes,w,h,0,0,w,h,false);
                        String raw=new QRCodeReader().decode(new BinaryBitmap(new HybridBinarizer(image))).getText();
                        if(raw.matches("YKSIM-AILE:[A-F0-9]{16}"))runOnUiThread(()->{
                            if(visible&&!isFinishing()){
                                setResult(RESULT_OK,new Intent().putExtra("code",raw.substring(raw.indexOf(':')+1)));finish();
                            }
                        });
                    }catch(Exception ignored){ /* next frame */ }
                    finally{decoding.set(false);}
                });
            });
            camera.startPreview();
        }catch(Exception unavailable){
            releaseCamera();Toast.makeText(this,"Kamera açılamadı. Kodu elle girebilirsiniz.",Toast.LENGTH_LONG).show();finish();
        }
    }
    private void releaseCamera(){
        if(camera!=null){camera.setPreviewCallback(null);camera.release();camera=null;}
    }
    @Override public void onResume(){super.onResume();visible=true;start();}
    @Override public void onPause(){visible=false;releaseCamera();super.onPause();}
    @Override public void onDestroy(){reader.shutdownNow();super.onDestroy();}
    @Override public void onSurfaceTextureAvailable(SurfaceTexture s,int w,int h){start();}
    @Override public void onSurfaceTextureSizeChanged(SurfaceTexture s,int w,int h){}
    @Override public boolean onSurfaceTextureDestroyed(SurfaceTexture s){releaseCamera();return true;}
    @Override public void onSurfaceTextureUpdated(SurfaceTexture s){}
}
