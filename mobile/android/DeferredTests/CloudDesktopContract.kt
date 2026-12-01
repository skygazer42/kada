// Deferred source only; do not build or execute until the user requests validation.
package app.kada.mobile.deferred

import app.kada.mobile.core.CloudDesktopCommand
import app.kada.mobile.core.PortalHost
import kotlinx.serialization.json.*

fun originalCloudDesktopContract(host:PortalHost){
    val scope="a".repeat(64);val body=buildJsonObject{put("requestId","original-view");put("machineId","bx_23456789");put("revision",3)}
    val command=CloudDesktopCommand(host.computer.id,host.accountId,host.deviceId,"b".repeat(64),scope,"open","original-view",body)
    check(command.path=="/remote/api/cloud-desktops/$scope/viewers")
    check(runCatching{command.copy(body=buildJsonObject{body.forEach{(key,value)->put(key,value)};put("providerToken","forbidden")})}.isFailure)
    check(runCatching{CloudDesktopCommand.viewer(host,"https://another.invalid/remote/cloud-desktop/viewer#"+"c".repeat(43))}.isFailure)
    check(runCatching{CloudDesktopCommand.viewer(host,host.origin+"/remote/cloud-desktop/viewer?token=forbidden#"+"c".repeat(43))}.isFailure)
}
