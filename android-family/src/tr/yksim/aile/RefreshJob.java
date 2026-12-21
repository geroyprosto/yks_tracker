package tr.yksim.aile;

import android.app.job.JobInfo;
import android.app.job.JobParameters;
import android.app.job.JobScheduler;
import android.app.job.JobService;
import android.content.ComponentName;
import android.content.Context;
import java.util.concurrent.Future;

public final class RefreshJob extends JobService {
    private static final int PERIODIC=301,ONCE=302;
    private final java.util.Map<Integer,Future<?>> running=new java.util.HashMap<>();
    private static JobInfo.Builder build(Context c,int id){
        return new JobInfo.Builder(id,new ComponentName(c,RefreshJob.class))
            .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY);
    }
    static void schedule(Context c){
        JobScheduler scheduler=c.getSystemService(JobScheduler.class);
        if(scheduler.getPendingJob(PERIODIC)==null){
            scheduler.schedule(build(c,PERIODIC).setPeriodic(15*60*1000L).setPersisted(true).build());
        }
    }
    static void now(Context c){
        c.getSystemService(JobScheduler.class).schedule(build(c,ONCE).setMinimumLatency(0).build());
    }
    @Override public boolean onStartJob(JobParameters job){
        int id=job.getJobId();
        running.put(id,Family.IO.submit(()->{
            Family.Status status=Family.call(getApplicationContext(),"sync",null);
            if(!Thread.currentThread().isInterrupted()){
                new android.os.Handler(getMainLooper()).post(()->{
                    if(running.remove(id)!=null)jobFinished(job,id==ONCE&&status==Family.Status.OFFLINE);
                });
            }
        }));
        return true;
    }
    @Override public boolean onStopJob(JobParameters job){
        Future<?> work=running.remove(job.getJobId());
        if(work!=null)work.cancel(true);
        return false;
    }
}
