import SwiftUI
import WebKit
import CryptoKit
import KadaKit

private typealias CloudDesktopRecord=[String:Any]
private func cdText(_ value:CloudDesktopRecord,_ key:String)->String{value[key] as? String ?? ""}
private func cdJSON(_ value:CloudDesktopRecord)throws->String{String(decoding:try JSONSerialization.data(withJSONObject:value,options:[.sortedKeys,.withoutEscapingSlashes]),as:UTF8.self)}
private struct OriginalCloudView:Codable{let command:CloudDesktopCommand;let id:String}
@MainActor final class NativeCloudDesktopModel:ObservableObject{
    let source:PortalClient;let pairingId:String;var hostId:String{source.host.id};var foreground=true
    @Published private(set) var rows:[[String:Any]]=[]
    @Published private(set) var busy=false
    @Published var problem=""
    @Published private(set) var notice=""
    @Published private(set) var pending:CloudDesktopCommand?
    @Published private var original:OriginalCloudView?
    @Published private(set) var url:URL?
    @Published private(set) var relayViewId:String?
    var relayScopeId:String?{original?.command.scopeId}
    private var journalReady=true;private var active=true;private var client:PortalClient?;private var work:Task<Void,Never>?
    private let store=DeviceStore();private let key:String
    init(source:PortalClient,pairingId:String){self.source=source;self.pairingId=pairingId;key="cloud-desktops:\(source.host.id):\(source.host.accountId):\(source.host.deviceId):\(pairingId)";do{let raw=try store.draft(key);if !raw.isEmpty{let value=try JSONDecoder().decode(CloudDesktopCommand.self,from:Data(raw.utf8));try value.validate();pending=value};let saved=try store.draft(key+":active");if !saved.isEmpty{let value=try JSONDecoder().decode(OriginalCloudView.self,from:Data(saved.utf8));try value.command.validate();guard value.command.kind=="open",value.id.range(of:"^[A-Za-z0-9_-]{43}$",options:.regularExpression) != nil else{throw PortalError("原接管身份不可用。")};original=value}}catch{journalReady=false;problem="原云桌面记录不可读，保留记录并停止新接管。"}}
    var canOpen:Bool{active && !busy && journalReady && pending==nil && original==nil}
    var hasOriginal:Bool{original != nil}
    var originalMachine:String{guard let original,let body=try? original.command.body() else{return "原电脑"};return body["machineId"] as? String ?? "原电脑"}
    private func originalClient()throws->PortalClient{guard let client else{throw PortalError("原电脑连接尚不可用。")};return client}
    private func session()async throws->CloudDesktopRecord{let value=try await originalClient().session();guard value["accountId"] as? String==source.host.accountId,value["deviceId"] as? String==source.host.deviceId,value["pairingId"] as? String==pairingId else{throw PortalError("原配对已变化，不向另一电脑改投接管。")};return value}
    func launch(_ action:@escaping @MainActor ()async throws->Void){guard active,!busy else{return};busy=true;problem="";work=Task{do{try await action()}catch is CancellationError{}catch{if active{problem=error.localizedDescription}};if active{busy=false}}}
    func start(){guard client==nil else{return};launch{let fork=await self.source.fork();guard self.active else{await fork.close();return};self.client=fork;try await self.load()}}
    private func load()async throws{let current=try await session();if current["cloudDesktops"] as? Bool != true{if active{rows=[];notice="原宿主尚未配置手机看屏；可进入独立云电脑管理。"};return};guard let values=try await originalClient().request("/remote/api/cloud-desktops") as? [CloudDesktopRecord] else{throw PortalError("原云桌面目录格式不可用。")};try Task.checkCancellation();if active{rows=values}}
    func refresh(){launch{try await self.load()}}
    private func encode<T:Encodable>(_ value:T)throws->String{String(decoding:try JSONEncoder().encode(value),as:UTF8.self)}
    private func record(_ command:CloudDesktopCommand)throws{guard journalReady else{throw PortalError("原接管日志不可用。")};try store.draft(key,text:encode(command));pending=command}
    private func clear(_ command:CloudDesktopCommand)throws{try store.draft(key+":last",text:encode(command));if pending==command{try store.draft(key,text:"");pending=nil}}
    private func remember(_ command:CloudDesktopCommand,_ response:CloudDesktopRecord)throws{guard try command.accepts(response),let result=response["result"] as? CloudDesktopRecord,let id=result["id"] as? String else{throw PortalError("原接管回执身份不匹配。")};let value=OriginalCloudView(command:command,id:id);try store.draft(key+":active",text:encode(value));original=value}
    private func finishView(_ command:CloudDesktopCommand)throws{let fields=try command.body().filter{$0.key=="machineId"||$0.key=="revision"},fingerprint=try cdJSON(fields),digest=SHA256.hash(data:Data(fingerprint.utf8)).map{String(format:"%02x",$0)}.joined();try store.finishRequestID(key+":open:"+command.scopeId+":"+digest,requestId:command.requestId)}
    func open(_ row:CloudDesktopRecord){do{guard canOpen,let revision=row["revision"],let machine=row["machineId"] as? String else{return};let scope=cdText(row,"scopeId"),fields:CloudDesktopRecord=["machineId":machine,"revision":revision],fingerprint=try cdJSON(fields),digest=SHA256.hash(data:Data(fingerprint.utf8)).map{String(format:"%02x",$0)}.joined(),request=try store.requestID(key+":open:"+scope+":"+digest,text:fingerprint);var body=fields;body["requestId"]=request;submit(try CloudDesktopCommand(host:source.host,pairingId:pairingId,scopeId:scope,kind:"open",requestId:request,body:body))}catch{problem=error.localizedDescription}}
    func submit(_ command:CloudDesktopCommand){guard command.kind != "open" || (url==nil && relayViewId==nil) else{return};launch{
        guard self.journalReady,self.pending==nil||self.pending==command,command.belongs(host:self.source.host,session:try await self.session()) else{throw PortalError("先恢复原配对或处理原请求。")};try self.record(command);try Task.checkCancellation()
        guard let response=try await self.originalClient().request(try command.path(),method:"POST",value:try command.body()) as? CloudDesktopRecord,try command.accepts(response),let result=response["result"] as? CloudDesktopRecord else{throw PortalError("原桌面响应没有匹配的回执，保留请求。")}
        if command.kind=="close"{guard result["held"] as? Bool==false else{throw PortalError("原画面已停，交回未确认。")};if let original=self.original,original.id==command.viewId{try self.finishView(original.command)};try self.store.draft(self.key+":active",text:"");self.original=nil;self.url=nil;self.relayViewId=nil;try self.clear(command);self.notice="原接管已结束，没有启动、替换或删除云电脑。"}
        else{try self.remember(command,response);if self.source.relayFirst,result["held"] as? Bool==true,result["canView"] as? Bool==true{guard self.active else{return};self.url=nil;self.relayViewId=self.original?.id;try self.clear(command);self.notice="原画面使用已选加密中继；完成后明确关闭并交回。"}else if let value=response["url"] as? String{let target=try CloudDesktopCommand.viewer(host:self.source.host,value:value);guard self.active else{return};self.url=target;try self.clear(command);self.notice="已接原画面，完成后明确关闭并交回。"}else if result["held"] as? Bool==false{try self.finishView(command);try self.store.draft(self.key+":active",text:"");self.original=nil;try self.clear(command);self.notice="原画面未保持接管，请核对原宿主状态。"}else{self.notice="原控制仍由本次接管持有；续办原请求领取画面，或明确回交。"}}
    }}
    func readReceipt(){guard let command=pending else{return};if command.kind=="close"{submit(command);return};launch{guard command.belongs(host:self.source.host,session:try await self.session()),let response=try await self.originalClient().request(command.receiptPath,method:"POST",value:try command.body()) as? CloudDesktopRecord else{throw PortalError("只能查询原接管配对的记录。")};if response["result"] is NSNull{self.notice="原记录暂不可读；可能已经接管，保留同一命令。重启后需在原宿主核对。"}else{try self.remember(command,response);self.notice="已读到原接管，续办原请求领取一次性画面，或明确回交。"}}}
    private func closeCommand(_ view:OriginalCloudView)throws->CloudDesktopCommand{guard view.command.computerId==source.host.id,view.command.accountId==source.host.accountId,view.command.deviceId==source.host.deviceId,view.command.pairingId==pairingId else{throw PortalError("只回交同一原电脑与配对的接管。")};let request="return-"+view.id;return try CloudDesktopCommand(host:source.host,pairingId:view.command.pairingId,scopeId:view.command.scopeId,kind:"close",requestId:request,body:["requestId":request],viewId:view.id)}
    func reopen(){guard url==nil,relayViewId==nil,!busy,pending==nil,let original else{return};submit(original.command)}
    func handBack(){guard !busy,journalReady,let original else{return};do{url=nil;relayViewId=nil;if let pending{try clear(pending)};submit(try closeCommand(original))}catch{problem=error.localizedDescription}}
    func stopWaiting(){guard !busy,let pending else{return};do{try clear(pending);notice="仅结束本机等待；原命令与未知效果保留，没有自动回交。"}catch{problem=error.localizedDescription}}
    func stop(){active=false;work?.cancel();url=nil;relayViewId=nil;let connection=client;client=nil;let saved=original,waiting=pending
        guard let connection else{return}
        Task{do{let session=try await connection.session();var target=saved
            if target==nil,let waiting,waiting.kind=="open",waiting.belongs(host:self.source.host,session:session),let receipt=try await connection.request(waiting.receiptPath,method:"POST",value:try waiting.body()) as? CloudDesktopRecord,try waiting.accepts(receipt),let id=(receipt["result"] as? CloudDesktopRecord)?["id"] as? String{target=OriginalCloudView(command:waiting,id:id)}
            if let target{let command=try self.closeCommand(target);try self.record(command);if command.belongs(host:self.source.host,session:session),let response=try await connection.request(try command.path(),method:"POST",value:try command.body()) as? CloudDesktopRecord,try command.accepts(response),(response["result"] as? CloudDesktopRecord)?["held"] as? Bool==false{try self.finishView(target.command);try self.store.draft(self.key+":active",text:"");try self.clear(command)}}
        }catch{/* Original encrypted command remains when cleanup cannot be confirmed. */};await connection.close()}
    }
}
struct NativeCloudDesktopsView:View{
    @ObservedObject var model:NativeCloudDesktopModel
    @Environment(\.dismiss) private var dismiss
    @State private var selection:CloudDesktopRecord?
    @State private var management=false
    @State private var system=false
    var body:some View{NavigationStack{VStack(spacing:8){
        if !model.problem.isEmpty{Text(model.problem).foregroundStyle(.red).padding(.horizontal)};if !model.notice.isEmpty{Text(model.notice).font(.caption).padding(.horizontal)}
        if let command=model.pending{VStack(alignment:.leading){Text("原接管结果待确认 · "+command.kind);Text(command.requestId).font(.caption);HStack{Button(command.kind=="close" ? "继续原回交":"读取原记录"){model.readReceipt()};Button("续办原请求"){model.submit(command)}};Button("仅结束本机等待"){model.stopWaiting()}}.padding().disabled(model.busy)}
        if model.hasOriginal{HStack{Text(model.originalMachine);Spacer();Button("重开原画面"){model.reopen()}.disabled(model.url != nil||model.relayViewId != nil||model.busy||model.pending != nil);Button("关闭并交回"){model.handBack()}.disabled(model.busy)}.padding(.horizontal)}
        if let viewId=model.relayViewId,let scopeId=model.relayScopeId{NativeCloudRelayView(source:model.source,pairingId:model.pairingId,scopeId:scopeId,viewId:viewId).id(viewId).frame(maxWidth:.infinity,maxHeight:.infinity)}
        else if let url=model.url{CloudDesktopWebView(url:url).id(url).frame(maxWidth:.infinity,maxHeight:.infinity)}
        else{List{Section{Text(model.source.relayFirst ? "原画面、键鼠和剪贴板复用已选加密中继；不会启动云电脑或增加文件、终端权限。":"原画面使用原 HTTPS/WebSocket；选择电脑时可使用加密中继方式。不会启动云电脑或增加文件、终端权限。").font(.caption)};ForEach(Array(model.rows.enumerated()),id:\.offset){_,row in VStack(alignment:.leading){Text(cdText(row,"provider")+" · "+cdText(row,"machineId"));Text("固定修订 \((row["revision"] as? Int) ?? 0) · "+cdText(row,"mode")).font(.caption);Button("接管此原电脑"){selection=row}.disabled(!model.canOpen||row["available"] as? Bool != true)}};if model.rows.isEmpty{Text("此原配对尚无单独授予的准确云桌面控制权限。")}}}
        if model.busy{ProgressView()}
    }.navigationTitle("云桌面接管").toolbar{ToolbarItem(placement:.cancellationAction){Button("原电脑"){dismiss()}};ToolbarItem(placement:.primaryAction){Button("刷新"){model.refresh()}.disabled(model.busy)};ToolbarItem(placement:.secondaryAction){Button("云电脑管理"){management=true}.disabled(model.busy||model.pending != nil||model.hasOriginal)};ToolbarItem(placement:.secondaryAction){Button("本机应用接管"){system=true}.disabled(model.busy||model.pending != nil||model.hasOriginal)}}.sheet(isPresented:$management){NativeCloudManagement(source:model.source,pairingId:model.pairingId,onClose:{management=false})}.sheet(isPresented:$system){NativeSystemDesktops(source:model.source,pairingId:model.pairingId,onClose:{system=false})}.onAppear{model.start()}.alert("接管原云电脑",isPresented:Binding(get:{selection != nil},set:{if !$0{selection=nil}})){Button("确认接管"){if let selected=selection{selection=nil;model.open(selected)}};Button("返回",role:.cancel){selection=nil}}message:{Text((selection.map{cdText($0,"provider")+" / "+cdText($0,"machineId")} ?? "原电脑")+"。将暂停原电脑助手输入并打开现有画面；完成后关闭并交回。")}}
}
private struct CloudDesktopWebView:UIViewRepresentable{
    let url:URL
    final class Coordinator:NSObject,WKNavigationDelegate{var loaded:String?;let origin:URL;init(_ origin:URL){self.origin=origin;super.init()};func webView(_ webView:WKWebView,decidePolicyFor action:WKNavigationAction,decisionHandler:@escaping(WKNavigationActionPolicy)->Void){guard let target=action.request.url,target.scheme=="https",target.host?.lowercased()==origin.host?.lowercased(),(target.port ?? 443)==(origin.port ?? 443),target.user==nil,target.password==nil,(target.path=="/remote/cloud-desktop/viewer"||target.path.hasPrefix("/remote/cloud-desktop/viewer/")) else{decisionHandler(.cancel);return};decisionHandler(.allow)}}
    func makeCoordinator()->Coordinator{Coordinator(url)}
    func makeUIView(context:Context)->WKWebView{let config=WKWebViewConfiguration();config.websiteDataStore = .nonPersistent();config.defaultWebpagePreferences.allowsContentJavaScript=true;config.preferences.javaScriptCanOpenWindowsAutomatically=false;let web=WKWebView(frame:.zero,configuration:config);web.navigationDelegate=context.coordinator;web.allowsBackForwardNavigationGestures=false;return web}
    func updateUIView(_ web:WKWebView,context:Context){if context.coordinator.loaded != url.absoluteString{context.coordinator.loaded=url.absoluteString;web.load(URLRequest(url:url))}}
    static func dismantleUIView(_ web:WKWebView,coordinator:Coordinator){web.stopLoading();web.navigationDelegate=nil;web.loadHTMLString("",baseURL:nil)}
}
