package app.kada.mobile

import android.webkit.JavascriptInterface
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.compose.runtime.*
import androidx.compose.material3.Text
import androidx.compose.ui.Modifier
import androidx.compose.ui.viewinterop.AndroidView
import app.kada.mobile.core.PortalClient
import kotlinx.coroutines.*
import kotlinx.serialization.json.*
import java.io.ByteArrayInputStream
import java.security.SecureRandom
import java.util.Base64
import java.util.concurrent.atomic.AtomicInteger

// Original noVNC page/assets through existing paired PortalRelay; the bridge only addresses this original viewer.
// Sources/licenses: third_party/OpenMausBot/NATIVE-DESKTOP-RELAY-SOURCES.json.
internal class NativeDesktopRelay(val client:PortalClient,val pairingId:String,scopeId:String,viewId:String){
    val secret=ByteArray(32).also{SecureRandom().nextBytes(it)}.let{Base64.getUrlEncoder().withoutPadding().encodeToString(it)}
    private val prefix="/remote/api/cloud-desktops/$scopeId/viewers/$viewId/relay/"
    private val view=viewId;private val scope=CoroutineScope(SupervisorJob()+Dispatchers.Main.immediate);private val count=AtomicInteger();@Volatile private var active=true
    var browser:WebView?=null
    init{require(Regex("[a-f0-9]{64}").matches(scopeId)&&Regex("[A-Za-z0-9_-]{43}").matches(viewId)&&Regex("[a-f0-9]{64}").matches(pairingId))}
    suspend fun ready(){val session=client.session();require(session["accountId"]?.jsonPrimitive?.contentOrNull==client.host.accountId&&session["deviceId"]?.jsonPrimitive?.contentOrNull==client.host.deviceId&&session["pairingId"]?.jsonPrimitive?.contentOrNull==pairingId){"原中继配对已变化。"}}
    fun resource(path:String):WebResourceResponse{
        if(!active)return refused()
        val route=if(path=="/index.html")"page" else if(path.startsWith("/vendor/novnc/1.7.0/")&&Regex("[A-Za-z0-9_./-]+").matches(path)&&path.split('/').none{it==".."||it=="."})"assets/"+path.removePrefix("/vendor/novnc/1.7.0/") else return refused()
        return try{val value=runBlocking(Dispatchers.IO){client.bytes(prefix+route)};if(value.status!=200)return refused();val type=value.headers.entries.firstOrNull{it.key.equals("content-type",true)}?.value?:"application/octet-stream";val bytes=if(route=="page")value.body.decodeToString().replace("__KADA_NATIVE_DESKTOP_SECRET__",secret).toByteArray() else value.body
            WebResourceResponse(type.substringBefore(';'),"utf-8",200,"OK",mapOf("Cache-Control" to "no-store","X-Content-Type-Options" to "nosniff"),ByteArrayInputStream(bytes))
        }catch(error:Exception){refused()}
    }
    private fun refused()=WebResourceResponse("text/plain","utf-8",403,"Original viewer unavailable",emptyMap(),ByteArrayInputStream("Original paired viewer only".toByteArray()))
    @JavascriptInterface fun postMessage(raw:String){
        if(!active||raw.toByteArray().size>512*1024)return
        if(count.incrementAndGet()>8){count.decrementAndGet();return}
        scope.launch{var id:Long?=null;try{
            val request=Json.parseToJsonElement(raw).jsonObject;require(request.keys==setOf("id","secret","action","body")&&request["secret"]?.jsonPrimitive?.contentOrNull==secret)
            id=request["id"]?.jsonPrimitive?.longOrNull;require(id!=null&&id!!>0&&id!!<=9007199254740991L);val action=request["action"]?.jsonPrimitive?.contentOrNull;val body=request["body"] as? JsonObject?:error("Original viewer body required")
            val value=if(action=="handback"){
                require(body.isEmpty());val answer=client.request(prefix.removeSuffix("relay/")+"close","POST",buildJsonObject{put("requestId","native-page-$view")}).jsonObject;require(answer["viewId"]?.jsonPrimitive?.contentOrNull==view);answer.getValue("result")
            }else{val tail=when(action){"state","open","read","write"->action;"stream-close"->"close";else->error("Original viewer action required")};client.request(prefix+tail,"POST",body)}
            reply(buildJsonObject{put("id",id!!);put("ok",true);put("value",value)})
        }catch(error:CancellationException){throw error}catch(error:Exception){id?.let{reply(buildJsonObject{put("id",it);put("ok",false);put("error",error.message?:"原中继画面请求未确认。")})}}finally{count.decrementAndGet()}}
    }
    private fun reply(value:JsonObject){browser?.post{if(active)browser?.evaluateJavascript("window.kadaDesktopReply("+value.toString()+")",null)}}
    fun close(){active=false;browser?.removeJavascriptInterface("KadaDesktop");browser=null;scope.cancel();client.close()}
}
@Composable fun NativeCloudRelayView(source:PortalClient,pairingId:String,scopeId:String,viewId:String,modifier:Modifier=Modifier){
    val relay=remember(source,pairingId,scopeId,viewId){NativeDesktopRelay(source.fork(),pairingId,scopeId,viewId)};var ready by remember(relay){mutableStateOf(false)};var problem by remember(relay){mutableStateOf("")};var browser by remember(relay){mutableStateOf<WebView?>(null)}
    LaunchedEffect(relay){try{relay.ready();ready=true}catch(error:CancellationException){throw error}catch(error:Exception){problem=error.message?:"原中继配对不可用。"}}
    DisposableEffect(relay){onDispose{relay.close();browser?.stopLoading();browser?.destroy();browser=null}}
    if(!ready){Text(if(problem.isEmpty())"正在连接原加密中继画面…" else problem,modifier);return}
    AndroidView(modifier=modifier,factory={context->WebView(context).apply{
        browser=this;relay.browser=this;settings.javaScriptEnabled=true;settings.domStorageEnabled=false;settings.allowFileAccess=false;settings.allowContentAccess=false;settings.javaScriptCanOpenWindowsAutomatically=false;settings.setSupportMultipleWindows(false);settings.mixedContentMode=android.webkit.WebSettings.MIXED_CONTENT_NEVER_ALLOW
        addJavascriptInterface(relay,"KadaDesktop")
        webViewClient=object:WebViewClient(){
            private fun allowed(request:WebResourceRequest)=request.method=="GET"&&request.url.scheme=="https"&&request.url.host=="kada-desktop.invalid"&&request.url.port in listOf(-1,443)&&request.url.userInfo==null&&request.url.query==null&&request.url.fragment==null
            override fun shouldOverrideUrlLoading(view:WebView,request:WebResourceRequest)=!allowed(request)
            override fun shouldInterceptRequest(view:WebView,request:WebResourceRequest)=if(allowed(request))relay.resource(request.url.path.orEmpty()) else WebResourceResponse("text/plain","utf-8",403,"Original viewer only",emptyMap(),ByteArrayInputStream(ByteArray(0)))
        }
        loadUrl("https://kada-desktop.invalid/index.html")
    }})
}
