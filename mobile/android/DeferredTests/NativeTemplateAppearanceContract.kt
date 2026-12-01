// Deferred native source only; no attachment/execution until the user requests validation.
package app.kada.mobile

import kotlinx.serialization.json.*

fun nativeTemplateAppearanceContractAssertions(){
    val png="iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j7T0AAAAASUVORK5CYII="
    fun avatar(data:String=png)=buildJsonObject{put("mime","image/png");put("data",data);put("crop","circle")}
    val metadata=buildJsonObject{put("key","researcher");put("name","Researcher");put("appearance",buildJsonObject{put("color","blue");put("hasAvatar",true);put("crop","circle")})}
    val document=buildJsonObject{put("package",buildJsonObject{put("agents",buildJsonArray{add(buildJsonObject{put("key","researcher");put("appearance",buildJsonObject{put("color","blue");put("avatar",avatar())})})})})}
    val hidden=buildJsonObject{put("canRequestInstall",false);put("agents",JsonArray(listOf(metadata)));put("document",document)}
    val view=nativeTemplateLook(hidden,"agents","researcher")!!;check(view.avatar==null&&view.avatarState=="头像未共享"&&view.color=="blue")
    val allowed=buildJsonObject{hidden.forEach{(key,value)->put(key,value)};put("canRequestInstall",true)}
    check(nativeTemplateLook(allowed,"agents","researcher")!!.avatar!=null)
    check(nativeTemplateAvatarBytes(avatar("PHN2Zy8+"))==null)
    check(nativeTemplateAvatarBytes(avatar("a".repeat(87385)))==null)
    check(nativeTemplateLook(allowed,"agents","different-key")==null)
}
