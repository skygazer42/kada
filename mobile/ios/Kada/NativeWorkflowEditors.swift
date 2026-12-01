import SwiftUI
import WebKit
import CoreFoundation
import KadaKit

// Shared Suparagent-derived canvas using the existing native isolated page, paired transport and protected journal.
// Fixed sources/licenses: third_party/Suparagent/NATIVE-WORKFLOW-EDITOR-SOURCES.json.
private typealias WorkflowRecord=[String:Any]
private func canvasText(_ row:WorkflowRecord,_ key:String)->String{row[key] as? String ?? ""}
private func canvasKey(_ source:PortalClient,_ pairing:String)->String{"workflow-editors:\(source.host.id):\(source.host.accountId):\(source.host.deviceId):\(pairing)"}
private struct WorkflowEditorTarget:Identifiable{let roomId:String;let grantId:String;var id:String{roomId+":"+grantId}}
private struct WorkflowSaveIntent:Codable,Equatable{
    let computerId:String;let accountId:String;let deviceId:String;let pairingId:String;let roomId:String;let grantId:String;let payload:Data;let version:Int
    init(source:PortalClient,pairing:String,room:String,grant:String,body:WorkflowRecord)throws{computerId=source.host.id;accountId=source.host.accountId;deviceId=source.host.deviceId;pairingId=pairing;roomId=room;grantId=grant;payload=try JSONSerialization.data(withJSONObject:body,options:[.sortedKeys,.withoutEscapingSlashes]);version=1;try validate()}
    func body()throws->WorkflowRecord{guard let row=try JSONSerialization.jsonObject(with:payload) as? WorkflowRecord else{throw PortalError("原流程保存命令不可读。")};return row}
    func validate()throws{let row=try body();guard version==1,TeamSettingsCommand.uuid(roomId),TeamSettingsCommand.uuid(grantId),pairingId.range(of:"^[a-f0-9]{64}$",options:.regularExpression) != nil,payload.count<=1024*1024,canvasText(row,"requestId").range(of:"^[A-Za-z0-9_-]{1,100}$",options:.regularExpression) != nil,canvasText(row,"id").range(of:"^[a-z][a-z0-9-]{0,47}$",options:.regularExpression) != nil,let revision=row["revision"] as? NSNumber,CFGetTypeID(revision) != CFBooleanGetTypeID(),revision.doubleValue>=0,revision.doubleValue.rounded()==revision.doubleValue,TeamSettingsCommand.positive(row["room_revision"]) != nil else{throw PortalError("原流程保存身份、修订或字段不可用。")}}
    func belongs(_ source:PortalClient,_ pairing:String)->Bool{computerId==source.host.id&&accountId==source.host.accountId&&deviceId==source.host.deviceId&&pairingId==pairing}
    func accepted(_ row:WorkflowRecord)throws->Bool{let input=try body();return canvasText(row,"roomId")==roomId&&canvasText(row,"grantId")==grantId&&canvasText(row,"requestId")==canvasText(input,"requestId")&&canvasText(row,"id")==canvasText(input,"id")&&TeamSettingsCommand.positive(row["revision"])==(input["revision"] as? Int ?? -2)+1}
    func receipt(_ row:WorkflowRecord)throws->Bool{guard let result=row["result"] as? WorkflowRecord,result["recorded"] as? Bool==true else{return false};let input=try body();return canvasText(row,"roomId")==roomId&&canvasText(row,"grantId")==grantId&&canvasText(row,"requestId")==canvasText(input,"requestId")&&canvasText(result,"id")==canvasText(input,"id")&&TeamSettingsCommand.positive(result["revision"])==(input["revision"] as? Int ?? -2)+1}
}
@MainActor private final class WorkflowEditorsModel:ObservableObject{
    let source:PortalClient;let pairing:String
    @Published var rows:[WorkflowRecord]=[];@Published var pending:WorkflowSaveIntent?;@Published var target:WorkflowEditorTarget?;@Published var busy=false;@Published var problem=""
    @Published var runnerAvailable=false
    private let store=DeviceStore();private var client:PortalClient?;private var work:Task<Void,Never>?;private var active=true
    init(source:PortalClient,pairing:String){self.source=source;self.pairing=pairing}
    func refresh(){guard active,!busy else{return};busy=true;work=Task{do{let current:PortalClient;if let client{current=client}else{current=await source.fork();guard active else{await current.close();return};client=current};let session=try await current.session();runnerAvailable=session["workflowRunners"] as? Bool==true;guard session["pairingId"] as? String==pairing,session["accountId"] as? String==source.host.accountId,session["deviceId"] as? String==source.host.deviceId else{throw PortalError("原流程配对身份已变化。")};let raw=try store.draft(canvasKey(source,pairing));let saved=raw.isEmpty ? nil:try JSONDecoder().decode(WorkflowSaveIntent.self,from:Data(raw.utf8));if let saved{try saved.validate();guard saved.belongs(source,pairing) else{throw PortalError("原流程待续记录属于其他身份，保留原记录。")}};guard let values=try await current.request("/remote/api/workflow-editors") as? [WorkflowRecord] else{throw PortalError("原流程目录不可用。")};guard active else{return};pending=saved;rows=values;problem=""}catch is CancellationError{}catch{if active{problem=error.localizedDescription}};if active{busy=false}}}
    func stop(){active=false;work?.cancel();let original=client;client=nil;Task{await original?.close()}}
}
struct NativeWorkflowEditorsView:View{
    @StateObject private var model:WorkflowEditorsModel
    @Environment(\.dismiss) private var dismiss
    @State private var running=false
    init(source:PortalClient,pairingId:String){_model=StateObject(wrappedValue:WorkflowEditorsModel(source:source,pairing:pairingId))}
    var body:some View{NavigationStack{VStack{
        if !running && !model.problem.isEmpty{Text(model.problem).foregroundStyle(.red).padding(.horizontal)}
        if running{NativeWorkflowRunnersView(source:model.source,pairingId:model.pairing){running=false}}
        else if let target=model.target{NativeWorkflowCanvas(source:model.source,pairing:model.pairing,roomId:target.roomId,grantId:target.grantId)}
        else{List{if let pending=model.pending{Section("原保存结果待确认"){Button("接回原保存："+((try? pending.body()["id"] as? String) ?? "")){model.target = .init(roomId:pending.roomId,grantId:pending.grantId)}}};ForEach(Array(model.rows.enumerated()),id:\.offset){_,row in Button(canvasText(row,"title")){model.target = .init(roomId:canvasText(row,"roomId"),grantId:canvasText(row,"grantId"))}.disabled(model.busy||row["available"] as? Bool != true||model.pending != nil&&(model.pending?.roomId != canvasText(row,"roomId")||model.pending?.grantId != canvasText(row,"grantId")))};if model.rows.isEmpty{Text("当前没有获授权的流程编辑器，请在原电脑分享团队的流程编辑范围。")}}}
        if model.busy{ProgressView()}
    }.navigationTitle(running ? "执行流程":"流程画布").toolbar{ToolbarItem(placement:.cancellationAction){Button(model.target==nil ? "共享工作":"流程目录"){if model.target==nil{dismiss()}else{model.target=nil;model.refresh()}}};ToolbarItemGroup(placement:.primaryAction){if model.runnerAvailable && model.target==nil && !running{Button("执行流程"){running=true}.disabled(model.busy)};Button("刷新"){model.refresh()}.disabled(model.busy||model.target != nil||running)}}.onAppear{model.refresh()}.onDisappear{model.stop()}}}
}
private struct NativeWorkflowCanvas:UIViewRepresentable{
    let source:PortalClient;let pairing:String;let roomId:String;let grantId:String
    @MainActor final class Coordinator:NSObject,WKURLSchemeHandler,WKScriptMessageHandler,WKNavigationDelegate{
        let source:PortalClient;let pairing:String;let roomId:String;let grantId:String;let secret=UUID().uuidString.replacingOccurrences(of:"-",with:"")+UUID().uuidString.replacingOccurrences(of:"-",with:"")
        private let store=DeviceStore();private var client:PortalClient?;private var opening:Task<PortalClient,Error>?;private var active=true;private var saving=false
        private var requests:[Int:Task<Void,Never>]=[:];private var pages:[ObjectIdentifier:Task<Void,Never>]=[:];weak var browser:WKWebView?
        init(source:PortalClient,pairing:String,roomId:String,grantId:String){self.source=source;self.pairing=pairing;self.roomId=roomId;self.grantId=grantId;super.init()}
        private var key:String{canvasKey(source,pairing)}
        private var path:String{"/remote/api/workflow-editors/\(roomId)/\(grantId)"}
        private func connection()async throws->PortalClient{guard active,TeamSettingsCommand.uuid(roomId),TeamSettingsCommand.uuid(grantId) else{throw PortalError("原流程画布已关闭或身份不可用。")};if let client{return client};if let opening{return try await opening.value};let work=Task{ @MainActor in let fork=await self.source.fork();do{let session=try await fork.session();guard self.active,session["accountId"] as? String==self.source.host.accountId,session["deviceId"] as? String==self.source.host.deviceId,session["pairingId"] as? String==self.pairing,session["workflowEditors"] as? Bool==true else{throw PortalError("原流程配对身份或入口已变化。")};return fork}catch{await fork.close();throw error}};opening=work;do{let current=try await work.value;guard active else{await current.close();throw PortalError("原流程画布已关闭。")};client=current;opening=nil;return current}catch{opening=nil;throw error}}
        private func pending()throws->WorkflowSaveIntent?{let raw=try store.draft(key);if raw.isEmpty{return nil};let value=try JSONDecoder().decode(WorkflowSaveIntent.self,from:Data(raw.utf8));try value.validate();guard value.belongs(source,pairing) else{throw PortalError("原流程保存记录属于其他身份，保留原记录。")};return value}
        private func original()throws->WorkflowSaveIntent{guard let value=try pending(),value.roomId==roomId,value.grantId==grantId else{throw PortalError("先从原保存入口接回，不替换团队或授权。")};return value}
        private func clear(_ value:WorkflowSaveIntent)throws{guard try pending()==value else{throw PortalError("原流程保存记录已变化。")};try store.draft(key+":last",text:String(decoding:JSONEncoder().encode(value),as:UTF8.self));try store.draft(key,text:"")}
        private func remote(_ action:String,_ body:WorkflowRecord=[:])async throws->Any{try await connection().request(path,method:"POST",value:["action":action,"body":body])}
        private func receipt(_ value:WorkflowSaveIntent)async throws->WorkflowRecord{guard let response=try await remote("receipt",["requestId":canvasText(try value.body(),"requestId")]) as? WorkflowRecord else{throw PortalError("原流程回执格式不可用。")};return response}
        private func save(_ value:WorkflowSaveIntent)async throws->WorkflowRecord{guard !saving else{throw PortalError("原保存仍在处理。")};saving=true;defer{saving=false};_=try await connection();if let prior=try pending(){guard prior==value else{throw PortalError("先处理原保存，不替换请求。")}};try store.draft(key,text:String(decoding:JSONEncoder().encode(value),as:UTF8.self));try Task.checkCancellation()
            do{guard let response=try await remote("save",value.body()) as? WorkflowRecord,try value.accepted(response) else{throw PortalError("原保存响应未匹配原定义修订，保留请求。")};if active{try clear(value)};return response}
            catch let error as PortalError{if let status=error.status,(400..<500).contains(status),![408,429].contains(status){let observed=try await receipt(value);if try value.receipt(observed){if active{try clear(value)};let input=try value.body();return ["id":canvasText(input,"id"),"revision":(input["revision"] as? Int ?? -2)+1]}else if observed["result"] is NSNull{if active{try clear(value)};throw error}};throw error}
        }
        private func allowed(_ url:URL)->Bool{url.scheme=="kada-workflows"&&url.host=="editor"&&url.path=="/index.html"&&url.user==nil&&url.password==nil&&url.port==nil&&url.query==nil&&url.fragment==nil}
        func webView(_ webView:WKWebView,start task:WKURLSchemeTask){let id=ObjectIdentifier(task);guard active,let url=task.request.url,allowed(url),task.request.httpMethod=="GET" else{task.didFailWithError(PortalError("只允许原流程画布页面。"));return};pages[id]=Task{ @MainActor in defer{self.pages.removeValue(forKey:id)};do{let reply=try await self.connection().bytes("/remote/api/workflow-editor-page");try Task.checkCancellation();guard self.active,self.pages[id] != nil,reply.status==200,reply.data.count<=1024*1024 else{throw PortalError("原流程画布页面不可用。")};let data=Data(String(decoding:reply.data,as:UTF8.self).replacingOccurrences(of:"__KADA_WORKFLOW_SECRET__",with:self.secret).utf8);let response=HTTPURLResponse(url:url,statusCode:200,httpVersion:"HTTP/1.1",headerFields:["Content-Type":"text/html; charset=utf-8","Cache-Control":"no-store","X-Content-Type-Options":"nosniff"])!;task.didReceive(response);task.didReceive(data);task.didFinish()}catch{if self.active,self.pages[id] != nil,!Task.isCancelled{task.didFailWithError(error)}}}}
        func webView(_ webView:WKWebView,stop task:WKURLSchemeTask){pages.removeValue(forKey:ObjectIdentifier(task))?.cancel()}
        func webView(_ webView:WKWebView,decidePolicyFor action:WKNavigationAction,decisionHandler:@escaping(WKNavigationActionPolicy)->Void){decisionHandler(action.request.url.map(allowed)==true ? .allow:.cancel)}
        func userContentController(_ userContentController:WKUserContentController,didReceive message:WKScriptMessage){guard active,message.frameInfo.isMainFrame,message.frameInfo.request.url.map(allowed)==true,let raw=message.body as? String,raw.utf8.count<=1024*1024,requests.count<4,let value=try? JSONSerialization.jsonObject(with:Data(raw.utf8)) as? WorkflowRecord,Set(value.keys)==["id","secret","action","body"],value["secret"] as? String==secret,let number=value["id"] as? NSNumber,CFGetTypeID(number) != CFBooleanGetTypeID(),number.doubleValue>0,number.doubleValue<=9_007_199_254_740_991,number.doubleValue.rounded()==number.doubleValue,let action=value["action"] as? String,let body=value["body"] as? WorkflowRecord else{return};let id=number.intValue;guard requests[id]==nil else{return};requests[id]=Task{ @MainActor in defer{self.requests.removeValue(forKey:id)};do{let result:Any
            switch action{
            case "context":guard body.isEmpty else{throw PortalError("原画布上下文不接收额外输入。")};result=["roomId":self.roomId,"grantId":self.grantId]
            case "pending":guard body.isEmpty else{throw PortalError("保留原待续命令。")};if let pending=try self.pending(){guard pending.roomId==self.roomId,pending.grantId==self.grantId else{throw PortalError("先接回原保存入口。")};result=["roomId":pending.roomId,"grantId":pending.grantId,"body":try pending.body()]}else{result=NSNull()}
            case "save":result=try await self.save(WorkflowSaveIntent(source:self.source,pairing:self.pairing,room:self.roomId,grant:self.grantId,body:body))
            case "resume":guard body.isEmpty else{throw PortalError("保留原保存字段。")};result=try await self.save(self.original())
            case "receipt":guard body.isEmpty,!self.saving else{throw PortalError("原保存仍在处理。")};let pending=try self.original(),observed=try await self.receipt(pending);if try pending.receipt(observed),self.active{try self.clear(pending)};result=observed
            case "dismiss":guard body.isEmpty,!self.saving else{throw PortalError("原保存仍在处理。")};try self.clear(self.original());result=["localOnly":true]
            case "state","models","media","definition":result=try await self.remote(action,body)
            default:throw PortalError("未开放这个流程动作。")
            }
            try Task.checkCancellation();self.reply(["id":id,"ok":true,"value":result])
        }catch{if !Task.isCancelled{var response:WorkflowRecord=["id":id,"ok":false,"error":error.localizedDescription];if let status=(error as? PortalError)?.status{response["status"]=status};self.reply(response)}}}}
        private func reply(_ value:WorkflowRecord){guard active,let data=try? JSONSerialization.data(withJSONObject:value,options:[.sortedKeys,.withoutEscapingSlashes]) else{return};browser?.evaluateJavaScript("window.kadaWorkflowReply("+String(decoding:data,as:UTF8.self)+")",completionHandler:nil)}
        func close(){active=false;opening?.cancel();opening=nil;pages.values.forEach{$0.cancel()};pages.removeAll();requests.values.forEach{$0.cancel()};requests.removeAll();browser?.configuration.userContentController.removeScriptMessageHandler(forName:"kadaWorkflow");browser=nil;let client=self.client;self.client=nil;Task{await client?.close()}}
    }
    func makeCoordinator()->Coordinator{Coordinator(source:source,pairing:pairing,roomId:roomId,grantId:grantId)}
    func makeUIView(context:Context)->WKWebView{let config=WKWebViewConfiguration();config.websiteDataStore = .nonPersistent();config.defaultWebpagePreferences.allowsContentJavaScript=true;config.preferences.javaScriptCanOpenWindowsAutomatically=false;config.setURLSchemeHandler(context.coordinator,forURLScheme:"kada-workflows");config.userContentController.add(context.coordinator,name:"kadaWorkflow");let browser=WKWebView(frame:.zero,configuration:config);browser.navigationDelegate=context.coordinator;context.coordinator.browser=browser;browser.load(URLRequest(url:URL(string:"kada-workflows://editor/index.html")!));return browser}
    func updateUIView(_ uiView:WKWebView,context:Context){}
    static func dismantleUIView(_ uiView:WKWebView,coordinator:Coordinator){coordinator.close();uiView.stopLoading();uiView.navigationDelegate=nil}
}
