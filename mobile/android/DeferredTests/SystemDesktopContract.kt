package app.kada.mobile.deferred

import app.kada.mobile.core.SystemDesktopCommand
import kotlinx.serialization.json.*

// Deferred source only: do not execute until validation is explicitly requested.
fun systemDesktopContractAssertions(){
    val scope="a".repeat(64);val view="b".repeat(43);val frame="c".repeat(64);val request="original-input"
    val body=buildJsonObject{put("requestId",request);put("frameId",frame);put("input",buildJsonObject{put("kind","click");put("x",0.5);put("y",0.25);put("button","left");put("count",1)})}
    val command=SystemDesktopCommand("computer","account","device","d".repeat(64),scope,"input",request,body,view)
    check(command.path=="/remote/api/system-desktops/$scope/views/$view/input");check(command.query()["body"]==body)
    check(command.result(buildJsonObject{put("scopeId",scope);put("kind","input");put("requestId",request);put("result",buildJsonObject{put("id",view);put("status","unknown");put("held",true)})})?.get("status")==JsonPrimitive("unknown"))
    check(runCatching{SystemDesktopCommand.input(buildJsonObject{put("kind","click");put("x",1.5);put("y",0.0);put("button","left");put("count",1)})}.isFailure)
    check(runCatching{command.result(buildJsonObject{put("scopeId",scope);put("kind","input");put("requestId","another");put("result",JsonNull)})}.isFailure)
}
