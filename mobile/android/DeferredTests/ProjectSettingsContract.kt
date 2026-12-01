// Deferred source only; do not build or execute until the user requests validation.
package app.kada.mobile.deferred

import app.kada.mobile.core.ProjectSettingsCommand
import kotlinx.serialization.json.*

fun originalProjectSettingsContract(){
    val project="a".repeat(64);val pairing="b".repeat(64)
    val body=buildJsonObject{put("requestId","original-config");put("version","c".repeat(64));put("tools",JsonArray(emptyList()))}
    val command=ProjectSettingsCommand("original-host","original-account","original-device",pairing,project,"mcp-tools","original-config",body)
    check(command.path=="/remote/api/settings-projects/$project/mcp-tools")
    check(command.acceptsReceipt(buildJsonObject{put("projectId",project);put("kind","mcp-tools");put("requestId","original-config");put("result",buildJsonObject{put("recorded",true);put("version","d".repeat(64))})}))
    check(runCatching{command.copy(body=buildJsonObject{body.forEach{(key,value)->put(key,value)};put("enabled",true)})}.isFailure)
}
