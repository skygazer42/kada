package app.kada.mobile

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import java.time.Instant
import java.time.OffsetDateTime
import java.time.format.DateTimeParseException
import kotlinx.serialization.json.*

// Rakazo fixed guest/Space invite scope adapted to current native Organizations; sources in NATIVE-GUEST-SOURCES.json.
private fun JsonObject.guestText(key:String)=(this[key] as? JsonPrimitive)?.contentOrNull.orEmpty()
private fun JsonObject.guestYes(key:String)=(this[key] as? JsonPrimitive)?.booleanOrNull==true
private fun JsonObject.guestRows(key:String)=(this[key] as? JsonArray)?.map{it.jsonObject}?:emptyList()
private val guestLabels=mapOf("shared-threads" to "会话","shared-rooms" to "团队","shared-work-items" to "工作项","shared-templates" to "模板","shared-pages" to "页面")
private val guestFlags=linkedMapOf("files" to "文件与源码","controls" to "任务控制","edits" to "编辑数据","queue" to "排队","assistantInput" to "具名助手输入","approvals" to "逐次审批参与")
internal fun nativeGuestDate(value:JsonElement?):String=(value as? JsonPrimitive)?.longOrNull?.let{Instant.ofEpochMilli(it).toString()}.orEmpty()
internal fun nativeGuestAccess(value:JsonObject?)=if(value==null)"无访问" else (if(value.guestText("role")=="participant")"可参与" else "可查看")+guestFlags.filter{value.guestYes(it.key)}.values.joinToString("、",prefix=" · ")
@Composable internal fun NativeGuestScopeSummary(resources:List<JsonObject>,directory:JsonObject?=null){
    resources.forEach{row->val id=row.guestText("resourceId").ifEmpty{row.guestText("id")};val resource=directory?.guestRows("resources")?.find{it.guestText("scope")==row.guestText("scope")&&it.guestText("id")==id};Text((guestLabels[row.guestText("scope")]?:"资源")+" · "+resource?.guestText("label").orEmpty().ifEmpty{row.guestText("label").ifEmpty{id}},style=MaterialTheme.typography.labelLarge);Text(nativeGuestAccess(row["access"] as? JsonObject),style=MaterialTheme.typography.bodySmall);row["projectId"]?.let{Text("原项目："+it.jsonPrimitive.content,style=MaterialTheme.typography.bodySmall)}}
}
@Composable private fun GuestPicker(label:String,rows:List<Pair<String,String>>,value:String,enabled:Boolean,choose:(String)->Unit){var expanded by remember{mutableStateOf(false)};Column{Text(label,style=MaterialTheme.typography.labelLarge);Box{OutlinedButton(onClick={expanded=true},enabled=enabled){Text(rows.find{it.first==value}?.second?:value.ifEmpty{"明确选择"})};DropdownMenu(expanded,{expanded=false}){rows.forEach{(key,name)->DropdownMenuItem(text={Text(name)},onClick={choose(key);expanded=false})}}}}}
@Composable internal fun NativeOrganizationGuestEditor(org:JsonObject,working:Boolean,waiting:Boolean,problem:String,dismiss:()->Unit,save:(JsonObject,String)->Unit){
    var account by remember(org){mutableStateOf("")};var invite by remember(org){mutableStateOf("")};var expires by remember(org){mutableStateOf("")};var project by remember(org){mutableStateOf("")};var selection by remember(org){mutableStateOf<Map<String,JsonObject>>(emptyMap())};var localError by remember(org){mutableStateOf("")}
    val enabled=!working&&!waiting;val members=org.guestRows("members");val resources=org.guestRows("resources").filter{!it.guestYes("archived")&&(it["projectId"]==null||org.guestRows("projects").any{p->p["id"]==it["projectId"]&&!p.guestYes("archived")})};val accounts=(org["pairedAccounts"] as? JsonArray)?.map{it.jsonPrimitive.content}?.filter{key->members.none{it.guestText("accountId")==key&&it.guestText("role")!="guest"}}?:emptyList()
    fun id(row:JsonObject)=row.guestText("scope")+":"+row.guestText("id")
    fun access(row:JsonObject,role:String,flags:Set<String>)=buildJsonObject{val maximum=row.getValue("maximum").jsonObject;put("role",role);for(flag in guestFlags.keys)put(flag,flag in flags&&maximum.guestYes(flag)&&(flag=="files"||role=="participant"))}
    fun time(value:String):Long=try{OffsetDateTime.parse(value).toInstant().toEpochMilli()}catch(error:DateTimeParseException){throw IllegalArgumentException("填写带时区的 ISO 时间，例如 2026-12-03T18:00:00Z。")}
    AlertDialog(onDismissRequest={if(!working)dismiss()},title={Text("邀请限定范围访客")},text={Column(Modifier.heightIn(max=560.dp).verticalScroll(rememberScrollState()),verticalArrangement=Arrangement.spacedBy(9.dp)){
        if(problem.isNotEmpty())Text(problem,color=MaterialTheme.colorScheme.error);if(localError.isNotEmpty())Text(localError,color=MaterialTheme.colorScheme.error)
        Text("此邀请只给明确资源，到期停止；不授予组织、部门、项目管理或本机目录权限。",style=MaterialTheme.typography.bodySmall)
        if(accounts.isNotEmpty())GuestPicker("现有配对账户",accounts.map{it to it},account,enabled){account=it}else OutlinedTextField(account,{account=it},label={Text("准确已有配对账户 ID")},enabled=enabled)
        OutlinedTextField(invite,{invite=it},label={Text("邀请到期，带时区 ISO 时间（七天内）")},enabled=enabled);OutlinedTextField(expires,{expires=it},label={Text("访问到期，晚于邀请（九十天内）")},enabled=enabled)
        GuestPicker("项目筛选",listOf("" to "所有已登记资源")+org.guestRows("projects").filter{!it.guestYes("archived")}.map{it.guestText("id") to it.guestText("name")},project,enabled){project=it}
        Text("已选 ${selection.size} 项（筛选外仍保留）："+resources.filter{id(it) in selection}.joinToString{it.guestText("label")},style=MaterialTheme.typography.bodySmall)
        for(row in resources.filter{project.isEmpty()||it.guestText("projectId")==project}){
            val key=id(row);val current=selection[key];val maximum=row.getValue("maximum").jsonObject
            Card{Column(Modifier.padding(9.dp),verticalArrangement=Arrangement.spacedBy(5.dp)){Row{Checkbox(current!=null,{checked->selection=if(checked)selection+(key to access(row,"viewer",emptySet()))else selection-key},enabled=enabled);Text(row.guestText("label"))};Text((guestLabels[row.guestText("scope")]?:"资源")+" · "+row.guestText("id"),style=MaterialTheme.typography.bodySmall)
                if(current!=null){val role=current.guestText("role");GuestPicker("受邀访问",listOf("viewer" to "查看")+(if(maximum.guestText("role")=="participant"&&row.guestText("scope")!="shared-templates")listOf("participant" to "参与")else emptyList()),role,enabled){next->selection=selection+(key to access(row,next,guestFlags.keys.filter{current.guestYes(it)}.toSet()))};val allowed=(row["allowedFlags"] as? JsonArray)?.map{it.jsonPrimitive.content}.orEmpty();for(flag in guestFlags.keys.filter{it in allowed&&maximum.guestYes(it)})Row{Checkbox(current.guestYes(flag),{checked->val flags=guestFlags.keys.filter{current.guestYes(it)}.toMutableSet();if(checked)flags+=flag else flags-=flag;selection=selection+(key to access(row,role,flags))},enabled=enabled&&(flag=="files"||role=="participant"));Text(guestFlags.getValue(flag))}}
            }}
        }
    }},confirmButton={TextButton(onClick={try{localError="";require(Regex("[A-Za-z0-9][A-Za-z0-9_-]{0,79}").matches(account)){"选择准确原配对账户。"};require(selection.size in 1..64){"明确选择 1–64 项原资源。"};val invitation=time(invite);val end=time(expires);val now=System.currentTimeMillis();require(invitation>now&&invitation<=now+7*86400000L&&end>invitation&&end<=now+90*86400000L){"邀请七天内到期，访问到期须更晚且在九十天内。"};save(buildJsonObject{put("action","invite-guest");put("accountId",account);put("expiresAt",invitation);put("accessExpiresAt",end);put("resources",JsonArray(resources.filter{id(it) in selection}.map{row->buildJsonObject{put("scope",row.getValue("scope"));put("resourceId",row.getValue("id"));row["projectId"]?.let{put("projectId",it)};put("access",selection.getValue(id(row)))}}))},"邀请限定范围访客")}catch(error:Throwable){localError=error.message?:"核对原范围。"}},enabled=enabled){Text("提交原邀请")}},dismissButton={TextButton(onClick=dismiss,enabled=!working){Text("返回；未知结果仍保留")}})
}
