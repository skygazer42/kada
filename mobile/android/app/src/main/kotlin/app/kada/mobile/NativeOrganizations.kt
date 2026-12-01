package app.kada.mobile

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import app.kada.mobile.core.*
import kotlinx.coroutines.*
import kotlinx.serialization.encodeToString
import kotlinx.serialization.decodeFromString
import kotlinx.serialization.json.*

// Native Compose adaptation of fixed Rakazo organization/Space forms; no WebView or parallel account runtime.
// Source mapping: third_party/Rakazo/ORGANIZATION-SOURCES.json and third_party/Codync/MOBILE-SOURCES.json.
private fun JsonObject.words(key: String) = (this[key] as? JsonPrimitive)?.contentOrNull.orEmpty()
private fun JsonObject.yes(key: String) = (this[key] as? JsonPrimitive)?.booleanOrNull == true
private fun JsonObject.rows(key: String) = (this[key] as? JsonArray)?.map { it.jsonObject } ?: emptyList()
private fun JsonObject.strings(key: String) = (this[key] as? JsonArray)?.map { it.jsonPrimitive.content } ?: emptyList()
private fun JsonObject.number(key: String): Long = requireNotNull((this[key] as? JsonPrimitive)?.longOrNull) { "原修订不可用，请刷新。" }
private fun orgPath(id: String): String { require(Regex("[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}").matches(id)); return "/remote/api/organizations/$id" }
private val scopeNames=mapOf("shared-threads" to "会话","shared-rooms" to "团队","shared-work-items" to "工作项","shared-templates" to "模板","shared-pages" to "页面与小应用")
private val flagNames = linkedMapOf("files" to "文件与源码", "controls" to "任务控制", "edits" to "数据编辑", "queue" to "工作排队", "assistantInput" to "具名助手输入", "approvals" to "参与逐次审批")
private fun JsonElement.organizationCanonical():JsonElement=when(this){is JsonObject->JsonObject(toSortedMap().mapValues{it.value.organizationCanonical()});is JsonArray->JsonArray(map{it.organizationCanonical()});else->this}

private class OrganizationState(val client: PortalClient, val pairing: String, private val store: DeviceStore, private val scope: CoroutineScope) {
    var directory by mutableStateOf<List<JsonObject>>(emptyList()); var invitations by mutableStateOf<List<JsonObject>>(emptyList())
    var organization by mutableStateOf<JsonObject?>(null); var selected by mutableStateOf<String?>(null)
    var busy by mutableStateOf(false); var problem by mutableStateOf(""); var notice by mutableStateOf("")
    var pending by mutableStateOf<OrganizationCommand?>(null); private var active = true; private var job: Job? = null
    var journalReady by mutableStateOf(true); private set
    private val key = "organizations:${client.host.computer.id}:${client.host.accountId}:${client.host.deviceId}:$pairing"
    init { try { val raw = store.draft(key); if(raw.isNotEmpty()) pending = Json.decodeFromString<OrganizationCommand>(raw) } catch(error: Throwable) { journalReady=false; problem="原组织待续记录无法读取，保留原记录并停止新写入。" } }
    fun run(work: suspend () -> Unit) { if(!active || busy) return; busy = true; problem = if(journalReady) "" else "原组织待续记录无法读取，保留原记录并停止新写入。"; job = scope.launch { try { work() } catch(error: CancellationException) { throw error } catch(error: Throwable) { if(active) { problem = error.message ?: "原组织操作未完成"; if(error is PortalHttpError && error.status in listOf(401,403,404)) organization = null } } finally { if(active) busy = false } } }
    private suspend fun session(): JsonObject {
        val value = client.session(); require(value.words("pairingId") == pairing && value.words("accountId") == client.host.accountId && value.words("deviceId") == client.host.deviceId) { "原配对身份已变化；不会用另一账户续办。" }; return value
    }
    suspend fun refresh() {
        session(); val list = client.request("/remote/api/organizations").jsonArray.map { it.jsonObject }; val invites = client.request("/remote/api/organization-invitations").jsonArray.map { it.jsonObject }
        if(!active) return; directory = list; invitations = invites
        val id = selected; if(id != null) { val value = client.request(orgPath(id)).jsonObject; if(active && selected == id) organization = value }
    }
    fun open(id: String) { run { orgPath(id); selected = id; organization = null; refresh() } }
    fun command(org: JsonObject, fields: JsonObject, title: String, accept: Boolean = false): OrganizationCommand {
        require(active&&!busy&&pending==null&&journalReady) { "先处理原组织请求记录。" }
        val values=buildJsonObject{if(!accept)put("revision",org.number("revision"));fields.forEach{(name,value)->put(name,value)}}
        val request=store.sendId("$key:intent:${org.words("id")}:${if(accept)"accept"else fields.words("action")}",values.organizationCanonical().toString())
        val body = buildJsonObject { values.forEach { (name,value) -> put(name,value) }; put("requestId",request) }
        return OrganizationCommand(client.host.computer.id,client.host.accountId,client.host.deviceId,pairing,org.words("id"),title,body,accept)
    }
    private fun record(command: OrganizationCommand) { require(journalReady);store.draft(key,Json.encodeToString(command)); pending = command }
    private fun clear(command: OrganizationCommand) { store.draft("$key:last",Json.encodeToString(command)); store.draft(key,""); pending = null }
    private fun finish(command:OrganizationCommand){store.finishSendId("$key:intent:${command.organizationId}:${if(command.accept)"accept"else command.body.words("action")}",command.requestId);clear(command)}
    private suspend fun receipt(command: OrganizationCommand): JsonObject? { val result=client.request(command.receiptPath).jsonObject["result"]?.takeUnless { it is JsonNull }?.jsonObject;check(result==null||command.accepts(result)){"原回执与组织或项目不匹配，保留待续请求。"};return result }
    fun submit(command: OrganizationCommand, completed: () -> Unit = {}) { run {
        require(pending == null || pending == command) { "先处理原组织请求，不替换其字段。" }; require(command.belongs(client.host,session())) { "原电脑或配对已变化。" }
        currentCoroutineContext().ensureActive(); record(command); currentCoroutineContext().ensureActive()
        try { check(command.accepts(client.request(command.path,"POST",command.body).jsonObject)){"原响应没有对应的组织/项目回执，结果待确认。"} }
        catch(error: PortalHttpError) {
            if(error.status !in listOf(408,429) && error.status in 400..499) { val result = receipt(command); if(result == null) { clear(command); throw error } }
            else throw error
        }
        if(!active) return@run; finish(command); notice = "已记录：${command.title}"; completed(); refresh()
    } }
    fun readReceipt() { val command = pending ?: return; run { require(command.belongs(client.host,session())) { "只能读取原配对的请求。" }; val result = receipt(command); if(result == null) notice = "尚无原回执，请保留原请求并明确续办。" else { finish(command); notice = "已找到原回执：${command.title}"; refresh() } } }
    fun stopWaiting() { val command = pending ?: return; if(busy) return; clear(command); notice = "仅结束此设备等待；原请求/结果仍在原宿主，没有取消或重做。" }
    fun close() { active = false; job?.cancel(); client.close() }
}

private data class OrganizationEdit(val kind: String, val org: JsonObject, val subject: JsonObject? = null, val project: JsonObject? = null, val resource: JsonObject? = null)
private data class OrganizationConfirm(val command: OrganizationCommand, val detail: String)

@Composable fun NativeOrganizations(client: PortalClient, pairingId: String, store: DeviceStore, onBack: () -> Unit, modifier: Modifier = Modifier) {
    val scope = rememberCoroutineScope(); val model = remember(client,pairingId) { OrganizationState(client.fork(),pairingId,store,scope) }
    var editor by remember { mutableStateOf<OrganizationEdit?>(null) }; var confirm by remember { mutableStateOf<OrganizationConfirm?>(null) }
    LaunchedEffect(model) { model.run { model.refresh() } }; DisposableEffect(model) { onDispose { model.close() } }
    fun ask(org: JsonObject, fields: JsonObject, title: String, detail: String) { if(!model.busy && model.pending == null) confirm = OrganizationConfirm(model.command(org,fields,title),detail) }
    Column(modifier,verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Row { TextButton(onClick=onBack) { Text("返回原电脑") }; TextButton(onClick={ model.run { model.refresh() } },enabled=!model.busy) { Text("刷新组织") } }
        if(model.problem.isNotEmpty()) Text(model.problem,color=MaterialTheme.colorScheme.error)
        if(model.notice.isNotEmpty()) Text(model.notice,style=MaterialTheme.typography.bodySmall)
        model.pending?.let { command -> Card { Column(Modifier.padding(12.dp)) { Text("原结果待确认：${command.title}"); Text(command.requestId,style=MaterialTheme.typography.bodySmall); Row { TextButton(onClick={model.readReceipt()},enabled=!model.busy){Text("读原回执")}; TextButton(onClick={model.submit(command)},enabled=!model.busy){Text("续办原内容")} }; TextButton(onClick={model.stopWaiting()},enabled=!model.busy){Text("仅结束本机等待，保留原回执")} } } }
        val org = model.organization; val editable = !model.busy && model.pending == null && model.journalReady
        LazyColumn(Modifier.weight(1f),verticalArrangement=Arrangement.spacedBy(10.dp)) {
            if(org == null) {
                items(model.invitations,key={it.words("invitationId")}) { invitation -> Card { Column(Modifier.padding(12.dp)) { Text("邀请加入 ${invitation.words("organizationName")}");Text("邀请到期："+nativeGuestDate(invitation["expiresAt"]),style=MaterialTheme.typography.bodySmall);if(invitation.words("kind")=="guest"){Text("限定访客 · 访问到期："+nativeGuestDate(invitation["accessExpiresAt"]));NativeGuestScopeSummary(invitation.rows("resources"));Text("仅这些原资源；没有组织、部门和项目管理资格。",style=MaterialTheme.typography.bodySmall)}; TextButton(onClick={
                    val value=buildJsonObject{put("id",invitation.getValue("organizationId"))}; confirm=OrganizationConfirm(model.command(value,buildJsonObject{put("invitationId",invitation.getValue("invitationId"))},if(invitation.words("kind")=="guest")"接受限定访客邀请" else "接受组织邀请",true),if(invitation.words("kind")=="guest")"以原配对账户接受上面明确的资源范围和到期时间，不取得组织、部门或项目管理资格。" else "以原配对账户加入此组织。")
                },enabled=editable){Text("接受这个原邀请")} } } }
                items(model.directory,key={it.words("id")}) { row -> OutlinedButton(onClick={model.open(row.words("id"))},enabled=!model.busy,modifier=Modifier.fillMaxWidth()) { Column { Text(row.words("name")); Text("${row.words("role")} · ${row.words("memberCount")} 位成员",style=MaterialTheme.typography.bodySmall) } } }
                if(model.directory.isEmpty()) item { Text("当前账户尚无组织；可在原宿主由主人创建并邀请。") }
            } else {
                item { TextButton(onClick={model.selected=null;model.organization=null},enabled=!model.busy){Text("组织目录")}; Text(org.words("name"),style=MaterialTheme.typography.headlineSmall); Text("上次读取修订 ${org.words("revision")}",style=MaterialTheme.typography.bodySmall) }
                (org["guestAccess"] as? JsonObject)?.let{guest->item{Text("限定访客访问到期："+nativeGuestDate(guest["expiresAt"]));Text("只有当前列出的资源，无组织管理或本机目录权限。",style=MaterialTheme.typography.bodySmall)}}
                if(org.rows("members").any{it.words("accountId")==client.host.accountId&&it.words("role")=="owner"}) item { TextButton(onClick={editor=OrganizationEdit("rename",org)},enabled=editable){Text("修改组织名称")}; TextButton(onClick={ask(org,buildJsonObject{put("action","archive");put("archived",!org.yes("archived"))},"归档组织","停止后续访问，保留原任务和历史。")},enabled=editable){Text("归档组织")} }
                item { Text("组织成员",style=MaterialTheme.typography.titleMedium) }
                items(org.rows("members").filter{it.words("role")!="guest"},key={it.words("accountId")}) { member -> Card { Column(Modifier.padding(12.dp)) { Text("${member.words("accountId")} · ${member.words("role")}")
                    if(member.yes("manageable")) Row { TextButton(onClick={ask(org,buildJsonObject{put("action","set-member-role");put("accountId",member.getValue("accountId"));put("role",if(member.words("role")=="admin")"member" else "admin")},"更改原成员角色","按当前组织角色更改，旧邀请按原规则撤回。")},enabled=editable){Text("设为${if(member.words("role")=="admin")"成员" else "管理员"}")}; TextButton(onClick={ask(org,buildJsonObject{put("action","remove-member");put("accountId",member.getValue("accountId"))},"移除组织成员","撤回其项目/部门资格；所拥有项目按原规则承接，原工作与凭据不搬移。")},enabled=editable){Text("移除成员")} }
                } } }
                if(org.yes("canManage")) item { TextButton(onClick={editor=OrganizationEdit("invite",org)},enabled=editable){Text("邀请指定账户")};TextButton(onClick={editor=OrganizationEdit("invite-guest",org)},enabled=editable){Text("邀请限定范围访客")}; org.rows("invitations").filter{it.words("kind")!="guest"}.forEach { invitation -> Row { Text(invitation.words("accountId")); TextButton(onClick={ask(org,buildJsonObject{put("action","cancel-invitation");put("invitationId",invitation.getValue("id"))},"撤回原邀请","撤回这个指定账户的原邀请。")},enabled=editable){Text("撤回")} } } }
                items(org.rows("members").filter{it.words("role")=="guest"&&it["guest"] is JsonObject},key={"guest:"+it.words("accountId")}){member->val guest=member.getValue("guest").jsonObject;Card{Column(Modifier.padding(12.dp)){Text(member.words("accountId")+" · 访客");Text("访问到期："+nativeGuestDate(guest["expiresAt"]));NativeGuestScopeSummary(guest.rows("resources"),org);if(org.yes("canManage"))TextButton(onClick={ask(org,buildJsonObject{put("action","revoke-guest");put("accountId",member.getValue("accountId"));put("joinId",member.getValue("joinId"))},"撤销此原访客","撤回这个原成员代次的未来访问；保留历史和原请求，不取消或重做已受理工作。")},enabled=editable){Text("撤销此原访客")}}}}
                items(org.rows("invitations").filter{it.words("kind")=="guest"},key={"guest-invite:"+it.words("id")}){invitation->val guest=invitation["guest"] as? JsonObject;Card{Column(Modifier.padding(12.dp)){Text(invitation.words("accountId")+" · 访客邀请待接受");Text("邀请到期："+nativeGuestDate(invitation["expiresAt"]));Text("访问到期："+nativeGuestDate(guest?.get("expiresAt")));NativeGuestScopeSummary(guest?.rows("resources")?:emptyList(),org);TextButton(onClick={ask(org,buildJsonObject{put("action","cancel-invitation");put("invitationId",invitation.getValue("id"))},"撤回原访客邀请","只撤回这个尚未接受的原邀请。")},enabled=editable&&org.yes("canManage")){Text("撤回访客邀请")}}}}
                item { Text("部门",style=MaterialTheme.typography.titleMedium) }
                items(org.rows("departments"),key={it.words("id")}) { department -> Card { Column(Modifier.padding(12.dp)) { Text(department.words("name")); val parent=org.rows("departments").find{it.words("id")==department.words("parentId")}; if(parent!=null) Text("上级：${parent.words("name")}"); Text(department.strings("members").joinToString("、")); if(org.yes("canManage")) Row { TextButton(onClick={editor=OrganizationEdit("department",org,department)},enabled=editable){Text("修改部门")}; TextButton(onClick={ask(org,buildJsonObject{put("action","remove-department");put("id",department.getValue("id"))},"移除部门","先移走子部门与登记资源；相关规则与待接受邀请将撤回。")},enabled=editable){Text("移除")} } } } }
                if(org.yes("canManage")) item { TextButton(onClick={editor=OrganizationEdit("department",org)},enabled=editable){Text("新增部门")} }
                item { Text("项目归属",style=MaterialTheme.typography.titleMedium) }
                items(org.rows("projects"),key={it.words("id")}) { project -> Card { Column(Modifier.padding(12.dp)) { Text(project.words("name"),style=MaterialTheme.typography.titleSmall); Text("owner ${project.words("ownerAccountId")} · 修订 ${project.words("revision")}${if(project.yes("archived"))" · 已归档" else ""}")
                    project.rows("members").forEach { member -> Row { Text(member.words("accountId"),Modifier.weight(1f)); if(member.words("accountId")!=project.words("ownerAccountId") && (project.yes("canManage") || member.words("accountId")==client.host.accountId)) TextButton(onClick={ask(org,projectFields(project,buildJsonObject{put("action",if(project.yes("canManage"))"remove-project-member" else "leave-project");if(project.yes("canManage"))put("accountId",member.getValue("accountId"));put("joinId",member.getValue("joinId"))}),"退出或移除原项目成员","仅撤回此成员代次的项目访问；组织及其他项目不变。")},enabled=editable){Text(if(project.yes("canManage"))"移除" else "退出")} } }
                    if(project.yes("canManage")) { Row { TextButton(onClick={editor=OrganizationEdit("project-name",org,project=project)},enabled=editable){Text("项目名称")}; TextButton(onClick={ask(org,projectFields(project,buildJsonObject{put("action","archive-project");put("archived",!project.yes("archived"))}),if(project.yes("archived"))"恢复项目" else "归档项目","项目边界和历史保留，未来访问按当前成员与规则决定。")},enabled=editable){Text(if(project.yes("archived"))"恢复" else "归档")} }
                        if(!project.yes("archived")) Row { TextButton(onClick={editor=OrganizationEdit("project-add",org,project=project)},enabled=editable){Text("加入组织成员")}; TextButton(onClick={editor=OrganizationEdit("project-transfer",org,project=project)},enabled=editable&&project.rows("members").size>1){Text("交接 owner")} }
                    }
                } } }
                item { Text("资源与当前权限",style=MaterialTheme.typography.titleMedium) }
                items(org.rows("resources"),key={it.words("scope")+it.words("id")}) { resource -> Card { Column(Modifier.padding(12.dp)) { Text(resource.words("label")); Text(scopeNames[resource.words("scope")]?:"原共享资源",style=MaterialTheme.typography.bodySmall); val access=resource["access"] as? JsonObject; Text(if(access==null)"当前账户没有数据访问" else "${access.words("role")} · "+flagNames.filter{access.yes(it.key)}.values.joinToString("、"));
                    if(resource.yes("canManage")&&resource["allowedFlags"] is JsonArray) { TextButton(onClick={editor=OrganizationEdit("grant",org,resource=resource)},enabled=editable){Text("增加本资源规则")}; org.rows("grants").filter{it.words("scope")==resource.words("scope")&&it.words("resourceId")==resource.words("id")}.forEach { grant -> Text("${grant.words("decision")} · ${audienceText(grant["audience"]!!.jsonObject,org)}"); Row { TextButton(onClick={editor=OrganizationEdit("grant",org,grant,resource=resource)},enabled=editable){Text("编辑规则")}; TextButton(onClick={ask(org,buildJsonObject{put("action","remove-grant");put("id",grant.getValue("id"))},"撤回原资源规则","移除此规则后，按其他当前规则和项目边界重新决定访问。")},enabled=editable){Text("撤回")} } } }
                } } }
            }
        }
        if(model.busy) LinearProgressIndicator(Modifier.fillMaxWidth())
    }
    confirm?.let { value -> AlertDialog(onDismissRequest={if(!model.busy)confirm=null},title={Text(value.command.title)},text={Text(value.detail)},confirmButton={TextButton(onClick={model.submit(value.command){confirm=null}},enabled=!model.busy&&model.pending==null){Text("确认本次变更")}},dismissButton={TextButton(onClick={confirm=null},enabled=!model.busy){Text("返回")}}) }
    editor?.let { edit -> if(edit.kind=="invite-guest")NativeOrganizationGuestEditor(edit.org,model.busy,model.pending!=null||!model.journalReady,model.problem,{editor=null}){fields,title->model.submit(model.command(edit.org,fields,title)){editor=null}}else OrganizationEditor(edit,model.busy,model.pending!=null||!model.journalReady,model.problem,{editor=null}) { fields,title -> model.submit(model.command(edit.org,fields,title)){editor=null} } }
}

private fun projectFields(project: JsonObject, fields: JsonObject) = buildJsonObject { put("projectId",project.getValue("id"));put("projectRevision",project.number("revision"));fields.forEach{(key,value)->put(key,value)} }
private fun audienceText(audience: JsonObject, org: JsonObject) = when(audience.words("kind")){"account"->audience.words("accountId");"department"->org.rows("departments").find{it.words("id")==audience.words("departmentId")}?.words("name").orEmpty()+if(audience.yes("descendants"))"及下级部门" else "";else->"整个组织（仍需项目成员资格）"}

@Composable private fun OrgChoice(label: String, choices: List<Pair<String,String>>, selected: String, enabled: Boolean, choose: (String)->Unit) {
    var expanded by remember { mutableStateOf(false) }; Column { Text(label,style=MaterialTheme.typography.labelLarge); Box { OutlinedButton(onClick={expanded=true},enabled=enabled){Text(choices.find{it.first==selected}?.second?:"明确选择")}; DropdownMenu(expanded,{expanded=false}){choices.forEach{(id,name)->DropdownMenuItem(text={Text(name)},onClick={choose(id);expanded=false})}} } }
}
@Composable private fun OrganizationEditor(edit: OrganizationEdit, working: Boolean, waiting: Boolean, problem: String, dismiss: ()->Unit, save: (JsonObject,String)->Unit) {
    val org=edit.org; val item=edit.subject; val project=edit.project; val resource=edit.resource; val audience=item?.get("audience") as? JsonObject; val access=item?.get("access") as? JsonObject
    var name by remember(edit){mutableStateOf(if(edit.kind=="project-name")project!!.words("name") else item?.words("name")?:if(edit.kind=="rename")org.words("name") else "")}
    var account by remember(edit){mutableStateOf(audience?.words("accountId").orEmpty())}; var department by remember(edit){mutableStateOf(if(edit.kind=="department")item?.words("parentId").orEmpty().let{if(it=="null")"" else it}else audience?.words("departmentId").orEmpty())}
    var picked by remember(edit){mutableStateOf(item?.strings("members")?.toSet()?:emptySet())}; var audienceKind by remember(edit){mutableStateOf(audience?.words("kind")?:"organization")}; var descendants by remember(edit){mutableStateOf(audience?.yes("descendants")?:false)}
    var decision by remember(edit){mutableStateOf(item?.words("decision")?:"allow")}; var role by remember(edit){mutableStateOf(access?.words("role")?:"viewer")}; var flags by remember(edit){mutableStateOf(flagNames.keys.filter{access?.yes(it)==true}.toSet())};var localError by remember(edit){mutableStateOf("")}
    val blocked=working||waiting;val enabled=!blocked
    val title=when(edit.kind){"rename"->"组织名称";"invite"->"邀请原账户";"department"->"部门设置";"project-name"->"项目名称";"project-add"->"加入原组织成员";"project-transfer"->"交接项目 owner";else->"本资源访问规则"}
    fun body():JsonObject = when(edit.kind){
        "rename"->buildJsonObject{require(name.isNotBlank());put("action","rename");put("name",name)}
        "invite"->buildJsonObject{require(Regex("[A-Za-z0-9][A-Za-z0-9_-]{0,79}").matches(account)){"填写指定账户 ID。"};put("action","invite");put("accountId",account);put("departmentIds",JsonArray(picked.map(::JsonPrimitive)))}
        "department"->buildJsonObject{require(name.isNotBlank());put("action","save-department");item?.let{put("id",it.getValue("id"))};put("name",name);put("parentId",if(department.isEmpty())JsonNull else JsonPrimitive(department));put("members",JsonArray(picked.map(::JsonPrimitive)))}
        "project-name"->projectFields(project!!,buildJsonObject{require(name.isNotBlank());put("action","rename-project");put("name",name)})
        "project-add"->projectFields(project!!,buildJsonObject{val member=org.rows("members").first{it.words("accountId")==account&&it.words("role")!="guest"};put("action","add-project-member");put("accountId",account);put("organizationJoinId",member.getValue("joinId"))})
        "project-transfer"->projectFields(project!!,buildJsonObject{val member=project.rows("members").first{it.words("accountId")==account};require(account!=project.words("ownerAccountId"));put("action","transfer-project");put("accountId",account);put("joinId",member.getValue("joinId"))})
        else->buildJsonObject{requireNotNull(resource);put("action","save-grant");put("scope",resource.getValue("scope"));put("resourceId",resource.getValue("id"));put("audience",buildJsonObject{put("kind",audienceKind);if(audienceKind=="account"){require(account.isNotEmpty());put("accountId",account)};if(audienceKind=="department"){require(department.isNotEmpty());put("departmentId",department);put("descendants",descendants)}});put("decision",decision);if(decision=="allow")put("access",buildJsonObject{put("role",role);flagNames.keys.forEach{put(it,it in flags&&resource["maximum"]!!.jsonObject.yes(it)&&(it=="files"||role=="participant"))}})}
    }
    AlertDialog(onDismissRequest={if(!working)dismiss()},title={Text(title)},text={Column(Modifier.heightIn(max=520.dp).verticalScroll(rememberScrollState()),verticalArrangement=Arrangement.spacedBy(8.dp)){
        if(problem.isNotEmpty())Text(problem,color=MaterialTheme.colorScheme.error);if(localError.isNotEmpty())Text(localError,color=MaterialTheme.colorScheme.error)
        if(edit.kind in listOf("rename","department","project-name"))OutlinedTextField(name,{name=it},enabled=enabled,label={Text("显示名称")})
        if(edit.kind=="invite")OutlinedTextField(account,{account=it},enabled=enabled,label={Text("指定配对账户 ID")})
        if(edit.kind in listOf("project-add","project-transfer")){val choices=if(edit.kind=="project-add")org.rows("members").filter{candidate->candidate.words("role")!="guest"&&project!!.rows("members").none{it.words("accountId")==candidate.words("accountId")}}else project!!.rows("members").filter{it.words("accountId")!=project.words("ownerAccountId")};OrgChoice("选择原成员",choices.map{it.words("accountId") to it.words("accountId")},account,enabled){account=it};if(edit.kind=="project-transfer")Text("原 owner 保留成员身份，项目管理权交给所选当前成员。原任务和凭据不搬移。")}
        if(edit.kind=="department")OrgChoice("上级部门",listOf("" to "无上级部门")+org.rows("departments").filter{it.words("id")!=item?.words("id")}.map{it.words("id") to it.words("name")},department,enabled){department=it}
        if(edit.kind in listOf("invite","department")){val rows=if(edit.kind=="invite")org.rows("departments")else org.rows("members").filter{it.words("role")!="guest"};rows.forEach{row->val id=row.words(if(edit.kind=="invite")"id" else "accountId");Row{Checkbox(id in picked,{checked->picked=if(checked)picked+id else picked-id},enabled=enabled);Text(if(edit.kind=="invite")row.words("name")else id)}}}
        if(edit.kind=="grant"){
            OrgChoice("受众",listOf("organization" to "组织","department" to "部门","account" to "指定成员"),audienceKind,enabled&&item==null){audienceKind=it}
            if(audienceKind=="account")OrgChoice("原成员",org.rows("members").filter{it.words("role")!="guest"||decision=="deny"}.map{it.words("accountId") to it.words("accountId")},account,enabled&&item==null){account=it}
            if(audienceKind=="department"){OrgChoice("原部门",org.rows("departments").map{it.words("id") to it.words("name")},department,enabled&&item==null){department=it};Row{Checkbox(descendants,{descendants=it},enabled=enabled);Text("包含下级部门")}}
            OrgChoice("规则决定",listOf("allow" to "允许","deny" to "拒绝"),decision,enabled){decision=it}
            if(decision=="allow"){val maximum=resource!!.getValue("maximum").jsonObject;OrgChoice("访问角色",listOf("viewer" to "查看")+if(maximum.words("role")=="participant"&&resource.words("scope")!="shared-templates")listOf("participant" to "参与")else emptyList(),role,enabled){role=it};resource.strings("allowedFlags").filter{it in flagNames&&maximum.yes(it)}.forEach{flag->Row{Checkbox(flag in flags,{checked->flags=if(checked)flags+flag else flags-flag},enabled=enabled&&(flag=="files"||role=="participant"));Text(flagNames.getValue(flag))}}}
            Text("项目成员资格和本机委派上限继续生效；参与审批不等于自动批准动作。",style=MaterialTheme.typography.bodySmall)
        }
    }},confirmButton={TextButton(onClick={try{localError="";save(body(),title)}catch(error:Throwable){localError=error.message?:"核对原字段后再保存。"}},enabled=enabled){Text("保存本次变更")}},dismissButton={TextButton(onClick=dismiss,enabled=!working){Text("返回；未知结果保留原请求")}})
}
