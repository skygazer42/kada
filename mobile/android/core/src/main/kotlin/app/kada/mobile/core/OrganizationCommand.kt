package app.kada.mobile.core

import kotlinx.serialization.Serializable
import kotlinx.serialization.json.*

// Rakazo Space/organization mutations and Codync original-pairing request identity; native thin protocol adapter.
// Sources/licenses: third_party/Rakazo/ORGANIZATION-SOURCES.json and third_party/Codync/MOBILE-SOURCES.json.
@Serializable data class OrganizationCommand(
    val computerId: String, val accountId: String, val deviceId: String, val pairingId: String,
    val organizationId: String, val title: String, val body: JsonObject, val accept: Boolean = false, val version: Int = 1,
) {
    init {
        require(version == 1 && Regex("[a-f0-9]{64}").matches(pairingId)) { "原组织请求版本或配对代次不可用。" }
        require(Regex("[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}").matches(organizationId)) { "原组织身份不可用。" }
        require(body.toString().toByteArray().size <= 65536 && title.length <= 300)
        require(Regex("[A-Za-z0-9_-]{1,100}").matches(body["requestId"]?.jsonPrimitive?.content.orEmpty())) { "原组织请求编号不可用。" }
        if(accept) require(body.keys == setOf("requestId", "invitationId"))
        else {
            require((body["revision"]?.jsonPrimitive?.longOrNull ?: 0) > 0)
            require(body["action"]?.jsonPrimitive?.content in actions) { "此原生页面不能登记本机项目或扩大委派上限。" }
            if(body["action"]?.jsonPrimitive?.content=="invite-guest")validateGuest(body)
            if(body["action"]?.jsonPrimitive?.content=="revoke-guest"){require(body.keys==setOf("revision","requestId","action","accountId","joinId"));require(accountPattern.matches(body.getValue("accountId").jsonPrimitive.content)&&uuid.matches(body.getValue("joinId").jsonPrimitive.content))}
        }
    }
    val requestId get() = body.getValue("requestId").jsonPrimitive.content
    val path get() = "/remote/api/organizations/$organizationId/" + if(accept) "accept" else "changes"
    val receiptPath get() = "/remote/api/organizations/$organizationId/operations/$requestId"
    fun accepts(result: JsonObject): Boolean = result["id"]?.jsonPrimitive?.contentOrNull == organizationId && (result["revision"]?.jsonPrimitive?.longOrNull ?: 0) > 0 &&
        (if(accept) result["accepted"]?.jsonPrimitive?.booleanOrNull == true else result["revision"]?.jsonPrimitive?.longOrNull == body.getValue("revision").jsonPrimitive.long + 1) &&
        (body["projectId"] == null || result["projectId"] == body["projectId"] && result["projectRevision"]?.jsonPrimitive?.longOrNull == (body["projectRevision"]?.jsonPrimitive?.longOrNull ?: -1) + 1)
        &&when(body["action"]?.jsonPrimitive?.content){"invite-guest"->guestAck(result);"revoke-guest"->result["accountId"]==body["accountId"]&&result["joinId"]==body["joinId"]&&result["revoked"]?.jsonPrimitive?.booleanOrNull==true;else->true}
    fun belongs(host: PortalHost, session: JsonObject) = host.computer.id == computerId && host.accountId == accountId && host.deviceId == deviceId &&
        session["accountId"]?.jsonPrimitive?.contentOrNull == accountId && session["deviceId"]?.jsonPrimitive?.contentOrNull == deviceId && session["pairingId"]?.jsonPrimitive?.contentOrNull == pairingId
    companion object {
        val actions = setOf("rename", "archive", "invite", "cancel-invitation", "set-member-role", "remove-member", "save-department", "remove-department", "save-grant", "remove-grant",
            "rename-project", "archive-project", "add-project-member", "remove-project-member", "leave-project", "transfer-project","invite-guest","revoke-guest")
        private val accountPattern=Regex("[A-Za-z0-9][A-Za-z0-9_-]{0,79}")
        private val uuid=Regex("[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}")
        private val flags=setOf("files","controls","edits","queue","assistantInput","approvals")
        private val permissions=mapOf("shared-threads" to setOf("files","controls","queue","assistantInput","approvals"),"shared-rooms" to setOf("files","approvals"),"shared-work-items" to setOf("controls","edits"),"shared-templates" to setOf("files"),"shared-pages" to setOf("files","edits"))
        private fun access(raw:JsonElement):JsonObject{val value=raw.jsonObject;require(value.keys.all{it=="role"||it in flags});val role=value["role"]?.jsonPrimitive?.content;require(role in setOf("viewer","participant"));return buildJsonObject{put("role",requireNotNull(role));for(flag in flags){val supplied=value[flag];require(supplied==null||supplied.jsonPrimitive.booleanOrNull!=null);put(flag,supplied?.jsonPrimitive?.booleanOrNull==true)}}}
        private fun validateGuest(body:JsonObject){
            require(body.keys==setOf("revision","requestId","action","accountId","expiresAt","accessExpiresAt","resources")&&accountPattern.matches(body.getValue("accountId").jsonPrimitive.content))
            val invite=body.getValue("expiresAt").jsonPrimitive.long;val end=body.getValue("accessExpiresAt").jsonPrimitive.long;require(invite>0&&end>invite&&end<9007199254740991)
            val resources=body.getValue("resources").jsonArray;require(resources.size in 1..64);val identities=mutableSetOf<String>()
            for(raw in resources){val row=raw.jsonObject;require(row.keys==setOf("scope","resourceId","access")||row.keys==setOf("scope","resourceId","access","projectId"));val scope=row.getValue("scope").jsonPrimitive.content;val id=row.getValue("resourceId").jsonPrimitive.content;val allowed=permissions[scope];require(allowed!=null&&identities.add("$scope:$id")&&(if(scope=="shared-templates")Regex("[a-z0-9][a-z0-9-]{0,47}").matches(id)else uuid.matches(id)));row["projectId"]?.let{require(uuid.matches(it.jsonPrimitive.content))};val grant=access(row.getValue("access"));require(scope!="shared-templates"||grant["role"]?.jsonPrimitive?.content=="viewer");for(flag in flags)require(grant.getValue(flag).jsonPrimitive.boolean.not()||flag in allowed&&(flag=="files"||grant.getValue("role").jsonPrimitive.content=="participant"))}
        }
    }
    private fun guestAck(result:JsonObject):Boolean{
        val invitation=result["invitation"] as? JsonObject?:return false;val guest=invitation["guest"] as? JsonObject?:return false
        if(invitation["kind"]?.jsonPrimitive?.contentOrNull!="guest"||invitation["accountId"]!=body["accountId"]||invitation["expiresAt"]!=body["expiresAt"]||guest["expiresAt"]!=body["accessExpiresAt"]||!uuid.matches(invitation["id"]?.jsonPrimitive?.contentOrNull.orEmpty()))return false
        val actual=guest["resources"] as? JsonArray?:return false;val selected=body.getValue("resources").jsonArray;if(actual.size!=selected.size)return false
        return selected.all{raw->val row=raw.jsonObject;val match=actual.map{it.jsonObject}.singleOrNull{it["scope"]==row["scope"]&&it["resourceId"]==row["resourceId"]&&it["projectId"]==row["projectId"]};match!=null&&access(match.getValue("access"))==access(row.getValue("access"))}
    }
}
