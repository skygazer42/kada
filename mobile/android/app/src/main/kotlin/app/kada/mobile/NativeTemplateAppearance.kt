package app.kada.mobile

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.RectangleShape
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.unit.dp
import java.util.Base64
import kotlinx.serialization.json.*

// Fixed OpenMaus package-format color/avatar/crop contract; current paired document grant is authoritative.
// Original source and native adaptation: third_party/OpenMausBot/APPEARANCE-SOURCES.json.
internal val templateAppearanceColors=linkedMapOf("green" to 0xff4d8b5fL,"blue" to 0xff4b7dbbL,"red" to 0xffb85b55L,"orange" to 0xffc17f42L,"purple" to 0xff8c6bb0L,"cyan" to 0xff449eacL,"pink" to 0xffc77b9fL,"yellow" to 0xffb69d3eL,"teal" to 0xff3e8f83L,"coral" to 0xffd18474L,"silver" to 0xff9ca3afL,"chrome" to 0xff9ca3afL)
internal data class NativeTemplateLook(val color:String,val crop:String?,val avatar:Bitmap?,val avatarState:String?,val expression:String?,val body:String?)
private fun JsonObject.appearanceText(key:String)=(this[key] as? JsonPrimitive)?.takeIf{it.isString}?.contentOrNull

internal fun nativeTemplateAvatarBytes(avatar:JsonObject):ByteArray?{
    val mime=avatar.appearanceText("mime")?:return null
    val encoded=avatar.appearanceText("data")?:return null
    if(avatar.appearanceText("crop") !in setOf("circle","rounded","square")||encoded.isEmpty()||encoded.length>87384||!Regex("[A-Za-z0-9+/]+={0,2}").matches(encoded))return null
    val bytes=try{Base64.getDecoder().decode(encoded)}catch(error:IllegalArgumentException){return null}
    if(bytes.size>65536)return null
    fun starts(vararg values:Int)=bytes.size>=values.size&&values.indices.all{(bytes[it].toInt() and 255)==values[it]}
    val valid=when(mime){"image/png"->starts(0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a);"image/jpeg"->starts(0xff,0xd8,0xff);"image/webp"->starts(0x52,0x49,0x46,0x46)&&bytes.size>=12&&bytes.copyOfRange(8,12).contentEquals(byteArrayOf(0x57,0x45,0x42,0x50));else->false}
    return if(valid)bytes else null
}
private fun nativeTemplateBitmap(bytes:ByteArray):Bitmap?{
    val bounds=BitmapFactory.Options().apply{inJustDecodeBounds=true};BitmapFactory.decodeByteArray(bytes,0,bytes.size,bounds)
    if(bounds.outWidth<=0||bounds.outHeight<=0||bounds.outWidth>16384||bounds.outHeight>16384||bounds.outWidth.toLong()*bounds.outHeight>64_000_000)return null
    val options=BitmapFactory.Options();var sample=1;while(bounds.outWidth/sample>256||bounds.outHeight/sample>256)sample*=2;options.inSampleSize=sample
    return BitmapFactory.decodeByteArray(bytes,0,bytes.size,options)
}
internal fun nativeTemplateLook(template:JsonObject,kind:String,key:String):NativeTemplateLook?{
    if(kind !in setOf("agents","presets"))return null
    val rows=(template[kind] as? JsonArray)?.mapNotNull{it as? JsonObject}?:return null
    val row=rows.singleOrNull{it.appearanceText("key")==key}?:return null
    val metadata=row["appearance"] as? JsonObject
    val canRead=(template["canRequestInstall"] as? JsonPrimitive)?.booleanOrNull==true
    val document=if(canRead)(template["document"] as? JsonObject)?.get("package") as? JsonObject else null
    val original=(document?.get(kind) as? JsonArray)?.mapNotNull{it as? JsonObject}?.singleOrNull{it.appearanceText("key")==key}
    val source=(if(kind=="presets")original?.get("bot") as? JsonObject else original)?.get("appearance") as? JsonObject
    val color=(source?:metadata)?.appearanceText("color")?.takeIf{it in templateAppearanceColors}?:return null
    val avatar=source?.get("avatar") as? JsonObject
    val crop=(avatar?.appearanceText("crop")?:metadata?.appearanceText("crop"))?.takeIf{it in setOf("circle","rounded","square")}
    val bitmap=avatar?.let{nativeTemplateAvatarBytes(it)}?.let{nativeTemplateBitmap(it)}
    val hasAvatar=(metadata?.get("hasAvatar") as? JsonPrimitive)?.booleanOrNull==true
    val status=when{avatar!=null&&bitmap==null->"原头像无法显示";avatar!=null->null;hasAvatar&&document==null->if(canRead)"打开获授权详情查看头像" else "头像未共享";hasAvatar->"原头像资料不可用";else->null}
    return NativeTemplateLook(color,crop,bitmap,status,source?.appearanceText("mascotExpression")?.takeIf{it.length<=80},source?.appearanceText("mascotBody")?.takeIf{it.length<=40})
}

@Composable internal fun NativeTemplateAppearanceSummary(template:JsonObject){
    val colors=remember(template){listOf("agents","presets").flatMap{kind->(template[kind] as? JsonArray)?.mapNotNull{row->((row as? JsonObject)?.get("appearance") as? JsonObject)?.appearanceText("color")?.takeIf{it in templateAppearanceColors}}?:emptyList()}}
    if(colors.isNotEmpty())Text("来源外观颜色："+colors.distinct().joinToString("、"),style=MaterialTheme.typography.bodySmall)
}

@Composable internal fun NativeTemplateAppearance(template:JsonObject,kind:String,key:String,name:String){
    val look=remember(template,kind,key){nativeTemplateLook(template,kind,key)}?:return
    val shape=when(look.crop){"square"->RectangleShape;"rounded"->RoundedCornerShape(10.dp);else->CircleShape}
    Row(horizontalArrangement=Arrangement.spacedBy(10.dp)){
        Box(Modifier.size(48.dp).clip(shape).background(Color(templateAppearanceColors.getValue(look.color)))){
            if(look.avatar!=null)Image(look.avatar.asImageBitmap(),contentDescription="$name 的来源头像",modifier=Modifier.fillMaxSize(),contentScale=ContentScale.Crop)
        }
        Column{Text("来源颜色：${look.color}",style=MaterialTheme.typography.bodySmall);look.crop?.let{Text("头像裁剪："+(mapOf("circle" to "圆形","rounded" to "圆角","square" to "方形")[it]),style=MaterialTheme.typography.bodySmall)};look.avatarState?.let{Text(it,style=MaterialTheme.typography.bodySmall)};listOfNotNull(look.expression,look.body).takeIf{it.isNotEmpty()}?.let{Text(it.joinToString(" · "),style=MaterialTheme.typography.bodySmall)}}
    }
}
