import {ranges, usageSchema} from '@/lib/classroom/usage';
import {classroomContext} from '@/lib/server/classroom';
import {ApiError, errorResponse, json} from '@/lib/server/http';
import {databaseError} from '@/lib/server/service';

export async function GET(request:Request) {
  try {
    const {client,account}=await classroomContext({readOnly:true});
    if (account?.role!=='admin'||account.status!=='approved') {
      throw new ApiError(403,'ADMIN_REQUIRED','Kullanım istatistiklerine yalnızca onaylı yöneticiler erişebilir.');
    }
    const params = new URL(request.url).searchParams;
    const days = ranges.find(range=>String(range)===(params.get('days')??'30'));
    const owner = params.get('owner')??'0';
    if (!days || !['0','1'].includes(owner) || params.getAll('days').length>1 || params.getAll('owner').length>1) {
      throw new ApiError(400,'INVALID_INPUT','Geçerli bir dönem ve hesap kapsamı seç.');
    }
    const {data,error}=await client.rpc('classroom_usage_summary',{p_days:days,p_include_owner:owner==='1'});
    if (error) databaseError(error);
    // The response schema allowlists aggregate fields at every level.
    const report=usageSchema.parse(data);
    if(report.days.length!==days || report.includeOwner!==(owner==='1'))throw new Error('Invalid report scope');
    return json(report);
  } catch (error) {
    return errorResponse(error);
  }
}
