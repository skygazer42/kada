import SwiftUI
import WebKit
import CoreFoundation
import KadaKit

// Original noVNC assets/channel contract on the existing paired encrypted PortalRelay.
// Sources/licenses: third_party/OpenMausBot/NATIVE-DESKTOP-RELAY-SOURCES.json.
struct NativeCloudRelayView:UIViewRepresentable{
    let source:PortalClient
    let pairingId:String
    let scopeId:String
    let viewId:String
    final class Coordinator:NSObject,WKURLSchemeHandler,WKScriptMessageHandler,WKNavigationDelegate{
        let source:PortalClient
        let pairingId:String
        let viewId:String
        let prefix:String
        let secret:String
        weak var browser:WKWebView?
        var client:PortalClient?
        var opening:Task<PortalClient,Error>?
        var resources:[ObjectIdentifier:Task<Void,Never>]=[:]
        var requests:[Int:Task<Void,Never>]=[:]
        var active=true
        init(source:PortalClient,pairingId:String,scopeId:String,viewId:String){self.source=source;self.pairingId=pairingId;self.viewId=viewId;prefix="/remote/api/cloud-desktops/"+scopeId+"/viewers/"+viewId+"/relay/";secret=UUID().uuidString.replacingOccurrences(of:"-",with:"")+String(UUID().uuidString.replacingOccurrences(of:"-",with:"").prefix(11));super.init()}
        @MainActor func connection()async throws->PortalClient{
            guard active else{throw PortalError("原画面已关闭。")};if let client{return client};if let opening{return try await opening.value}
            let work=Task{ @MainActor in let fork=await self.source.fork();do{let session=try await fork.session();guard self.active,session["accountId"] as? String==self.source.host.accountId,session["deviceId"] as? String==self.source.host.deviceId,session["pairingId"] as? String==self.pairingId else{throw PortalError("原中继配对已变化。")};return fork}catch{await fork.close();throw error}}
            opening=work;do{let connected=try await work.value;guard active else{await connected.close();throw PortalError("原画面已关闭。")};client=connected;opening=nil;return connected}catch{opening=nil;throw error}
        }
        private func route(_ url:URL)->String?{
            guard url.scheme=="kada-desktop",url.host=="viewer",url.user==nil,url.password==nil,url.port==nil,url.query==nil,url.fragment==nil else{return nil}
            if url.path=="/index.html"{return "page"}
            let path=url.path;guard path.hasPrefix("/vendor/novnc/1.7.0/"),path.range(of:"^[A-Za-z0-9_./-]+$",options:.regularExpression) != nil,!path.split(separator:"/").contains(where:{$0==".."||$0=="."}) else{return nil};return "assets/"+String(path.dropFirst("/vendor/novnc/1.7.0/".count))
        }
        func webView(_ webView:WKWebView,start urlSchemeTask:WKURLSchemeTask){let id=ObjectIdentifier(urlSchemeTask);guard let url=urlSchemeTask.request.url,let route=route(url),urlSchemeTask.request.httpMethod=="GET",active else{urlSchemeTask.didFailWithError(PortalError("只允许同一原画面的静态资源。"));return}
            resources[id]=Task{ @MainActor in defer{self.resources.removeValue(forKey:id)};do{
                let client=try await self.connection(),value=try await client.bytes(self.prefix+route);try Task.checkCancellation();guard self.active,self.resources[id] != nil else{return};guard value.status==200 else{throw PortalError("原画面资源不可用。",status:value.status)}
                let data=route=="page" ? Data(String(decoding:value.data,as:UTF8.self).replacingOccurrences(of:"__KADA_NATIVE_DESKTOP_SECRET__",with:self.secret).utf8):value.data
                let response=HTTPURLResponse(url:url,statusCode:200,httpVersion:"HTTP/1.1",headerFields:["Content-Type":value.headers["content-type"] ?? "application/octet-stream","Cache-Control":"no-store","Access-Control-Allow-Origin":"*","X-Content-Type-Options":"nosniff"])!
                urlSchemeTask.didReceive(response);urlSchemeTask.didReceive(data);urlSchemeTask.didFinish()
            }catch{if self.active,self.resources[id] != nil,!Task.isCancelled{urlSchemeTask.didFailWithError(error)}}}
        }
        func webView(_ webView:WKWebView,stop urlSchemeTask:WKURLSchemeTask){resources.removeValue(forKey:ObjectIdentifier(urlSchemeTask))?.cancel()}
        func webView(_ webView:WKWebView,decidePolicyFor action:WKNavigationAction,decisionHandler:@escaping(WKNavigationActionPolicy)->Void){decisionHandler(action.request.url.flatMap{route($0)} == nil ? .cancel:.allow)}
        func userContentController(_ userContentController:WKUserContentController,didReceive message:WKScriptMessage){
            guard active,message.frameInfo.isMainFrame,message.frameInfo.request.url?.scheme=="kada-desktop",message.frameInfo.request.url?.host=="viewer",let raw=message.body as? String,raw.utf8.count<=512*1024,requests.count<8,let value=try? JSONSerialization.jsonObject(with:Data(raw.utf8)) as? [String:Any],Set(value.keys)==["id","secret","action","body"],value["secret"] as? String==secret,let number=value["id"] as? NSNumber,CFGetTypeID(number) != CFBooleanGetTypeID(),number.doubleValue>0,number.doubleValue<=9_007_199_254_740_991,number.doubleValue.rounded()==number.doubleValue,let action=value["action"] as? String,let body=value["body"] as? [String:Any] else{return}
            let id=number.intValue;guard requests[id]==nil else{return}
            requests[id]=Task{ @MainActor in defer{self.requests.removeValue(forKey:id)};do{
                let client=try await self.connection();let result:Any
                if action=="handback"{guard body.isEmpty,let response=try await client.request(String(self.prefix.dropLast("relay/".count))+"close",method:"POST",value:["requestId":"native-page-"+self.viewId]) as? [String:Any],response["viewId"] as? String==self.viewId,let state=response["result"] as? [String:Any] else{throw PortalError("原回交身份不匹配。")};result=state}
                else{let tail=action=="stream-close" ? "close":action;guard ["state","open","read","write","close"].contains(tail) else{throw PortalError("只允许同一原中继画面动作。")};result=try await client.request(self.prefix+tail,method:"POST",value:body)}
                try Task.checkCancellation();self.reply(["id":id,"ok":true,"value":result])
            }catch{if !Task.isCancelled{self.reply(["id":id,"ok":false,"error":error.localizedDescription])}}}
        }
        @MainActor private func reply(_ value:[String:Any]){guard active,let data=try? JSONSerialization.data(withJSONObject:value,options:[.sortedKeys,.withoutEscapingSlashes]) else{return};browser?.evaluateJavaScript("window.kadaDesktopReply("+String(decoding:data,as:UTF8.self)+")",completionHandler:nil)}
        func close(){active=false;opening?.cancel();opening=nil;for task in resources.values{task.cancel()};resources.removeAll();for task in requests.values{task.cancel()};requests.removeAll();let client=self.client;self.client=nil;browser?.configuration.userContentController.removeScriptMessageHandler(forName:"kadaDesktop");browser=nil;Task{await client?.close()}}
    }
    func makeCoordinator()->Coordinator{Coordinator(source:source,pairingId:pairingId,scopeId:scopeId,viewId:viewId)}
    func makeUIView(context:Context)->WKWebView{
        let config=WKWebViewConfiguration();config.websiteDataStore = .nonPersistent();config.defaultWebpagePreferences.allowsContentJavaScript=true;config.preferences.javaScriptCanOpenWindowsAutomatically=false;config.setURLSchemeHandler(context.coordinator,forURLScheme:"kada-desktop");config.userContentController.add(context.coordinator,name:"kadaDesktop")
        let browser=WKWebView(frame:.zero,configuration:config);browser.navigationDelegate=context.coordinator;browser.allowsBackForwardNavigationGestures=false;context.coordinator.browser=browser;browser.load(URLRequest(url:URL(string:"kada-desktop://viewer/index.html")!));return browser
    }
    func updateUIView(_ uiView:WKWebView,context:Context){}
    static func dismantleUIView(_ uiView:WKWebView,coordinator:Coordinator){coordinator.close();uiView.stopLoading();uiView.navigationDelegate=nil}
}
