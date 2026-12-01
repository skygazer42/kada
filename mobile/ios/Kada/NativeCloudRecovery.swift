import SwiftUI
import KadaKit

// Original OpenMaus Boat creation adoption/account evidence and recovery controls on native paired commands.
// Fixed execution sources/license: third_party/OpenMausBot/NATIVE-CLOUD-RECOVERY-SOURCES.json.
private typealias RecoveryRecord=[String:Any]
private func recoveryText(_ value:RecoveryRecord,_ key:String)->String{value[key] as? String ?? ""}
private func recoveryJSON(_ value:Any)throws->String{String(decoding:try JSONSerialization.data(withJSONObject:value,options:[.sortedKeys,.withoutEscapingSlashes,.prettyPrinted,.fragmentsAllowed]),as:UTF8.self)}
private func recoveryLabel(_ kind:String)->String{["rebind":"重绑原电脑账号","adopt-create":"接回原创建电脑","reconcile":"对账原启停／删除","release-local":"仅解除原本机引用"][kind] ?? kind}
private struct OriginalRecoveryAck:Codable{let command:CloudManagementCommand;let response:Data}
@MainActor private final class NativeCloudRecoveryModel:ObservableObject{
    let source:PortalClient
    let pairingId:String
    let scopeId:String
    @Published private(set) var state:RecoveryRecord=[:]
    @Published private(set) var inventory:RecoveryRecord=[:]
    @Published private(set) var preview:RecoveryRecord?
    @Published private(set) var pending:CloudManagementCommand?
    @Published private(set) var response:RecoveryRecord?
    @Published private(set) var busy=false
    @Published var problem=""
    @Published private(set) var notice=""
    private var ready=true
    private var active=true
    private var client:PortalClient?
    private var work:Task<Void,Never>?
    private var last:OriginalRecoveryAck?
    private let store=DeviceStore()
    private let key:String
    init(source:PortalClient,pairingId:String,scopeId:String){
        self.source=source;self.pairingId=pairingId;self.scopeId=scopeId;key="cloud-recovery:\(source.host.id):\(source.host.accountId):\(source.host.deviceId):\(pairingId):\(scopeId)"
        do{let raw=try store.draft(key);if !raw.isEmpty{let command=try JSONDecoder().decode(CloudManagementCommand.self,from:Data(raw.utf8));try originalCommand(command);pending=command}
            let saved=try store.draft(key+":last");if !saved.isEmpty{let ack=try JSONDecoder().decode(OriginalRecoveryAck.self,from:Data(saved.utf8));try originalCommand(ack.command);guard let value=try JSONSerialization.jsonObject(with:ack.response) as? RecoveryRecord,ack.command.accepts(value) else{throw PortalError("原恢复回执不可读。")};last=ack;response=value}
        }catch{ready=false;problem="原恢复日志不可读，保留记录并停止新操作。"}
    }
    var editable:Bool{active&&ready && !busy&&pending==nil}
    private func originalCommand(_ command:CloudManagementCommand)throws{try command.validate();guard command.isRecovery,command.computerId==source.host.id,command.accountId==source.host.accountId,command.deviceId==source.host.deviceId,command.pairingId==pairingId,command.scopeId==scopeId else{throw PortalError("原恢复电脑、配对或授权不一致。")}}
    private func same(_ a:CloudManagementCommand,_ b:CloudManagementCommand)->Bool{do{return try a.recoveryAction("apply")==b.recoveryAction("apply")}catch{return false}}
    private func original()throws->PortalClient{guard let client else{throw PortalError("原恢复连接尚不可用。")};return client}
    private func session()async throws->RecoveryRecord{let value=try await original().session();guard value["accountId"] as? String==source.host.accountId,value["deviceId"] as? String==source.host.deviceId,value["pairingId"] as? String==pairingId else{throw PortalError("原电脑或配对变化，不向另一电脑改投恢复。")};return value}
    private func launch(_ action:@escaping @MainActor ()async throws->Void){guard active,!busy else{return};busy=true;problem="";work=Task{do{try await action()}catch is CancellationError{}catch{if active{problem=error.localizedDescription}};if active{busy=false}}}
    func start(){guard client==nil else{return};launch{let fork=await self.source.fork();guard self.active else{await fork.close();return};self.client=fork;try await self.load()}}
    private func load()async throws{_=try await session();guard let value=try await original().request("/remote/api/cloud-management/"+scopeId+"/recovery/state") as? RecoveryRecord,recoveryText(value,"scopeId")==scopeId,value["operations"] is [RecoveryRecord],value["recoveries"] is [RecoveryRecord] else{throw PortalError("原恢复状态不匹配。")};try Task.checkCancellation();if active{state=value}}
    func refresh(){guard preview==nil else{return};launch{try await self.load()}}
    func discardPreview(){guard !busy,pending==nil else{return};preview=nil}
    func readInventory(){launch{_=try await self.session();guard let value=try await self.original().request("/remote/api/cloud-management/"+self.scopeId+"/recovery/inventory",method:"POST",value:[:]) as? RecoveryRecord,recoveryText(value,"scopeId")==self.scopeId,value["machines"] is [RecoveryRecord] else{throw PortalError("原账号库存不匹配。")};try Task.checkCancellation();if self.active{self.inventory=value;self.notice="已读取当前准确账号库存，尚未认领、改名或创建电脑。"}}}
    func prepare(_ input:RecoveryRecord){guard editable,!state.isEmpty else{return};launch{_=try await self.session();guard let value=try await self.original().request("/remote/api/cloud-management/"+self.scopeId+"/recovery/preview",method:"POST",value:input) as? RecoveryRecord,recoveryText(value,"scopeId")==self.scopeId,recoveryText(value,"kind")==recoveryText(input,"kind"),let original=value["input"] as? RecoveryRecord,try recoveryJSON(original)==recoveryJSON(input),value["account"] != nil,value["target"] != nil,value["proof"] is String else{throw PortalError("原恢复预览目标或证据不匹配。")};try Task.checkCancellation();if self.active{self.preview=value}}}
    func confirm(){guard editable,let preview else{return};do{
        let fields:RecoveryRecord=["revision":preview["revision"] ?? NSNull(),"previewDigest":preview["previewDigest"] ?? NSNull(),"input":preview["input"] ?? NSNull()],text=try recoveryJSON(fields),request=try store.requestID(key+":intent:"+recoveryText(preview,"previewDigest"),text:text);var body=fields;body["requestId"]=request
        submit(try CloudManagementCommand(host:source.host,pairingId:pairingId,scopeId:scopeId,requestId:request,body:body,preview:preview))
    }catch{problem=error.localizedDescription}}
    private func clear(_ command:CloudManagementCommand)throws{
        let raw=try store.draft(key);guard pending==command,try JSONDecoder().decode(CloudManagementCommand.self,from:Data(raw.utf8))==command else{throw PortalError("原日志已变化，不能结算其他恢复。")}
        let body=try command.body();try store.finishRequestID(key+":intent:"+recoveryText(body,"previewDigest"),requestId:command.requestId);try store.draft(key,text:"");pending=nil;preview=nil
    }
    private func accept(_ command:CloudManagementCommand,_ value:RecoveryRecord)throws{
        guard command.accepts(value,allowMissing:true) else{throw PortalError("原恢复回执身份不匹配，保留同一请求。")}
        guard let result=value["result"] as? RecoveryRecord else{notice="尚无原恢复记录，保留完整原命令；不能用当前电脑状态推断成功。";return}
        if let last,same(last.command,command),let previous=try JSONSerialization.jsonObject(with:last.response) as? RecoveryRecord,let old=previous["result"] as? RecoveryRecord,recoveryText(old,"id") != recoveryText(result,"id"){throw PortalError("原恢复 ID 已变化，保留原请求。")}
        let ack=OriginalRecoveryAck(command:command,response:try JSONSerialization.data(withJSONObject:value,options:[.sortedKeys,.withoutEscapingSlashes]));try store.draft(key+":last",text:String(decoding:JSONEncoder().encode(ack),as:UTF8.self));last=ack;response=value
        let status=recoveryText(result,"status")
        if ["complete","refused","cancelled"].contains(status){try clear(command);notice="原恢复状态："+status+"；回到管理页读取原动作回执，原未知事实保留。"}
        else{notice="原恢复状态："+status+"；续办登记仅读原记录，明确继续才推进同一恢复。"}
    }
    func submit(_ command:CloudManagementCommand){launch{
        try self.originalCommand(command);guard self.ready,self.pending==nil||self.same(self.pending!,command),command.belongs(host:self.source.host,session:try await self.session()) else{throw PortalError("只能处理同一原配对的恢复。")};try Task.checkCancellation();try self.store.draft(self.key,text:String(decoding:JSONEncoder().encode(command),as:UTF8.self));self.pending=command;self.preview=nil
        let value:RecoveryRecord
        do{guard let result=try await self.original().request(command.path,method:"POST",value:try command.body()) as? RecoveryRecord else{throw PortalError("原恢复结果未确认。")};value=result}
        catch let error as PortalError{if (command.action ?? "apply")=="apply",let status=error.status,(400..<500).contains(status),![408,429].contains(status),let receipt=try await self.original().request(command.receiptPath,method:"POST",value:try command.body()) as? RecoveryRecord,command.accepts(receipt,allowMissing:true){if receipt["result"] is NSNull{try self.clear(command);self.notice="原登记被明确拒绝且没有受理记录，请重新预览。"}else{try self.accept(command,receipt);return}};throw error}
        try Task.checkCancellation();if self.active{try self.accept(command,value)}
    }}
    func readReceipt(){guard let command=pending else{return};launch{guard command.belongs(host:self.source.host,session:try await self.session()),let value=try await self.original().request(command.receiptPath,method:"POST",value:try command.body()) as? RecoveryRecord else{throw PortalError("只能读原恢复回执。")};try Task.checkCancellation();if self.active{try self.accept(command,value)}}}
    func control(_ action:String){guard let pending else{return};do{submit(try pending.recoveryAction(action))}catch{problem=error.localizedDescription}}
    func stop(){active=false;work?.cancel();let original=client;client=nil;Task{await original?.close()}}
}

struct NativeCloudRecovery:View{
    @StateObject private var model:NativeCloudRecoveryModel
    let onClose:()->Void
    init(source:PortalClient,pairingId:String,scopeId:String,onClose:@escaping()->Void){_model=StateObject(wrappedValue:NativeCloudRecoveryModel(source:source,pairingId:pairingId,scopeId:scopeId));self.onClose=onClose}
    var body:some View{NativeCloudRecoveryView(model:model,onClose:onClose).onAppear{model.start()}.onDisappear{model.stop()}}
}
private struct NativeCloudRecoveryView:View{
    @ObservedObject var model:NativeCloudRecoveryModel
    let onClose:()->Void
    @State private var kind="reconcile"
    @State private var operation=""
    @State private var machine=""
    @State private var unproven=false
    @State private var acknowledged=false
    @State private var reason=""
    @State private var control:String?
    private var pendingDescription:String{guard let pending=model.pending else{return "原请求"};return (try? recoveryJSON(pending.snapshot())) ?? "原恢复预览不可读"}
    private var input:RecoveryRecord{var value:RecoveryRecord=["kind":kind];if kind=="rebind"||kind=="adopt-create"{value["machineId"]=machine};if kind=="adopt-create"||kind=="reconcile"{value["operationId"]=operation};if kind=="adopt-create"&&unproven{value["confirmUnproven"]=true};if kind=="release-local"{if !machine.isEmpty{value["machineId"]=machine};if !operation.isEmpty{value["operationId"]=operation};value["acknowledgeUnconfirmed"]=acknowledged;value["reason"]=reason};return value}
    var body:some View{NavigationStack{List{
        if !model.problem.isEmpty{Section{Text(model.problem).foregroundStyle(.red)}}
        if !model.notice.isEmpty{Section{Text(model.notice).font(.caption)}}
        Section{Text("恢复只处理原账号、配对和原请求；不新建电脑，不自动开启旧任务、桌面或工具权限。").font(.caption)}
        if let pending=model.pending{Section("原恢复待确认"){
            Text(recoveryLabel(pending.kind)+" · "+pending.requestId).font(.caption).textSelection(.enabled)
            Text((try? recoveryJSON(pending.snapshot())) ?? "原恢复预览不可读").font(.system(.caption,design:.monospaced)).textSelection(.enabled)
            Button("读取原回执"){model.readReceipt()};Button("续办原登记"){control="apply"};Button("继续同一已登记恢复"){control="resume"}.disabled(model.response==nil);Button("停止原恢复"){control="stop"}
        }.disabled(model.busy)}
        if let response=model.response{Section("原恢复记录"){Text((try? recoveryJSON(response)) ?? "原回执不可读").font(.system(.caption,design:.monospaced)).textSelection(.enabled)}}
        if !model.state.isEmpty{
            Section("原绑定"){Text((try? recoveryJSON(model.state["resource"] ?? NSNull())) ?? "无原绑定").font(.system(.caption,design:.monospaced)).textSelection(.enabled)}
            Section("选择准确恢复"){
                Picker("恢复动作",selection:$kind){ForEach(["rebind","adopt-create","reconcile","release-local"],id:\.self){Text(recoveryLabel($0)).tag($0)}}
                if kind != "rebind"{ForEach(Array((model.state["operations"] as? [RecoveryRecord] ?? []).enumerated()),id:\.offset){_,row in Button{operation=recoveryText(row,"id")}label:{VStack(alignment:.leading){Text(recoveryText(row,"action")+" · "+recoveryText(row,"status"));Text(recoveryText(row,"id")).font(.caption)}}};TextField("准确原操作 ID",text:$operation).textInputAutocapitalization(.never).autocorrectionDisabled()}
                if kind != "reconcile"{TextField("准确既有电脑 ID",text:$machine).textInputAutocapitalization(.never).autocorrectionDisabled();if let row=model.state["resource"] as? RecoveryRecord{Button("采用当前显示的原绑定 ID"){machine=recoveryText(row,"machineId")}}}
                if kind=="adopt-create"{Toggle("没有原 ID 证明时，我明确确认所选既有电脑是原创建",isOn:$unproven)}
                if kind=="release-local"{Toggle("仅解除本机引用，云电脑可能仍存在并继续计费",isOn:$acknowledged);TextField("本次明确解除的原因",text:$reason,axis:.vertical).lineLimit(2...6)}
                Button("只读当前准确账号库存"){model.readInventory()}
                Button("预览准确证据和影响"){model.prepare(input)}
            }.disabled(!model.editable||model.preview != nil)
        }
        if !model.inventory.isEmpty{Section("当前准确账号库存"){
            Text((try? recoveryJSON(model.inventory["account"] ?? NSNull())) ?? "原账号不可读").font(.caption)
            ForEach(Array((model.inventory["machines"] as? [RecoveryRecord] ?? []).enumerated()),id:\.offset){_,row in Button{machine=recoveryText(row,"machineId")}label:{VStack(alignment:.leading){Text(recoveryText(row,"machineId")+" · "+recoveryText(row,"state"));Text(recoveryText(row,"name")).font(.caption)}}.disabled(!model.editable||model.preview != nil||row["claimedElsewhere"] as? Bool != false)}
        }}
        if let preview=model.preview{Section("确认原目标与证据"){
            Text((try? recoveryJSON(preview)) ?? "原预览不可读").font(.system(.caption,design:.monospaced)).textSelection(.enabled)
            Button("确认所列原恢复"){model.confirm()}.disabled(!model.editable);Button("取消此预览"){model.discardPreview()}.disabled(model.busy||model.pending != nil)
        }}
        if model.busy{Section{Text("正在处理原恢复请求…").font(.caption)}}
    }.navigationTitle("恢复原云电脑").toolbar{ToolbarItem(placement:.cancellationAction){Button("云电脑管理"){onClose()}};ToolbarItem(placement:.primaryAction){Button("刷新"){model.refresh()}.disabled(model.busy||model.preview != nil)}}.onChange(of:kind){_ in operation="";machine="";unproven=false;acknowledged=false}.alert(control=="stop" ? "停止同一原恢复":"继续同一原请求",isPresented:Binding(get:{control != nil},set:{if !$0{control=nil}})){
        Button("确认"){if let action=control{control=nil;model.control(action)}};Button("返回",role:.cancel){control=nil}
    }message:{Text(pendingDescription+(control=="stop" ? "\n仅停止原恢复，不撤销云端效果或解除原未知事实。":"\n不更换原账号、机器、证据和请求编号。"))}}
}
