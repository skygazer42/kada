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
        }
    }
    val requestId get() = body.getValue("requestId").jsonPrimitive.content
    val path get() = "/remote/api/organizations/$organizationId/" + if(accept) "accept" else "changes"
    val receiptPath get() = "/remote/api/organizations/$organizationId/operations/$requestId"
    fun accepts(result: JsonObject): Boolean = result["id"]?.jsonPrimitive?.contentOrNull == organizationId && (result["revision"]?.jsonPrimitive?.longOrNull ?: 0) > 0 &&
        (if(accept) result["accepted"]?.jsonPrimitive?.booleanOrNull == true else result["revision"]?.jsonPrimitive?.longOrNull == body.getValue("revision").jsonPrimitive.long + 1) &&
        (body["projectId"] == null || result["projectId"] == body["projectId"] && result["projectRevision"]?.jsonPrimitive?.longOrNull == (body["projectRevision"]?.jsonPrimitive?.longOrNull ?: -1) + 1)
    fun belongs(host: PortalHost, session: JsonObject) = host.computer.id == computerId && host.accountId == accountId && host.deviceId == deviceId &&
        session["accountId"]?.jsonPrimitive?.contentOrNull == accountId && session["deviceId"]?.jsonPrimitive?.contentOrNull == deviceId && session["pairingId"]?.jsonPrimitive?.contentOrNull == pairingId
    companion object {
        val actions = setOf("rename", "archive", "invite", "cancel-invitation", "set-member-role", "remove-member", "save-department", "remove-department", "save-grant", "remove-grant",
            "rename-project", "archive-project", "add-project-member", "remove-project-member", "leave-project", "transfer-project")
    }
}
