import SwiftUI
import CryptoKit
import KadaKit

// Reuse original Boat lifecycle/background/file execution and Codync's paired client/secure journal.
// Source/license: third_party/OpenMausBot/NATIVE-CLOUD-MANAGEMENT-SOURCES.json.
// shortcut: files transfer through original project paths; add native file picking for direct phone transfers.
typealias CloudManagementRecord=[String:Any]
private func cmText(_ value:CloudManagementRecord,_ key:String)->String{value[key] as? String ?? ""}
private func cmJSON(_ value:Any)throws->String{String(decoding:try JSONSerialization.data(withJSONObject:value,options:[.sortedKeys,.withoutEscapingSlashes,.prettyPrinted]),as:UTF8.self)}
private func cmHash(_ value:String)->String{SHA256.hash(data:Data(value.utf8)).map{String(format:"%02x",$0)}.joined()}
@MainActor final class NativeCloudManagementModel:ObservableObject{
    let source:PortalClient
    let pairingId:String
    @Published private(set) var rows:[CloudManagementRecord]=[]
    @Published private(set) var selected:String?
    @Published private(set) var state:CloudManagementRecord=[:]
    @Published private(set) var preview:CloudManagementRecord?
    @Published private(set) var pending:CloudManagementCommand?
    @Published private(set) var result:CloudManagementRecord?
    @Published private(set) var busy=false
    @Published var problem=""
    @Published private(set) var notice=""
    private let store=DeviceStore()
    private let key:String
    private var client:PortalClient?
    private var active=true
    private var ready=true
    private var work:Task<Void,Never>?
    init(source:PortalClient,pairingId:String){
        self.source=source;self.pairingId=pairingId;key="cloud-management:\(source.host.id):\(source.host.accountId):\(source.host.deviceId):\(pairingId)"
        do{let raw=try store.draft(key);if !raw.isEmpty{let command=try JSONDecoder().decode(CloudManagementCommand.self,from:Data(raw.utf8));try command.validate();pending=command;selected=command.scopeId}}
        catch{ready=false;problem="原云电脑管理记录不可读，保留记录并停止新操作。"}
    }
    var editable:Bool{active&&ready && !busy&&pending==nil}
    var capabilities:[String]{state["capabilities"] as? [String] ?? []}
    private func original()throws->PortalClient{guard let client else{throw PortalError("原电脑连接尚不可用。")};return client}
    private func session()async throws->CloudManagementRecord{let value=try await original().session();guard value["accountId"] as? String==source.host.accountId,value["deviceId"] as? String==source.host.deviceId,value["pairingId"] as? String==pairingId else{throw PortalError("原电脑或配对变化，不能改投管理操作。")};return value}
    func launch(_ action:@escaping @MainActor ()async throws->Void){guard active,!busy else{return};busy=true;problem="";work=Task{do{try await action()}catch is CancellationError{}catch{if active{problem=error.localizedDescription}};if active{busy=false}}}
    func start(){guard client==nil else{return};launch{let fork=await self.source.fork();guard self.active else{await fork.close();return};self.client=fork;try await self.load()}}
    private func load()async throws{
        _=try await session();guard let values=try await original().request("/remote/api/cloud-management") as? [CloudManagementRecord] else{throw PortalError("原管理授权目录不可读。")};try Task.checkCancellation();guard active else{return};rows=values
        if let selected,values.contains(where:{cmText($0,"scopeId")==selected}){try await loadState(selected)}else{state=[:]}
    }
    private func loadState(_ scope:String)async throws{guard let value=try await original().request("/remote/api/cloud-management/"+scope+"/state") as? CloudManagementRecord,cmText(value,"scopeId")==scope else{throw PortalError("原管理状态没有匹配准确授权。")};try Task.checkCancellation();if active&&selected==scope{state=value}}
    func refresh(){guard preview==nil else{return};launch{try await self.load()}}
    func choose(_ scope:String){guard editable,scope.range(of:"^[a-f0-9]{64}$",options:.regularExpression) != nil else{return};selected=scope;state=[:];preview=nil;result=nil;launch{_=try await self.session();try await self.loadState(scope)}}
    func directory(){guard editable else{return};selected=nil;state=[:];preview=nil;result=nil}
    func discardPreview(){guard !busy else{return};preview=nil}
    func prepare(_ input:CloudManagementRecord){guard editable,let selected else{return};launch{
        _=try await self.session();guard let value=try await self.original().request("/remote/api/cloud-management/"+selected+"/preview",method:"POST",value:input) as? CloudManagementRecord,cmText(value,"scopeId")==selected,cmText(value,"kind")==cmText(input,"kind"),let accepted=value["input"] as? CloudManagementRecord,try cmJSON(accepted)==cmJSON(input),let revision=value["revision"] as? NSNumber,revision.doubleValue>0,let digest=value["previewDigest"] as? String,digest.range(of:"^[a-f0-9]{64}$",options:.regularExpression) != nil else{throw PortalError("原预览目标或内容不匹配。")}
        try Task.checkCancellation();if self.active&&self.selected==selected{self.preview=value}
    }}
    private func intent(_ command:CloudManagementCommand)throws->String{var body=try command.body();body.removeValue(forKey:"requestId");return key+":intent:"+command.scopeId+":"+cmHash(try cmJSON(body))}
    func confirm(){guard editable,let preview,let scope=selected,cmText(preview,"scopeId")==scope else{return};do{
        let fields:CloudManagementRecord=["revision":preview["revision"] ?? NSNull(),"previewDigest":preview["previewDigest"] ?? NSNull(),"input":preview["input"] ?? NSNull()],text=try cmJSON(fields),slot=key+":intent:"+scope+":"+cmHash(text),request=try store.requestID(slot,text:text);var body=fields;body["requestId"]=request
        submit(try CloudManagementCommand(host:source.host,pairingId:pairingId,scopeId:scope,requestId:request,body:body,preview:preview))
    }catch{problem=error.localizedDescription}}
    private func record(_ command:CloudManagementCommand)throws{try store.draft(key,text:String(decoding:JSONEncoder().encode(command),as:UTF8.self));pending=command}
    private func clear(_ command:CloudManagementCommand)throws{try store.draft(key+":last",text:String(decoding:JSONEncoder().encode(command),as:UTF8.self));try store.finishRequestID(intent(command),requestId:command.requestId);try store.draft(key,text:"");pending=nil;preview=nil}
    private func accept(_ command:CloudManagementCommand,_ response:CloudManagementRecord)throws{
        guard command.accepts(response,allowMissing:true) else{throw PortalError("原管理回执身份不匹配，保留原命令。")}
        guard let value=response["result"] as? CloudManagementRecord else{notice="尚无原记录，保留同一命令；不能从当前机器状态推断成功。";return}
        result=value;let status=cmText(value,"status")
        if ["complete","finished","refused","lost"].contains(status){try clear(command);notice="原操作状态："+status}
        else{notice="原操作状态："+status+"；保留原请求，读取原记录或工作状态。";if status=="unknown",["create","start","stop","delete"].contains(command.kind){notice += " 生命周期未知结果需原宿主恢复页对账。"}}
    }
    func submit(_ command:CloudManagementCommand){launch{
        guard self.ready,self.pending==nil||self.pending==command,command.belongs(host:self.source.host,session:try await self.session()) else{throw PortalError("先处理原管理请求或恢复原配对。")};try command.validate();try self.record(command);try Task.checkCancellation()
        let response:CloudManagementRecord
        do{guard let value=try await self.original().request(command.path,method:"POST",value:try command.body()) as? CloudManagementRecord else{throw PortalError("原管理结果未确认，保留请求。")};response=value}
        catch let error as PortalError{
            if let status=error.status,(400..<500).contains(status),![408,429].contains(status),let receipt=try await self.original().request(command.receiptPath,method:"POST",value:try command.body()) as? CloudManagementRecord,command.accepts(receipt,allowMissing:true){
                if receipt["result"] is NSNull{try self.clear(command);self.notice="原请求已明确拒绝，原宿主确认没有受理记录；请重新预览。"}
                else{try self.accept(command,receipt);return}
            }
            throw error
        }
        try Task.checkCancellation();guard self.active else{return};try self.accept(command,response);if self.pending==nil{try await self.load()}
    }}
    func readReceipt(){guard let command=pending else{return};launch{
        guard command.belongs(host:self.source.host,session:try await self.session()),let response=try await self.original().request(command.receiptPath,method:"POST",value:try command.body()) as? CloudManagementRecord else{throw PortalError("只能查询原配对的管理回执。")};try Task.checkCancellation();if self.active{try self.accept(command,response);if self.pending==nil{try await self.load()}}
    }}
    func readWork(){guard let command=pending,command.kind=="exec",let result,let id=result["id"] as? String,id.range(of:"^[a-f0-9]{64}$",options:.regularExpression) != nil else{return};launch{
        guard command.belongs(host:self.source.host,session:try await self.session()),let response=try await self.original().request("/remote/api/cloud-management/"+command.scopeId+"/work/"+id+"/status",method:"POST",value:[:]) as? CloudManagementRecord,cmText(response,"scopeId")==command.scopeId,cmText(response,"id")==id,let result=response["result"] as? CloudManagementRecord,cmText(result,"id")==id else{throw PortalError("原云端工作状态不匹配。")}
        try Task.checkCancellation();if self.active{try self.accept(command,["scopeId":command.scopeId,"kind":command.kind,"requestId":command.requestId,"result":result]);if self.pending==nil{try await self.load()}}
    }}
    func stop(){active=false;work?.cancel();let saved=client;client=nil;Task{await saved?.close()}}
}

struct NativeCloudManagement:View{
    @StateObject private var model:NativeCloudManagementModel
    let onClose:()->Void
    init(source:PortalClient,pairingId:String,onClose:@escaping()->Void){_model=StateObject(wrappedValue:NativeCloudManagementModel(source:source,pairingId:pairingId));self.onClose=onClose}
    var body:some View{NativeCloudManagementView(model:model,onClose:onClose).onAppear{model.start()}.onDisappear{model.stop()}}
}
private struct NativeCloudManagementView:View{
    @ObservedObject var model:NativeCloudManagementModel
    let onClose:()->Void
    @State private var kind="create"
    @State private var ttl="3600"
    @State private var command=""
    @State private var local=""
    @State private var remote="/home/user/"
    @State private var continuation:CloudManagementCommand?
    private let labels=["create":"创建云电脑","start":"启动原电脑","stop":"停止原电脑","delete":"删除原电脑及文件","exec":"后台命令","copy_to_computer":"项目文件 → 云电脑","copy_from_computer":"云电脑 → 项目文件"]
    private var kinds:[String]{var values:[String]=[];if model.capabilities.contains("lifecycle"){values += ["create","start","stop","delete"]};if model.capabilities.contains("terminal"){values.append("exec")};if model.capabilities.contains("files"){values += ["copy_to_computer","copy_from_computer"]};return values}
    private func input()->CloudManagementRecord{var value:CloudManagementRecord=["kind":kind];if kind=="create"{value["ttlSeconds"]=Int(ttl) ?? 0};if kind=="exec"{value["command"]=command;value["background"]=true};if kind=="copy_to_computer"{value["from"]=local;value["path"]=remote};if kind=="copy_from_computer"{value["to"]=local;value["path"]=remote};return value}
    var body:some View{NavigationStack{List{
        if !model.problem.isEmpty{Section{Text(model.problem).foregroundStyle(.red)}}
        if !model.notice.isEmpty{Section{Text(model.notice).font(.caption)}}
        if let pending=model.pending{Section("原操作结果待确认"){
            Text(pending.kind+" · "+pending.requestId).font(.caption).textSelection(.enabled)
            if let snapshot=try? pending.snapshot(){Text(cmText(snapshot,"effects"));Text((try? cmJSON(["target":snapshot["target"] ?? NSNull(),"input":snapshot["input"] ?? NSNull()])) ?? "原预览不可读").font(.system(.caption,design:.monospaced)).textSelection(.enabled)}
            Button("读取原回执"){model.readReceipt()};Button("续办相同原请求"){continuation=pending}
            if pending.kind=="exec",model.result != nil{Button("读取原工作状态"){model.readWork()}}
            Text("离开页面会保留原命令；不会取消云端效果，也不会另发新请求。").font(.caption)
        }.disabled(model.busy)}
        if let result=model.result{Section("原操作结果"){Text((try? cmJSON(result)) ?? "原结果不可读").font(.system(.caption,design:.monospaced)).textSelection(.enabled)}}
        if model.selected==nil{Section("独立管理授权"){
            Text("管理与看屏分别授权。这里只控制项目文件与云电脑之间的传输，手机文件选择器尚未接入。").font(.caption)
            ForEach(Array(model.rows.enumerated()),id:\.offset){_,row in Button{model.choose(cmText(row,"scopeId"))}label:{VStack(alignment:.leading){Text(cmText(row,"name")+" · "+cmText(row,"provider"));Text((row["capabilities"] as? [String] ?? []).joined(separator:" / ")).font(.caption)}}.disabled(!model.editable||row["available"] as? Bool != true)}
            if model.rows.isEmpty && !model.busy{Text("当前配对还没有云电脑管理授权，请由原主人单独分享。")}
        }}else{
            Section("原云电脑状态"){Text(cmText(model.state,"name")+" · "+cmText(model.state,"provider"));if let resource=model.state["resource"] as? CloudManagementRecord{Text(cmText(resource,"machineId")+" · "+cmText(resource,"state"))}else if !model.busy{Text("此原项目尚无绑定云电脑。")};Button("返回授权目录"){model.directory()}.disabled(!model.editable)}
            Section("选择操作"){
                Picker("操作",selection:$kind){ForEach(kinds,id:\.self){Text(labels[$0] ?? $0).tag($0)}}
                if kind=="create"{TextField("最长运行秒数（300–28800）",text:$ttl).keyboardType(.numberPad)}
                if kind=="exec"{TextField("原云电脑命令",text:$command,axis:.vertical).lineLimit(3...8);Text("命令在云电脑执行，不在原宿主执行；运行中不代表已完成。").font(.caption)}
                if kind.hasPrefix("copy_"){TextField("原项目相对文件路径",text:$local);TextField("云端普通文件 /home/user/ 或 /tmp/",text:$remote);Text("上传会替换准确云端文件；下载保留已有的不同项目文件。私密目录不可传输。").font(.caption)}
                Button("预览准确目标和影响"){model.prepare(input())}.disabled(!kinds.contains(kind))
            }.disabled(!model.editable||model.preview != nil)
            if let preview=model.preview{Section("确认原操作"){
                Text(cmText(preview,"effects"));Text((try? cmJSON(["input":preview["input"] ?? NSNull(),"target":preview["target"] ?? NSNull(),"activeWork":preview["activeWork"] ?? []])) ?? "原预览不可读").font(.system(.caption,design:.monospaced)).textSelection(.enabled)
                Button(kind=="delete" ? "确认删除原电脑及文件":"确认执行所列原操作",role:kind=="delete" ? .destructive:nil){model.confirm()}.disabled(!model.editable)
                Button("取消此预览"){model.discardPreview()}.disabled(model.busy||model.pending != nil)
            }}
        }
        if model.busy{Section{Text("正在处理原请求…").font(.caption)}}
    }.navigationTitle("云电脑管理").toolbar{ToolbarItem(placement:.cancellationAction){Button("云桌面"){onClose()}};ToolbarItem(placement:.primaryAction){Button("刷新"){model.refresh()}.disabled(model.busy||model.preview != nil)}}.onChange(of:kinds){values in if !values.contains(kind){kind=values.first ?? "create"}}.alert("续办同一原操作",isPresented:Binding(get:{continuation != nil},set:{if !$0{continuation=nil}})){
        Button("确认续办原请求"){if let command=continuation{continuation=nil;model.submit(command)}};Button("返回",role:.cancel){continuation=nil}
    }message:{Text(continuation.flatMap{try? cmJSON($0.snapshot())} ?? "只处理保存的同一原请求，不更换电脑、输入或授权。")}}
}
