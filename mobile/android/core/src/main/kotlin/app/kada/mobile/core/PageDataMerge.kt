package app.kada.mobile.core

import kotlinx.serialization.json.*

// Native client of the existing version/CAS merge adapter; Rakazo fixed originals/license:
// third_party/Rakazo/PAGE-MERGE-SOURCES.json and NATIVE-PAGE-MERGE-SOURCES.json.
object PageDataMerge {
    private val token=Regex("[A-Za-z0-9_-]{43}")
    private val uuid=Regex("[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}")
    private fun number(value:JsonElement?,minimum:Long=0):Long{val field=value as? JsonPrimitive;require(field!=null&&!field.isString);return requireNotNull(field.longOrNull?.takeIf{it in minimum..9007199254740991L}){"原数据修订不可用。"}}
    private fun value(value:JsonElement){require(value.toString().toByteArray().size<=256*1024){"每份原 JSON 必须在 256 KiB 内。"}}
    private fun choices(raw:JsonElement):JsonArray{val rows=raw.jsonArray;require(rows.size<=1024);val paths=mutableSetOf<String>();rows.forEach{item->val choice=item.jsonObject;require(choice.keys==setOf("path","choose"));val path=choice.getValue("path").jsonPrimitive;val selected=choice.getValue("choose").jsonPrimitive;require(path.isString&&path.content.length<=8192&&(path.content.isEmpty()||path.content.startsWith('/'))&&paths.add(path.content)&&selected.isString&&selected.content in setOf("local","remote"))};return rows}
    private fun base(snapshot:JsonObject):JsonObject{val credential=snapshot["baseToken"]?.jsonPrimitive?.contentOrNull;require(credential!=null&&token.matches(credential)){"此原草稿没有可验证的基准；保留草稿，重新读取原数据范围后再明确处理。"};number(snapshot["revision"]);value(snapshot.getValue("value"));return buildJsonObject{put("revision",snapshot.getValue("revision"));put("value",snapshot.getValue("value"));put("token",credential)}}
    fun previewInput(snapshot:JsonObject,local:JsonElement,choiceRows:JsonArray=JsonArray(emptyList())):JsonObject{
        number(snapshot["version"],1);require(uuid.matches(snapshot.getValue("generation").jsonPrimitive.content));value(local);choices(choiceRows)
        return buildJsonObject{put("mode","merge-preview");put("version",snapshot.getValue("version"));put("generation",snapshot.getValue("generation"));put("base",base(snapshot));put("value",local);put("choices",choiceRows)}.also{require(it.toString().toByteArray().size<=820000)}
    }
    fun validateCommit(body:JsonObject){
        require(body.keys==setOf("mode","requestId","revision","version","generation","previewToken","base","value","choices")&&body["mode"]==JsonPrimitive("merge"));number(body["revision"]);number(body["version"],1);require(uuid.matches(body.getValue("generation").jsonPrimitive.content)&&token.matches(body.getValue("previewToken").jsonPrimitive.content));value(body.getValue("value"));choices(body.getValue("choices"))
        val original=body.getValue("base").jsonObject;require(original.keys==setOf("revision","value","token"));number(original["revision"]);require(token.matches(original.getValue("token").jsonPrimitive.content));value(original.getValue("value"));require(body.toString().toByteArray().size<=820000)
    }
    fun validatePreview(input:JsonObject,plan:JsonObject){
        require(plan["version"]==input["version"]&&plan["generation"]==input["generation"]&&number(plan["revision"])>=number(input.getValue("base").jsonObject["revision"])&&token.matches(plan.getValue("previewToken").jsonPrimitive.content)){"合并预览的原版本或代次不匹配。"}
        val conflicts=plan.getValue("conflicts").jsonArray;val unresolved=plan.getValue("unresolved").jsonArray;require(conflicts.size<=1024&&unresolved.size<=conflicts.size)
        val paths=mutableSetOf<String>();conflicts.forEach{raw->val conflict=raw.jsonObject;require(conflict.keys==setOf("path","base","local","remote"));val path=conflict.getValue("path").jsonPrimitive;require(path.isString&&path.content.length<=8192&&paths.add(path.content));for(key in listOf("base","local","remote")){val side=conflict.getValue(key).jsonObject;val exists=requireNotNull(side["exists"]?.jsonPrimitive?.booleanOrNull);require(side.keys==(if(exists)setOf("exists","value")else setOf("exists")))}}
        require(unresolved.all{raw->raw.jsonObject["path"]?.jsonPrimitive?.contentOrNull in paths});if(unresolved.isEmpty()){require(plan.containsKey("value"));value(plan.getValue("value"))}
    }
    fun commitFields(input:JsonObject,plan:JsonObject):JsonObject{
        validatePreview(input,plan);require(plan.getValue("unresolved").jsonArray.isEmpty()){"先选择每个冲突路径，再预览完整结果。"}
        return buildJsonObject{input.forEach{(key,value)->if(key!="mode")put(key,value)};put("mode","merge");put("revision",plan.getValue("revision"));put("previewToken",plan.getValue("previewToken"))}
    }
    fun matchesDraft(body:JsonObject,snapshot:JsonObject,local:JsonElement,choices:JsonArray=JsonArray(emptyList())):Boolean=body["mode"]==JsonPrimitive("merge")&&body["version"]==snapshot["version"]&&body["generation"]==snapshot["generation"]&&body["value"]==local&&body["base"]==base(snapshot)&&body["choices"]==choices
}
